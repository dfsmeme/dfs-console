import { type ChildProcess, spawn } from 'node:child_process'
import {
  appendFileSync,
  closeSync,
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { copyOf } from '@dfs/contracts'
import { DESKTOP_ENV, SERVICE_ENV } from '@dfs/contracts/desktop'
import { serviceCopy } from '../copy/service.ts'
import { processAlive } from '../data-dir-lock.ts'
import { INSTALL_FILE, RESTART_BURST, RESTART_INTERVAL_SEC, SERVICE_PREFIX_ENV, SERVICE_STATE_ENV } from './unit.ts'

export const SUPERVISOR_FILE = 'supervisor.json'
export const SUPERVISOR_STOP_FILE = 'supervisor.stop'
export const SUPERVISOR_LOG = 'supervisor.log'
export const RESTART_DELAY_MS = 5000
export const NO_RESTART_CODES: readonly number[] = [3, 4]

const phases = ['starting', 'running', 'stopping', 'stopped', 'failed'] as const
export type SupervisorPhase = (typeof phases)[number]

export interface SupervisorState {
  pid: number
  phase: SupervisorPhase
  serverPid: number
  reason: string | null
  at: number
}

export function supervisorFiles(stateDir: string) {
  return {
    state: join(stateDir, SUPERVISOR_FILE),
    stop: join(stateDir, SUPERVISOR_STOP_FILE),
    log: join(stateDir, SUPERVISOR_LOG),
  }
}

export function readSupervisor(stateDir: string, prefix?: string): SupervisorState | null {
  const file = supervisorFiles(stateDir).state
  let value: SupervisorState | undefined
  try {
    const stat = lstatSync(file, { throwIfNoEntry: false })
    if (!stat) {
      if (
        !prefix ||
        !lstatSync(join(prefix, INSTALL_FILE), { throwIfNoEntry: false }) ||
        statSync(stateDir, { throwIfNoEntry: false })?.isDirectory()
      )
        return null
    } else if (stat.isFile()) value = JSON.parse(readFileSync(file, 'utf8'))
  } catch {}
  requireState(value, file)
  return value
}

export function validSupervisorPid(pid: number | undefined): pid is number {
  return typeof pid === 'number' && Number.isInteger(pid) && pid > 0 && pid <= 2147483647
}

function requireState(value: SupervisorState | undefined, file: string): asserts value is SupervisorState {
  if (
    !value ||
    !phases.includes(value.phase) ||
    !validSupervisorPid(value.pid) ||
    (value.serverPid === 0
      ? value.phase === 'running'
      : !validSupervisorPid(value.serverPid) ||
        value.serverPid === value.pid ||
        (value.phase !== 'running' && value.phase !== 'stopping')) ||
    !Number.isSafeInteger(value.at) ||
    value.at < 0 ||
    !(value.reason === null || typeof value.reason === 'string')
  )
    throw new Error(copyOf(serviceCopy).supervisorUnknown(file))
}

export function writeSupervisor(stateDir: string, state: SupervisorState) {
  const file = supervisorFiles(stateDir).state
  requireState(state, file)
  mkdirSync(stateDir, { recursive: true, mode: 0o700 })
  writeFileSync(`${file}.${process.pid}.tmp`, `${JSON.stringify(state)}\n`, { mode: 0o600 })
  renameSync(`${file}.${process.pid}.tmp`, file)
}

export type UnitLikeState = 'active' | 'activating' | 'deactivating' | 'inactive' | 'failed'

export function unitStateOf(state: SupervisorState | null, alive: (pid: number) => boolean = processAlive) {
  if (state === null) return 'inactive'
  requireState(state, SUPERVISOR_FILE)
  if (!alive(state.pid)) return state.phase === 'failed' ? 'failed' : 'inactive'
  if (state.phase === 'starting') return 'activating'
  if (state.phase === 'running') return 'active'
  if (state.phase === 'stopping') return 'deactivating'
  return state.phase === 'failed' ? 'failed' : 'inactive'
}

export type ExitDecision = 'stop' | 'fail' | 'restart'

export function exitDecision(options: {
  code: number | null
  stopRequested: boolean
  starts: readonly number[]
  now: number
}): ExitDecision {
  if (options.stopRequested || options.code === 0) return 'stop'
  if (options.code !== null && NO_RESTART_CODES.includes(options.code)) return 'fail'
  const recent = options.starts.filter((at) => options.now - at < RESTART_INTERVAL_SEC * 1000)
  return recent.length >= RESTART_BURST ? 'fail' : 'restart'
}

export interface SuperviseOptions {
  blocked?: () => string | null
  stateDir: string
  startServer: () => ChildProcess
  beforeStart?: () => void
  log: (line: string) => void
  now?: () => number
  sleep?: (ms: number) => Promise<void>
  restartDelayMs?: number
  pid?: number
}

function exitOf(child: ChildProcess) {
  return new Promise<number | null>((done) => {
    child.once('error', () => done(null))
    child.once('exit', (code) => done(code))
  })
}

export async function supervise(options: SuperviseOptions): Promise<SupervisorState> {
  const now = options.now ?? Date.now
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((done) => setTimeout(done, ms)))
  const files = supervisorFiles(options.stateDir)
  const pid = options.pid ?? process.pid
  const starts: number[] = []
  const stopRequested = () => existsSync(files.stop)
  const save = (phase: SupervisorPhase, serverPid: number, reason: string | null) => {
    const state = { pid, phase, serverPid, reason, at: now() }
    writeSupervisor(options.stateDir, state)
    return state
  }
  save('starting', 0, null)
  while (true) {
    if (stopRequested()) break
    const problem = options.blocked?.()
    if (problem) {
      options.log(problem)
      return save('failed', 0, problem)
    }
    options.beforeStart?.()
    if (stopRequested()) break
    starts.push(now())
    const child = options.startServer()
    if (validSupervisorPid(child.pid) && child.pid !== pid) save('running', child.pid, null)
    const code = await exitOf(child)
    options.log(`server exited: ${code}`)
    const decision = exitDecision({ code, stopRequested: stopRequested(), starts, now: now() })
    if (decision === 'stop') break
    if (decision === 'fail') {
      rmSync(files.stop, { force: true })
      return save('failed', 0, code === null ? 'spawn' : `exit ${code}`)
    }
    save('starting', 0, `exit ${code}`)
    await sleep(options.restartDelayMs ?? RESTART_DELAY_MS)
  }
  rmSync(files.stop, { force: true })
  return save('stopped', 0, null)
}

export function serverEnv(options: {
  dataDir: string
  port: number
  prefix: string
  stateDir: string
  env?: NodeJS.ProcessEnv
}) {
  const env = { ...(options.env ?? process.env) }
  delete env[DESKTOP_ENV]
  delete env.ELECTRON_RUN_AS_NODE
  return {
    ...env,
    DFS_CONSOLE_HOME: options.dataDir,
    PORT: String(options.port),
    [SERVICE_ENV]: '1',
    [SERVICE_PREFIX_ENV]: options.prefix,
    [SERVICE_STATE_ENV]: options.stateDir,
  }
}

export function startServerProcess(options: {
  prefix: string
  stateDir: string
  node: string
  entry: string
  cwd: string
  dataDir: string
  port: number
  logFile: string
}) {
  const out = openSync(options.logFile, 'a', 0o600)
  try {
    return spawn(options.node, [options.entry], {
      cwd: options.cwd,
      env: serverEnv(options),
      stdio: ['ignore', out, out],
      windowsHide: true,
    })
  } finally {
    closeSync(out)
  }
}

export function logLine(file: string, line: string) {
  try {
    appendFileSync(file, `${new Date().toISOString()} ${line}\n`, { mode: 0o600 })
  } catch {}
}
