import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { chmodSync, existsSync, lstatSync, mkdirSync, readdirSync, readlinkSync, renameSync, rmSync } from 'node:fs'
import { basename, join, relative } from 'node:path'
import { copyOf } from '@dfs/contracts'
import type { IdleReason, UpdateOutcome } from '@dfs/contracts/desktop'
import type { StoredRelease } from '@dfs/updater/check-record'
import { type DataVerdict, databaseVersions, dataCompatible, snapshotDatabases } from '@dfs/updater/data'
import { verifyFile } from '@dfs/updater/download'
import { VerifyError } from '@dfs/updater/errors'
import type { ControlReply } from '../control-socket.ts'
import { serverUpdateCopy } from '../copy/server-update.ts'
import { processAlive, readDataDirLock } from '../data-dir-lock.ts'
import { makeReadOnly, makeWritable, pointLink, readPackageVersion, versionDirName } from '../service/install.ts'
import { type Systemctl, unitState } from '../service/systemd.ts'
import type { HealthReport } from './health.ts'
import type { ServerLayout } from './layout.ts'
import { readSwitch, type SwitchRecord, type SwitchStep, writeSwitch } from './switch-record.ts'

export const VERIFY_TIMEOUT_MS = 2 * 60_000
const POLL_MS = 2000
const STOP_TIMEOUT_MS = 90_000
const BLOCKING_REASONS: readonly IdleReason[] = [
  'turn',
  'climb',
  'storage',
  'upload',
  'render',
  'trial',
  'transcribe',
  'engine',
  'model',
  'plugin',
  'no-answer',
]

export interface PrepareReply {
  release: StoredRelease | null
  file: string | null
  error: string | null
}

export interface SwitchDeps {
  layout: ServerLayout
  log: (line: string) => void
  systemctl: Systemctl
  control: <T>(path: string, body?: unknown, timeoutMs?: number) => Promise<ControlReply<T>>
  pageStatus: (url: string) => Promise<number>
  prepareHere: () => Promise<PrepareReply>
  blockingText: (reasons: IdleReason[]) => string
  stopAfter?: string | null
  verifyTimeoutMs?: number
  now?: () => number
}

export class SwitchError extends Error {}

export class BusyError extends SwitchError {}

function now(deps: SwitchDeps) {
  return (deps.now ?? Date.now)()
}

function linkName(link: string) {
  try {
    return lstatSync(link).isSymbolicLink() ? basename(readlinkSync(link)) : null
  } catch {
    return null
  }
}

export function currentName(layout: Pick<ServerLayout, 'prefix'>) {
  return linkName(join(layout.prefix, 'current'))
}

function versionsDir(layout: Pick<ServerLayout, 'prefix'>) {
  return join(layout.prefix, 'versions')
}

function pointAt(layout: ServerLayout, link: 'current' | 'previous', name: string | null) {
  const path = join(layout.prefix, link)
  if (!name) {
    rmSync(path, { force: true })
    return
  }
  pointLink(path, relative(layout.prefix, join(versionsDir(layout), name)))
}

function save(deps: SwitchDeps, record: SwitchRecord, step: SwitchStep, patch: Partial<SwitchRecord> = {}) {
  Object.assign(record, patch, { step, updatedAt: now(deps) })
  writeSwitch(deps.layout.switchFile, record)
  if (deps.stopAfter === step) process.kill(process.pid, 'SIGKILL')
}

export function verdictText(verdict: DataVerdict) {
  const copy = copyOf(serverUpdateCopy)
  const parts = [
    verdict.newer.length ? copy.dataNewer(verdict.newer.join(', ')) : null,
    verdict.missing.length ? copy.dataMissing(verdict.missing.join(', ')) : null,
    verdict.unreadable.length ? copy.dataUnreadable(verdict.unreadable.join(', ')) : null,
  ].filter(Boolean)
  return parts.length ? parts.join(copy.separator) : copy.dataSame
}

export function outcomeText(outcome: UpdateOutcome) {
  const copy = copyOf(serverUpdateCopy)
  if (outcome.kind === 'installed') return copy.outcomeInstalled(outcome.from, outcome.to)
  if (outcome.kind === 'rolled-back') return copy.outcomeRolledBack(outcome.to, outcome.reason ?? '')
  if (outcome.kind === 'not-installed') return copy.outcomeNotInstalled(outcome.to, outcome.reason ?? '')
  return copy.outcomeRecovery(outcome.to)
}

function finish(deps: SwitchDeps, record: SwitchRecord, outcome: UpdateOutcome | null) {
  save(deps, record, 'done', { outcome })
}

function extract(deps: SwitchDeps, file: string, release: string) {
  const versions = versionsDir(deps.layout)
  const target = join(versions, release)
  if (existsSync(target)) {
    const version = readPackageVersion(target)
    if (versionDirName(version) !== release) throw new SwitchError(copyOf(serverUpdateCopy).badPackage(target))
    return release
  }
  const staging = join(versions, `.${release}.${process.pid}.unpack`)
  if (existsSync(staging)) {
    makeWritable(staging)
    rmSync(staging, { recursive: true, force: true })
  }
  mkdirSync(staging, { recursive: true })
  deps.log(copyOf(serverUpdateCopy).extracting(target))
  try {
    execFileSync('tar', ['--zstd', '-xf', file, '-C', staging], { stdio: 'ignore' })
    const inner = readdirSync(staging)
    if (inner.length !== 1 || !inner[0]) throw new SwitchError(copyOf(serverUpdateCopy).badPackage(inner.join(', ')))
    const root = join(staging, inner[0])
    const version = readPackageVersion(root)
    if (versionDirName(version) !== release)
      throw new SwitchError(copyOf(serverUpdateCopy).badPackage(`${versionDirName(version)} ≠ ${release}`))
    makeReadOnly(root)
    chmodSync(root, 0o755)
    renameSync(root, target)
    chmodSync(target, 0o555)
  } finally {
    if (existsSync(staging)) {
      try {
        makeWritable(staging)
      } catch {}
      rmSync(staging, { recursive: true, force: true })
    }
  }
  return release
}

async function prepare(deps: SwitchDeps): Promise<PrepareReply> {
  const asked = await deps.control<PrepareReply>('update-prepare', undefined, 15 * 60_000)
  if (asked.ok) return asked.value
  if (asked.reason === 'failed') throw new SwitchError(copyOf(serverUpdateCopy).prepareFailed(asked.message))
  return deps.prepareHere()
}

async function waitStopped(deps: SwitchDeps) {
  const { layout } = deps
  const deadline = Date.now() + STOP_TIMEOUT_MS
  while (Date.now() < deadline) {
    const state = await unitState(deps.systemctl, layout.unit)
    const holder = readDataDirLock(layout.dataDir)
    if (state !== 'active' && state !== 'deactivating' && !(holder && processAlive(holder.pid))) return
    await new Promise((done) => setTimeout(done, 500))
  }
  throw new SwitchError(copyOf(serverUpdateCopy).unitFailed)
}

async function stopService(deps: SwitchDeps) {
  await deps.systemctl(['stop', `${deps.layout.unit}.service`])
  await waitStopped(deps)
}

async function startService(deps: SwitchDeps) {
  await deps.systemctl(['reset-failed', `${deps.layout.unit}.service`])
  await deps.systemctl(['start', '--no-block', `${deps.layout.unit}.service`])
}

function pageUrl(layout: ServerLayout) {
  return `http://127.0.0.1:${layout.port}/pair`
}

export function healthProblem(report: HealthReport, want: string) {
  const copy = copyOf(serverUpdateCopy)
  if (report.release !== want) return { final: true, text: copy.wrongRelease(report.release, want) }
  for (const plugin of report.plugins)
    if (plugin.state === 'failed' || plugin.state === 'stopped')
      return { final: true, text: copy.pluginFailed(plugin.id, plugin.reason ?? plugin.state) }
  for (const database of report.databases)
    if (database.error !== null) return { final: true, text: copy.databaseFailed(database.name, database.error) }
  for (const plugin of report.plugins)
    if (plugin.state !== 'running' && plugin.state !== 'skipped')
      return { final: false, text: copy.pluginFailed(plugin.id, plugin.state) }
  return null
}

async function verify(deps: SwitchDeps, record: SwitchRecord): Promise<string | null> {
  const copy = copyOf(serverUpdateCopy)
  const deadline = now(deps) + (deps.verifyTimeoutMs ?? VERIFY_TIMEOUT_MS)
  let last = copy.notUp
  while (now(deps) < deadline) {
    const state = await unitState(deps.systemctl, deps.layout.unit)
    if (state === 'failed') return copy.unitFailed
    const health = await deps.control<HealthReport>('health', undefined, 90_000)
    if (health.ok) {
      const problem = healthProblem(health.value, record.to)
      if (problem?.final) return problem.text
      if (problem) last = problem.text
      else {
        const status = await deps.pageStatus(pageUrl(deps.layout)).catch(() => 0)
        if (status === 200) return null
        last = copy.pageFailed(status)
      }
    }
    await new Promise((done) => setTimeout(done, POLL_MS))
  }
  return copy.timedOut(last)
}

function removeVersion(deps: SwitchDeps, name: string, failed = false) {
  const dir = join(versionsDir(deps.layout), name)
  if (!existsSync(dir)) return
  makeWritable(dir)
  rmSync(dir, { recursive: true, force: true })
  deps.log(failed ? copyOf(serverUpdateCopy).removedNew(dir) : copyOf(serverUpdateCopy).removedOld(dir))
}

export function pruneVersions(deps: SwitchDeps) {
  const keep = new Set([currentName(deps.layout), linkName(join(deps.layout.prefix, 'previous'))])
  let names: string[] = []
  try {
    names = readdirSync(versionsDir(deps.layout))
  } catch {
    return
  }
  for (const name of names) if (!name.startsWith('.') && !keep.has(name)) removeVersion(deps, name)
}

function outcomeOf(
  record: SwitchRecord,
  kind: UpdateOutcome['kind'],
  deps: SwitchDeps,
  reason: string | null,
): UpdateOutcome {
  return {
    kind,
    from: record.from,
    to: record.to,
    at: now(deps),
    reason,
    backups: kind === 'installed' ? null : record.backup,
    log: kind === 'installed' ? null : deps.layout.logFile,
  }
}

async function afterVerify(deps: SwitchDeps, record: SwitchRecord, problem: string | null) {
  const copy = copyOf(serverUpdateCopy)
  if (problem === null) {
    save(deps, record, 'verified')
    deps.log(copy.verified(record.to))
    pruneVersions(deps)
    rmSync(deps.layout.downloads, { recursive: true, force: true })
    finish(deps, record, outcomeOf(record, 'installed', deps, null))
    await deps.control('maintenance-end', undefined, 10_000)
    return record.outcome
  }
  deps.log(copy.verifyFailed(problem))
  await stopService(deps)
  const verdict = dataCompatible(record.databases ?? {}, databaseVersions(deps.layout.dataDir))
  if (verdict.compatible) {
    save(deps, record, 'rolling-back', { reason: problem, verdict })
    return rollBack(deps, record)
  }
  save(deps, record, 'recovery', { reason: problem, verdict, outcome: outcomeOf(record, 'kept-new', deps, problem) })
  pointAt(deps.layout, 'current', record.fromDir)
  await startService(deps)
  deps.log(copy.recovery(verdictText(verdict)))
  deps.log(copy.recoveryHint(`http://127.0.0.1:${deps.layout.port}/`))
  return record.outcome
}

async function rollBack(deps: SwitchDeps, record: SwitchRecord) {
  pointAt(deps.layout, 'current', record.fromDir)
  pointAt(deps.layout, 'previous', record.previousDir)
  if (record.toDir !== record.fromDir && record.toDir !== record.previousDir) removeVersion(deps, record.toDir, true)
  finish(deps, record, outcomeOf(record, 'rolled-back', deps, record.reason))
  await startService(deps)
  deps.log(copyOf(serverUpdateCopy).rolledBack(record.from))
  return record.outcome
}

export async function resume(deps: SwitchDeps, record: SwitchRecord) {
  const copy = copyOf(serverUpdateCopy)
  deps.log(copy.resumed(record.step))
  if (record.step === 'switched') {
    if ((await unitState(deps.systemctl, deps.layout.unit)) !== 'active') await startService(deps)
    return afterVerify(deps, record, await verify(deps, record))
  }
  if (record.step === 'verified') return afterVerify(deps, record, null)
  if (record.step === 'rolling-back') {
    await stopService(deps)
    return rollBack(deps, record)
  }
  if (record.step === 'recovery' || record.step === 'done') return record.outcome
  const reason = copy.interrupted(record.step)
  pointAt(deps.layout, 'current', record.fromDir)
  pointAt(deps.layout, 'previous', record.previousDir)
  finish(deps, record, outcomeOf(record, 'not-installed', deps, reason))
  await deps.control('maintenance-end', undefined, 10_000)
  if ((await unitState(deps.systemctl, deps.layout.unit)) !== 'active') await startService(deps)
  deps.log(reason)
  return record.outcome
}

export async function runSwitch(deps: SwitchDeps, options: { confirm: boolean; auto?: boolean }) {
  const copy = copyOf(serverUpdateCopy)
  const { layout } = deps
  const open = readSwitch(layout.switchFile)
  if (open?.step === 'recovery') throw new SwitchError(copy.inRecovery)
  if (open && open.step !== 'done') return resume(deps, open)
  const prepared = await prepare(deps)
  const release = prepared.release
  const from = layout.release
  if (!release) {
    if (prepared.error) throw new SwitchError(prepared.error)
    deps.log(copy.upToDate(from))
    return null
  }
  if (!prepared.file) throw new SwitchError(copy.notReady(prepared.error ?? release.version))
  deps.log(copy.found(from, release.version))
  const reasons = [
    release.irreversible ? release.migration : null,
    release.manual ? release.migration : null,
    release.permission ?? null,
  ].filter((line): line is string => Boolean(line))
  if (reasons.length && (options.auto || !options.confirm))
    throw new SwitchError(copy.needsConfirm([...new Set(reasons)].join('\n')))
  if (!release.package) throw new SwitchError(copy.notReady(release.version))
  try {
    await verifyFile(prepared.file, release.package)
  } catch (error) {
    throw new SwitchError(
      error instanceof VerifyError ? copy.withDetail(error.message, error.detail) : (error as Error).message,
    )
  }
  const fromDir = currentName(layout)
  if (!fromDir) throw new SwitchError(copy.badPackage(join(layout.prefix, 'current')))
  const toDir = extract(deps, prepared.file, release.version)
  if (toDir === fromDir) {
    deps.log(copy.already(release.version))
    return null
  }
  const record: SwitchRecord = {
    id: randomBytes(6).toString('hex'),
    step: 'prepared',
    from,
    to: release.version,
    fromDir,
    toDir,
    previousDir: linkName(join(layout.prefix, 'previous')),
    startedAt: now(deps),
    updatedAt: now(deps),
    switchedAt: null,
    backup: null,
    databases: null,
    reason: null,
    verdict: null,
    outcome: null,
  }
  save(deps, record, 'prepared')
  const begun = await deps.control<{ reasons: IdleReason[]; drained: boolean }>(
    'maintenance-begin',
    { to: record.to },
    90_000,
  )
  if (!begun.ok && begun.reason === 'failed') {
    finish(deps, record, null)
    throw new SwitchError(begun.message)
  }
  const earlier = open?.outcome ?? null
  const giveUp = async (busy: IdleReason[]) => {
    await deps.control('maintenance-end', options.auto ? { block: busy[0] ?? 'write' } : undefined, 10_000)
    finish(deps, record, earlier)
    return new BusyError(busy.length ? copy.hostBusy(deps.blockingText(busy)) : copy.drainTimeout)
  }
  if (begun.ok) {
    const busy = begun.value.reasons.filter((reason) => options.auto || BLOCKING_REASONS.includes(reason))
    if (busy.length || !begun.value.drained) throw await giveUp(busy)
  }
  save(deps, record, 'locked')
  deps.log(copy.stepLocked)
  const stamp = new Date(now(deps))
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d+Z$/, 'Z')
  const snapshot = await snapshotDatabases({
    dataDir: layout.dataDir,
    target: join(layout.dataDir, 'backups', `update-${stamp}-${record.id}`),
  })
  save(deps, record, 'snapshotted', { backup: snapshot.dir })
  deps.log(copy.stepSnapshot(snapshot.dir))
  if (options.auto) {
    const late = await deps.control<{ reasons: IdleReason[] }>('maintenance-check', undefined, 30_000)
    const busy = late.ok ? late.value.reasons : ['no-answer' as const]
    if (busy.length) {
      rmSync(snapshot.dir, { recursive: true, force: true })
      throw await giveUp(busy)
    }
  }
  await stopService(deps)
  save(deps, record, 'stopped', { databases: databaseVersions(layout.dataDir) })
  deps.log(copy.stepStopped)
  pointAt(layout, 'previous', fromDir)
  pointAt(layout, 'current', toDir)
  save(deps, record, 'switched', { switchedAt: now(deps) })
  deps.log(copy.stepSwitched(record.to))
  await startService(deps)
  return afterVerify(deps, record, await verify(deps, record))
}

export async function leaveRecovery(deps: SwitchDeps) {
  const copy = copyOf(serverUpdateCopy)
  const record = readSwitch(deps.layout.switchFile)
  if (record?.step !== 'recovery') throw new SwitchError(copy.noRecovery)
  await stopService(deps)
  const verdict = dataCompatible(record.databases ?? {}, databaseVersions(deps.layout.dataDir))
  if (!verdict.compatible) {
    await startService(deps)
    throw new SwitchError(copy.stillIncompatible(verdictText(verdict)))
  }
  pointAt(deps.layout, 'current', record.fromDir)
  pointAt(deps.layout, 'previous', record.previousDir)
  if (record.toDir !== record.fromDir && record.toDir !== record.previousDir) removeVersion(deps, record.toDir, true)
  finish(deps, record, outcomeOf(record, 'rolled-back', deps, record.reason))
  await startService(deps)
  deps.log(copy.leftRecovery(record.from))
  return record.outcome
}

export async function bootResume(
  deps: Pick<SwitchDeps, 'layout' | 'log' | 'now' | 'stopAfter'>,
  record: SwitchRecord,
  spawnResumer: (record: SwitchRecord) => Promise<void>,
) {
  const copy = copyOf(serverUpdateCopy)
  const full = deps as SwitchDeps
  if (record.step === 'done') return
  if (record.step === 'recovery') {
    pointAt(deps.layout, 'current', record.fromDir)
    return
  }
  if (record.step === 'switched') {
    await spawnResumer(record)
    deps.log(copy.resumeStarted(record.to))
    return
  }
  if (record.step === 'verified') {
    deps.log(copy.verified(record.to))
    pruneVersions(full)
    finish(full, record, outcomeOf(record, 'installed', full, null))
    return
  }
  if (record.step === 'rolling-back') {
    pointAt(deps.layout, 'current', record.fromDir)
    pointAt(deps.layout, 'previous', record.previousDir)
    if (record.toDir !== record.fromDir && record.toDir !== record.previousDir) removeVersion(full, record.toDir, true)
    deps.log(copy.rolledBack(record.from))
    finish(full, record, outcomeOf(record, 'rolled-back', full, record.reason))
    return
  }
  const reason = copy.interrupted(record.step)
  pointAt(deps.layout, 'current', record.fromDir)
  pointAt(deps.layout, 'previous', record.previousDir)
  deps.log(reason)
  finish(full, record, outcomeOf(record, 'not-installed', full, reason))
}
