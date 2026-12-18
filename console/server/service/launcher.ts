import { spawn } from 'node:child_process'
import { join } from 'node:path'
import { copyOf, LANGUAGE_ENV, setAmbientLanguage } from '@dfs/contracts'
import { type DataDirLock, describeDataDirLock } from '@dfs/contracts/desktop'
import { type ControlReply, callControl, controlTarget } from '../control-socket.ts'
import { launcherCopy } from '../copy/launcher.ts'
import { processAlive, readDataDirLock } from '../data-dir-lock.ts'
import { CONFIRM_EXIT } from './exit-codes.ts'
import { type InstallRecord, readInstallRecord } from './install.ts'
import { portFree } from './instance.ts'
import { type MessageKind, messageBox } from './message-box.ts'
import { openBrowser, serviceManager, systemLanguage } from './platform.ts'
import { currentDir } from './pointer.ts'
import { logLine } from './supervisor.ts'
import { type Systemctl, unitPid } from './systemd.ts'
import { commandIn } from './unit.ts'

export const READY_TIMEOUT_MS = 60_000
const POLL_MS = 500
const OUTPUT_LINES = 12

export type LaunchMode = 'open' | 'login'

export interface LauncherDeps {
  record: InstallRecord
  manager: Systemctl
  control: <T>(path: string) => Promise<ControlReply<T>>
  holder: () => DataDirLock | null
  portFree: (port: number) => Promise<boolean>
  open: (url: string) => Promise<boolean>
  message: (text: string, kind: MessageKind) => Promise<boolean>
  runCli: (args: string[]) => Promise<{ code: number | null; out: string }>
  log: (line: string) => void
  sleep?: (ms: number) => Promise<void>
  readyMs?: number
}

function sleepOf(deps: LauncherDeps) {
  return deps.sleep ?? ((ms: number) => new Promise<void>((done) => setTimeout(done, ms)))
}

async function ours(deps: LauncherDeps) {
  const holder = deps.holder()
  if (!holder) return { holder: null, ours: false }
  const pid = await unitPid(deps.manager, deps.record.unit)
  return {
    holder,
    ours: pid > 0 && pid === holder.pid && holder.kind === 'service' && holder.port === deps.record.port,
  }
}

async function waitReady(deps: LauncherDeps): Promise<string | null> {
  const deadline = Date.now() + (deps.readyMs ?? READY_TIMEOUT_MS)
  while (Date.now() < deadline) {
    const state = (await deps.manager(['is-active'])).out
    if (state === 'failed' || state === 'inactive') {
      const detail = (await deps.manager(['status'])).out
      return copyOf(launcherCopy).startFailed(detail)
    }
    if ((await ours(deps)).ours && (await deps.control('/ping')).ok) return null
    await sleepOf(deps)(POLL_MS)
  }
  return copyOf(launcherCopy).notReady
}

async function fail(deps: LauncherDeps, mode: LaunchMode, text: string) {
  deps.log(text)
  if (mode === 'open') await deps.message(text, 'error')
  return 1
}

export async function launch(mode: LaunchMode, deps: LauncherDeps): Promise<number> {
  const copy = copyOf(launcherCopy)
  const { port, dataDir } = deps.record
  const found = await ours(deps)
  if (found.holder && !found.ours) return fail(deps, mode, describeDataDirLock(found.holder, dataDir))
  if (!found.ours) {
    const state = (await deps.manager(['is-active'])).out
    if (state !== 'active' && state !== 'activating' && !(await deps.portFree(port)))
      return fail(deps, mode, copy.portTaken(port))
    await deps.manager(['reset-failed'])
    const started = await deps.manager(['start', '--no-block'])
    if (!started.ok) return fail(deps, mode, copy.startFailed(started.out))
    const problem = await waitReady(deps)
    if (problem) return fail(deps, mode, problem)
  }
  if (mode === 'login') return 0
  const paired = await deps.control<{ code?: string }>('/pair')
  const origin = `http://127.0.0.1:${port}`
  const url = paired.ok && paired.value.code ? `${origin}/pair#token=${paired.value.code}` : `${origin}/`
  if (!(await deps.open(url))) await deps.message(copy.noBrowser(`${origin}/`), 'info')
  return 0
}

function lastLines(text: string) {
  return text.trim().split(/\r?\n/).slice(-OUTPUT_LINES).join('\n')
}

export async function launchTrial(file: string, deps: LauncherDeps): Promise<number> {
  const copy = copyOf(launcherCopy)
  let result = await deps.runCli(['update', '--from', file])
  if (result.code === CONFIRM_EXIT) {
    if (!(await deps.message(copy.trialConfirm(lastLines(result.out)), 'question'))) return 1
    result = await deps.runCli(['update', '--from', file, '--confirm'])
  }
  deps.log(result.out)
  const ok = result.code === 0
  await deps.message(
    ok ? copy.trialDone(lastLines(result.out)) : copy.trialFailed(lastLines(result.out)),
    ok ? 'info' : 'error',
  )
  return ok ? 0 : 1
}

function runCli(prefix: string, env: NodeJS.ProcessEnv) {
  return (args: string[]) =>
    new Promise<{ code: number | null; out: string }>((done) => {
      const [file, ...rest] = commandIn(currentDir(prefix))
      if (!file) return done({ code: null, out: '' })
      const child = spawn(file, [...rest, ...args, '--prefix', prefix], { env, windowsHide: true })
      let out = ''
      child.stdout?.on('data', (chunk: Buffer) => {
        out += chunk.toString('utf8')
      })
      child.stderr?.on('data', (chunk: Buffer) => {
        out += chunk.toString('utf8')
      })
      child.once('error', (error) => done({ code: null, out: error.message }))
      child.once('close', (code) => done({ code, out }))
    })
}

export async function runLauncher(options: { prefix: string; argv: string[] }) {
  const language = systemLanguage(process.env)
  setAmbientLanguage(language)
  process.env[LANGUAGE_ENV] = language
  const copy = copyOf(launcherCopy)
  const labels = { ok: copy.ok, yes: copy.yes, no: copy.no }
  const message = (text: string, kind: MessageKind) => messageBox(text, { title: copy.title, kind, labels })
  const record = readInstallRecord(options.prefix)
  if (!record) {
    await message(copy.notInstalled(options.prefix), 'error')
    return 1
  }
  const deps: LauncherDeps = {
    record,
    manager: serviceManager(options.prefix, record),
    control: (path) => callControl(controlTarget(record.dataDir), path),
    holder: () => {
      const holder = readDataDirLock(record.dataDir)
      return holder && processAlive(holder.pid) ? holder : null
    },
    portFree: (port) => portFree(port),
    open: openBrowser,
    message,
    runCli: runCli(options.prefix, process.env),
    log: (line) => logLine(join(record.stateDir, 'launcher.log'), line),
  }
  const [flag, value] = options.argv
  if (flag === '--trial' && value) return launchTrial(value, deps)
  return launch(flag === '--login' ? 'login' : 'open', deps)
}
