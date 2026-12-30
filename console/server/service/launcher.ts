import { join } from 'node:path'
import { copyOf, LANGUAGE_ENV, setAmbientLanguage } from '@dfs/contracts'
import { type DataDirLock, describeDataDirLock } from '@dfs/contracts/desktop'
import { type ControlReply, callControl, controlTarget } from '../control-socket.ts'
import { launcherCopy } from '../copy/launcher.ts'
import { serverUpdateCopy } from '../copy/server-update.ts'
import { activeLock } from '../data-dir-lock.ts'
import { type InstallRecord, readInstallRecord } from './install.ts'
import { portFree } from './instance.ts'
import { type MessageKind, messageBox } from './message-box.ts'
import { openBrowser, serviceManager, systemLanguage } from './platform.ts'
import { logLine } from './supervisor.ts'
import { type Systemctl, unitPid } from './systemd.ts'

export const READY_TIMEOUT_MS = 60_000
const POLL_MS = 500

export type LaunchMode = 'open' | 'login'

export interface LauncherDeps {
  record: InstallRecord
  manager: Systemctl
  control: <T>(path: string) => Promise<ControlReply<T>>
  holder: () => DataDirLock | null
  portFree: (port: number) => Promise<boolean>
  open: (url: string) => Promise<boolean>
  message: (text: string, kind: MessageKind) => Promise<void>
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

export async function launchWith(argv: string[], deps: LauncherDeps): Promise<number> {
  if (argv[0] === '--trial') return fail(deps, 'open', copyOf(serverUpdateCopy).trialGone)
  return launch(argv[0] === '--login' ? 'login' : 'open', deps)
}

export async function runLauncher(options: { prefix: string; argv: string[] }) {
  const language = systemLanguage(process.env)
  setAmbientLanguage(language)
  process.env[LANGUAGE_ENV] = language
  const copy = copyOf(launcherCopy)
  const message = (text: string, kind: MessageKind) => messageBox(text, { title: copy.title, kind, ok: copy.ok })
  const record = readInstallRecord(options.prefix)
  if (!record) {
    await message(copy.notInstalled(options.prefix), 'error')
    return 1
  }
  const deps: LauncherDeps = {
    record,
    manager: serviceManager(options.prefix, record),
    control: (path) => callControl(controlTarget(record.dataDir), path),
    holder: () => activeLock(record.dataDir),
    portFree: (port) => portFree(port),
    open: openBrowser,
    message,
    log: (line) => logLine(join(record.stateDir, 'launcher.log'), line),
  }
  return launchWith(options.argv, deps)
}
