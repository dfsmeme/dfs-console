import { spawn } from 'node:child_process'
import { readFileSync, rmSync } from 'node:fs'
import { canonicalDir } from '@dfs/contracts/local-console'
import type { LocalWorkspace } from '@dfs/contracts/local-control'
import { type ControlTarget, callControl } from '../control-socket.ts'
import { processAlive, readDataDirLock } from '../data-dir-lock.ts'
import type { LoginItem } from './login-item.ts'
import { currentDir, pointerStyle } from './pointer.ts'
import { readSupervisor, supervisorFiles, unitStateOf, validSupervisorPid, writeSupervisor } from './supervisor.ts'
import { type Systemctl, type SystemctlResult, unconfirmedStart } from './systemd.ts'
import { commandIn, SERVICE_PREFIX_ENV, SERVICE_STATE_ENV } from './unit.ts'

export const STOP_GRACE_MS = 60_000
const START_WAIT_MS = 10_000
const POLL_MS = 250

export type SpawnDetached = (
  command: string[],
  binding: Record<typeof SERVICE_PREFIX_ENV | typeof SERVICE_STATE_ENV, string>,
) => Promise<{ pid: number } | { error: string }>

export const spawnDetached: SpawnDetached = (command, binding) =>
  new Promise((done) => {
    const [file, ...args] = command
    if (!file) return done({ error: 'no command' })
    const child = spawn(file, args, {
      env: { ...process.env, ...binding },
      detached: true,
      windowsHide: true,
      stdio: 'ignore',
    })
    child.once('error', (error) => done({ error: error.message }))
    child.once('spawn', () => {
      child.unref()
      done({ pid: child.pid ?? 0 })
    })
  })

export interface SupervisedServiceOptions {
  prefix: string
  platform?: string
  stateDir: string
  control: ControlTarget
  loginItem: LoginItem
  spawn?: SpawnDetached
  alive?: (pid: number) => boolean
  dataDir: string
  ask?: typeof callControl
  sleep?: (ms: number) => Promise<void>
  graceMs?: number
}

export function superviseCommand(prefix: string, platform: string = process.platform) {
  return [...commandIn(currentDir(prefix, pointerStyle(platform)), platform), 'supervise', '--prefix', prefix]
}

function tail(file: string, lines: number) {
  try {
    return readFileSync(file, 'utf8').trimEnd().split(/\r?\n/).slice(-lines).join('\n')
  } catch {
    return ''
  }
}

export function supervisedServiceManager(options: SupervisedServiceOptions): Systemctl {
  const alive = options.alive ?? processAlive
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((done) => setTimeout(done, ms)))
  const files = supervisorFiles(options.stateDir)
  const ok = (out = ''): SystemctlResult => ({ ok: true, out })
  const read = () => readSupervisor(options.stateDir, options.prefix)
  const state = () => unitStateOf(read(), alive)
  const supervisorAlive = () => {
    const current = read()
    return current !== null && alive(current.pid) ? current : null
  }

  async function waitFor(check: () => boolean, ms: number) {
    const deadline = Date.now() + ms
    while (Date.now() < deadline) {
      if (check()) return true
      await sleep(POLL_MS)
    }
    return check()
  }

  async function start(block: boolean): Promise<SystemctlResult> {
    if (supervisorAlive()) return ok()
    rmSync(files.stop, { force: true })
    const prefix = canonicalDir(options.prefix)
    const started = await (options.spawn ?? spawnDetached)(superviseCommand(prefix, options.platform ?? 'win32'), {
      [SERVICE_PREFIX_ENV]: prefix,
      [SERVICE_STATE_ENV]: canonicalDir(options.stateDir),
    })
    if ('error' in started) return { ok: false, out: started.error }
    if (!validSupervisorPid(started.pid)) return unconfirmedStart()
    const now = read()
    if (!now || now.pid !== started.pid)
      writeSupervisor(options.stateDir, {
        pid: started.pid,
        phase: 'starting',
        serverPid: 0,
        reason: null,
        at: Date.now(),
      })
    if (block) await waitFor(() => state() !== 'activating', START_WAIT_MS)
    return ok()
  }

  async function stop(): Promise<SystemctlResult> {
    const running = supervisorAlive()
    if (!running) return ok()
    const refused = { ok: false, out: String(running.pid) }
    if (running.phase !== 'running' || !running.serverPid || !alive(running.serverPid)) return refused
    const holder = readDataDirLock(options.dataDir)
    if (!holder?.instanceId || holder.pid !== running.serverPid || holder.kind !== 'service') return refused
    const ask = options.ask ?? callControl
    const info = await ask<Pick<LocalWorkspace, 'pid' | 'parentPid' | 'instanceId' | 'prefix'>>(
      options.control,
      '/service-owner',
    )
    if (
      !info.ok ||
      !info.value.prefix ||
      canonicalDir(info.value.prefix) !== canonicalDir(options.prefix) ||
      info.value.instanceId !== holder.instanceId ||
      info.value.pid !== holder.pid ||
      info.value.parentPid !== running.pid
    )
      return refused
    const sent = await ask(options.control, '/supervised-shutdown', {
      body: { pid: holder.pid, parentPid: running.pid, instanceId: holder.instanceId },
    })
    if (!sent.ok) return refused
    if (await waitFor(() => !alive(running.pid), options.graceMs ?? STOP_GRACE_MS)) return ok()
    return refused
  }

  return async (args) => {
    const [verb, ...rest] = args
    switch (verb) {
      case 'is-active':
        return ok(state())
      case 'show': {
        const current = supervisorAlive()
        return ok(String(current && current.phase === 'running' ? current.serverPid : 0))
      }
      case 'start':
        return start(!rest.includes('--no-block'))
      case 'stop':
        return stop()
      case 'reset-failed': {
        const current = read()
        if (current?.phase === 'failed' && !alive(current.pid))
          writeSupervisor(options.stateDir, { ...current, phase: 'stopped', at: Date.now() })
        return ok()
      }
      case 'is-enabled':
        return ok((await options.loginItem.enabled()) ? 'enabled' : 'disabled')
      case 'enable':
      case 'disable':
        try {
          await options.loginItem.set(verb === 'enable')
          return ok()
        } catch (error) {
          return { ok: false, out: (error as Error).message }
        }
      case 'daemon-reload':
        return ok()
      case 'status': {
        const current = read()
        return ok([`${state()}${current?.reason ? ` (${current.reason})` : ''}`, tail(files.log, 5)].join('\n'))
      }
      default:
        return { ok: false, out: args.join(' ') }
    }
  }
}
