import { randomBytes } from 'node:crypto'
import { chmodSync, existsSync, lstatSync, mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { copyOf } from '@dfs/contracts'
import type { IdleReason, UpdateOutcome } from '@dfs/contracts/desktop'
import type { StoredRelease } from '@dfs/updater/check-record'
import { type DataVerdict, databaseVersions, snapshotDatabases } from '@dfs/updater/data'
import { verifyFile } from '@dfs/updater/download'
import { VerifyError } from '@dfs/updater/errors'
import { rollbackCheck } from '@dfs/updater/upgrade'
import type { ControlReply } from '../control-socket.ts'
import { serverUpdateCopy } from '../copy/server-update.ts'
import {
  acquireDataDirLock,
  blockedStart,
  lockState,
  processAlive,
  readDataDirLock,
  uncertainLockMessage,
} from '../data-dir-lock.ts'
import { makeReadOnly, makeWritable } from '../service/install.ts'
import { extractPackage } from '../service/package-archive.ts'
import { type PointerName, pointerStyle, readPointer, writePointer } from '../service/pointer.ts'
import { type Systemctl, unitState } from '../service/systemd.ts'
import type { HealthReport } from './health.ts'
import type { ServerLayout } from './layout.ts'
import { recoveryTag } from './recovery-tag.ts'
import {
  completeStep,
  RESUME_PROTOCOL,
  readSwitch,
  type SwitchRecord,
  type SwitchStep,
  writeSwitch,
} from './switch-record.ts'
import { cannotResume, packageIssue, recoveryPosition } from './switch-target.ts'
import type { ResumeDispatch } from './watch.ts'

export const VERIFY_TIMEOUT_MS = 2 * 60_000
const POLL_MS = 2000
const STOP_TIMEOUT_MS = 90_000
export const BLOCKING_REASONS: readonly IdleReason[] = [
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
  ownsLock?: () => boolean
  log: (line: string) => void
  systemctl: Systemctl
  serviceId: () => Promise<string | null>
  control: <T>(path: string, body?: unknown, timeoutMs?: number) => Promise<ControlReply<T>>
  pageStatus: (url: string) => Promise<{ status: number; recovery?: string | null }>
  prepareHere: () => Promise<PrepareReply>
  blockingText: (reasons: IdleReason[]) => string
  stopAfter?: string | null
  verifyTimeoutMs?: number
  now?: () => number
}

export class SwitchError extends Error {}

class StartRefused extends SwitchError {}

export class HandoffError extends SwitchError {}

export class BusyError extends SwitchError {}

export class ConfirmNeeded extends SwitchError {}

function now(deps: SwitchDeps) {
  return (deps.now ?? Date.now)()
}

export function currentName(layout: Pick<ServerLayout, 'prefix' | 'platform'>) {
  return readPointer(layout.prefix, 'current', pointerStyle(layout.platform))
}

function previousName(layout: Pick<ServerLayout, 'prefix' | 'platform'>) {
  return readPointer(layout.prefix, 'previous', pointerStyle(layout.platform))
}

function versionsDir(layout: Pick<ServerLayout, 'prefix'>) {
  return join(layout.prefix, 'versions')
}

function pointAt(layout: ServerLayout, link: PointerName, name: string | null) {
  writePointer(layout.prefix, link, name, pointerStyle(layout.platform))
}

function checkedRecord(layout: ServerLayout, expected?: SwitchRecord | null) {
  const current = readSwitch(layout.switchFile)
  if (cannotResume(layout, current)) throw new HandoffError(copyOf(serverUpdateCopy).handoff(layout.switchFile))
  if (expected !== undefined && !isDeepStrictEqual(current, expected))
    throw new SwitchError(copyOf(serverUpdateCopy).unclaimed)
  return current
}

function save(deps: SwitchDeps, record: SwitchRecord, step: SwitchStep, patch: Partial<SwitchRecord> = {}) {
  if (step !== 'prepared') checkedRecord(deps.layout, record)
  const next = { ...record, ...patch, step, updatedAt: now(deps) }
  if (step !== 'done' && !completeStep(next))
    throw new HandoffError(copyOf(serverUpdateCopy).handoff(deps.layout.switchFile))
  writeSwitch(deps.layout.switchFile, next)
  Object.assign(record, next)
  if (deps.stopAfter === step) process.kill(process.pid, 'SIGKILL')
}

function repairReason(deps: SwitchDeps, record: SwitchRecord) {
  if ((record.step !== 'rolling-back' && record.step !== 'recovery') || record.reason?.trim()) return
  const reason = copyOf(serverUpdateCopy).noStartDetail
  save(deps, record, record.step, { reason, outcome: record.outcome && { ...record.outcome, reason } })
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

function checkPackage(layout: ServerLayout, dir: string, release: string) {
  const issue = packageIssue(dir, release, layout)
  if (issue) throw new SwitchError(copyOf(serverUpdateCopy).badPackage(issue))
}

async function extract(deps: SwitchDeps, file: string, release: string) {
  const versions = versionsDir(deps.layout)
  const target = join(versions, release)
  if (!lstatSync(versions).isDirectory()) throw new SwitchError(copyOf(serverUpdateCopy).badPackage(versions))
  checkPackage(deps.layout, join(versions, deps.layout.release), deps.layout.release)
  if (lstatSync(target, { throwIfNoEntry: false })) {
    checkPackage(deps.layout, target, release)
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
    await extractPackage(file, staging)
    const inner = readdirSync(staging)
    if (inner.length !== 1 || !inner[0]) throw new SwitchError(copyOf(serverUpdateCopy).badPackage(inner.join(', ')))
    const root = join(staging, inner[0])
    checkPackage(deps.layout, root, release)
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
  const state = await unitState(deps.systemctl, deps.layout.unit)
  if (state !== 'inactive' && state !== 'failed') {
    if (!(await deps.serviceId())) throw new SwitchError(copyOf(serverUpdateCopy).notUp)
    const stopped = await deps.systemctl(['stop', `${deps.layout.unit}.service`])
    if (!stopped.ok) throw new SwitchError(stopped.out)
  }
  await waitStopped(deps)
  checkRestart(deps)
}

function checkRestart(deps: SwitchDeps) {
  const { dataDir, port } = deps.layout
  const remaining = lockState(dataDir)
  if (remaining !== 'free') {
    if (remaining === 'interrupted') {
      const lock = acquireDataDirLock(dataDir, {
        kind: 'service',
        port,
        command: process.argv.join(' '),
        cwd: process.cwd(),
      })
      if (lock.ok) lock.release()
    }
    if (lockState(dataDir) !== 'free') throw new SwitchError(uncertainLockMessage(dataDir))
  }
}

async function startService(deps: SwitchDeps, beforeStart?: () => void) {
  checkRestart(deps)
  const reset = await deps.systemctl(['reset-failed', `${deps.layout.unit}.service`])
  if (reset.unconfirmed) throw new SwitchError(copyOf(serverUpdateCopy).startUnknown)
  beforeStart?.()
  const result = await deps.systemctl(['start', '--no-block', `${deps.layout.unit}.service`])
  if (result.unconfirmed) throw new SwitchError(copyOf(serverUpdateCopy).startUnknown)
  if (result.ok === false) throw new StartRefused(result.out?.trim() || copyOf(serverUpdateCopy).noStartDetail)
  if (result.ok !== true) throw new SwitchError(copyOf(serverUpdateCopy).startUnknown)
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

async function verify(
  deps: SwitchDeps,
  record: SwitchRecord,
  target = record.to,
  recovery = false,
): Promise<string | null> {
  const copy = copyOf(serverUpdateCopy)
  const deadline = now(deps) + (deps.verifyTimeoutMs ?? VERIFY_TIMEOUT_MS)
  let last = copy.notUp
  while (now(deps) < deadline) {
    const state = await unitState(deps.systemctl, deps.layout.unit)
    if (state === 'failed') return copy.unitFailed
    const serviceId = state === 'active' ? await deps.serviceId() : null
    if (!serviceId) {
      await new Promise((done) => setTimeout(done, POLL_MS))
      continue
    }
    const confirm = async () => {
      if ((await unitState(deps.systemctl, deps.layout.unit)) !== 'active' || (await deps.serviceId()) !== serviceId)
        throw new SwitchError(copy.notUp)
      return null
    }
    if (recovery) {
      const page = await deps.pageStatus(new URL('/', pageUrl(deps.layout)).href).catch(() => null)
      if (page?.status === 503 && page.recovery === recoveryTag(record.id, serviceId)) return confirm()
      last = copy.pageFailed(page?.status ?? 0)
      await new Promise((done) => setTimeout(done, POLL_MS))
      continue
    }
    const health = await deps.control<HealthReport>('health', undefined, 90_000)
    if (health.ok) {
      const problem = healthProblem(health.value, target)
      if (problem?.final) return problem.text
      if (problem) last = problem.text
      else {
        const status = await deps
          .pageStatus(pageUrl(deps.layout))
          .then((page) => page.status)
          .catch(() => 0)
        if (status === 200) return confirm()
        last = copy.pageFailed(status)
      }
    }
    await new Promise((done) => setTimeout(done, POLL_MS))
  }
  return copy.timedOut(last)
}

function removeVersion(deps: Pick<SwitchDeps, 'layout' | 'log'>, name: string, failed = false) {
  const dir = join(versionsDir(deps.layout), name)
  if (!existsSync(dir)) return
  try {
    makeWritable(dir)
    rmSync(dir, { recursive: true, force: true })
  } catch (error) {
    deps.log(copyOf(serverUpdateCopy).removeLater(dir, (error as Error).message))
    return
  }
  deps.log(failed ? copyOf(serverUpdateCopy).removedNew(dir) : copyOf(serverUpdateCopy).removedOld(dir))
}

export function pruneVersions(deps: Pick<SwitchDeps, 'layout' | 'log'>) {
  const record = readSwitch(deps.layout.switchFile)
  if (cannotResume(deps.layout, record)) return
  const keep = new Set([currentName(deps.layout), previousName(deps.layout)])
  if (record && record.step !== 'done') {
    keep.add(record.fromDir)
    keep.add(record.toDir)
    keep.add(record.previousDir)
  }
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

function finishVerified(deps: SwitchDeps, record: SwitchRecord) {
  finish(deps, record, outcomeOf(record, 'installed', deps, null))
  deps.log(copyOf(serverUpdateCopy).verified(record.to))
  pruneVersions(deps)
  try {
    rmSync(deps.layout.downloads, { recursive: true, force: true })
  } catch (error) {
    deps.log(copyOf(serverUpdateCopy).removeLater(deps.layout.downloads, (error as Error).message))
  }
}

async function afterVerify(deps: SwitchDeps, record: SwitchRecord, problem: string | null) {
  const copy = copyOf(serverUpdateCopy)
  if (problem === null) {
    if (record.step !== 'verified') save(deps, record, 'verified')
    finishVerified(deps, record)
    await deps.control('maintenance-end', undefined, 10_000)
    return record.outcome
  }
  checkedRecord(deps.layout, record)
  deps.log(copy.verifyFailed(problem))
  await stopService(deps)
  const verdict = rollbackCheck(deps.layout.dataDir, record.databases ?? {})
  if (verdict.compatible) {
    save(deps, record, 'rolling-back', { reason: problem, verdict })
    return rollBack(deps, record)
  }
  save(deps, record, 'recovery', { reason: problem, verdict, outcome: outcomeOf(record, 'kept-new', deps, problem) })
  pointAt(deps.layout, 'current', record.fromDir)
  await restoreService(deps, record, true)
  deps.log(copy.recovery(verdictText(verdict)))
  deps.log(copy.recoveryHint(`http://127.0.0.1:${deps.layout.port}/`))
  return record.outcome
}

function checkRecovery(deps: SwitchDeps, record: SwitchRecord, position: 'candidate' | 'original') {
  checkedRecord(deps.layout, record)
  if (
    (deps.ownsLock ? !deps.ownsLock() : position === 'candidate') ||
    recoveryPosition(deps.layout, record) !== position
  )
    throw new HandoffError(copyOf(serverUpdateCopy).handoff(deps.layout.switchFile))
}

function restoreRecoveryPointer(deps: SwitchDeps, record: SwitchRecord) {
  checkRecovery(deps, record, 'candidate')
  const blocked = blockedStart(deps.layout.dataDir)
  if (blocked) throw new SwitchError(blocked)
  pointAt(deps.layout, 'current', record.fromDir)
  checkRecovery(deps, record, 'original')
}

async function prepareRecovery(deps: SwitchDeps, record: SwitchRecord) {
  if (currentName(deps.layout) !== record.fromDir) {
    checkRecovery(deps, record, 'candidate')
    const state = await unitState(deps.systemctl, deps.layout.unit)
    if (state !== 'inactive' && state !== 'failed') throw new SwitchError(copyOf(serverUpdateCopy).startUnknown)
    restoreRecoveryPointer(deps, record)
  } else checkRecovery(deps, record, 'original')
  repairReason(deps, record)
}

async function restoreService(deps: SwitchDeps, record: SwitchRecord, recovery = false) {
  try {
    const state = await unitState(deps.systemctl, deps.layout.unit)
    const guard = recovery ? () => checkRecovery(deps, record, 'original') : undefined
    guard?.()
    if (state === 'inactive' || state === 'failed') await startService(deps, guard)
    const problem = await verify(deps, record, record.from, recovery)
    guard?.()
    if (problem) throw new SwitchError(problem)
  } catch (error) {
    if (error instanceof HandoffError) throw error
    const log = join(deps.layout.dataDir, 'logs', 'console.log')
    throw new SwitchError(
      copyOf(serverUpdateCopy).restoreFailed((error as Error).message, log, record.backup ?? deps.layout.logFile),
    )
  }
}

async function rollBack(deps: SwitchDeps, record: SwitchRecord) {
  pointAt(deps.layout, 'current', record.fromDir)
  pointAt(deps.layout, 'previous', record.previousDir)
  await restoreService(deps, record)
  finish(deps, record, outcomeOf(record, 'rolled-back', deps, record.reason))
  if (record.toDir !== record.fromDir && record.toDir !== record.previousDir) removeVersion(deps, record.toDir, true)
  await deps.control('maintenance-end', undefined, 10_000)
  deps.log(copyOf(serverUpdateCopy).rolledBack(record.from))
  return record.outcome
}

export async function resume(deps: SwitchDeps, record: SwitchRecord) {
  checkedRecord(deps.layout, record)
  const copy = copyOf(serverUpdateCopy)
  if (record.step === 'recovery') await prepareRecovery(deps, record)
  else repairReason(deps, record)
  deps.log(copy.resumed(record.step))
  if (record.step === 'switched') {
    return startCandidate(deps, record)
  }
  if (record.step === 'verified') return afterVerify(deps, record, null)
  if (record.step === 'rolling-back') {
    if (currentName(deps.layout) !== record.fromDir) await stopService(deps)
    return rollBack(deps, record)
  }
  if (record.step === 'recovery') {
    await restoreService(deps, record, true)
    return record.outcome
  }
  if (record.step === 'done') return record.outcome
  const reason = copy.interrupted(record.step)
  pointAt(deps.layout, 'current', record.fromDir)
  pointAt(deps.layout, 'previous', record.previousDir)
  await restoreService(deps, record)
  finish(deps, record, outcomeOf(record, 'not-installed', deps, reason))
  await deps.control('maintenance-end', undefined, 10_000)
  deps.log(reason)
  return record.outcome
}

export async function runSwitch(
  deps: SwitchDeps,
  options: { confirm: boolean; auto?: boolean; prepared?: () => Promise<PrepareReply> },
) {
  const copy = copyOf(serverUpdateCopy)
  const { layout } = deps
  const open = checkedRecord(layout)
  if (open?.step === 'recovery') throw new SwitchError(copy.inRecovery)
  if (open && open.step !== 'done') return resume(deps, open)
  const prepared = options.prepared ? await options.prepared() : await prepare(deps)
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
    throw new ConfirmNeeded(copy.needsConfirm([...new Set(reasons)].join('\n')))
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
  if (fromDir !== from) throw new SwitchError(copy.wrongRelease(fromDir, from))
  const toDir = await extract(deps, prepared.file, release.version)
  if (toDir === fromDir) {
    deps.log(copy.already(release.version))
    return null
  }
  const record: SwitchRecord = {
    id: randomBytes(6).toString('hex'),
    resumeProtocol: RESUME_PROTOCOL,
    step: 'prepared',
    from,
    to: release.version,
    fromDir,
    toDir,
    previousDir: previousName(layout),
    startedAt: now(deps),
    updatedAt: now(deps),
    switchedAt: null,
    backup: null,
    databases: null,
    reason: null,
    verdict: null,
    outcome: null,
  }
  checkedRecord(layout, open)
  save(deps, record, 'prepared')
  const begun = await deps.control<{ reasons: IdleReason[]; drained: boolean }>(
    'maintenance-begin',
    { to: record.to },
    90_000,
  )
  const cancel = () => {
    if (!open) return finish(deps, record, null)
    checkedRecord(layout, record)
    writeSwitch(layout.switchFile, open)
  }
  if (!begun.ok && begun.reason === 'failed') {
    cancel()
    throw new SwitchError(begun.message)
  }
  const giveUp = async (busy: IdleReason[]) => {
    checkedRecord(layout, record)
    await deps.control('maintenance-end', options.auto ? { block: busy[0] ?? 'write' } : undefined, 10_000)
    cancel()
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
      checkedRecord(layout, record)
      rmSync(snapshot.dir, { recursive: true, force: true })
      throw await giveUp(busy)
    }
  }
  await stopService(deps)
  if (!isDeepStrictEqual(snapshot.databases, databaseVersions(layout.dataDir)))
    throw new SwitchError(copy.verifyFailed(snapshot.dir))
  save(deps, record, 'stopped', { databases: snapshot.databases })
  deps.log(copy.stepStopped)
  pointAt(layout, 'previous', fromDir)
  pointAt(layout, 'current', toDir)
  save(deps, record, 'switched', { switchedAt: now(deps) })
  deps.log(copy.stepSwitched(record.to))
  return startCandidate(deps, record)
}

async function startCandidate(deps: SwitchDeps, record: SwitchRecord) {
  checkedRecord(deps.layout, record)
  const state = await unitState(deps.systemctl, deps.layout.unit)
  if (state === 'inactive' || state === 'failed') {
    try {
      await startService(deps)
    } catch (error) {
      if (error instanceof StartRefused) return afterVerify(deps, record, error.message)
      if (error instanceof SwitchError) throw error
      throw new SwitchError(copyOf(serverUpdateCopy).startUnknown)
    }
  }
  return afterVerify(deps, record, await verify(deps, record))
}

export async function leaveRecovery(deps: SwitchDeps) {
  const copy = copyOf(serverUpdateCopy)
  const record = checkedRecord(deps.layout)
  if (record?.step !== 'recovery') throw new SwitchError(copy.noRecovery)
  await prepareRecovery(deps, record)
  await stopService(deps)
  checkRecovery(deps, record, 'original')
  const verdict = rollbackCheck(deps.layout.dataDir, record.databases ?? {})
  if (!verdict.compatible) {
    await restoreService(deps, record, true)
    throw new SwitchError(copy.stillIncompatible(verdictText(verdict)))
  }
  save(deps, record, 'rolling-back', { verdict, outcome: null })
  await rollBack(deps, record)
  deps.log(copy.leftRecovery(record.from))
  return record.outcome
}

export async function bootResume(
  deps: Pick<SwitchDeps, 'layout' | 'log' | 'now' | 'stopAfter' | 'ownsLock'>,
  record: SwitchRecord,
  spawnResumer: (record: SwitchRecord) => Promise<ResumeDispatch>,
) {
  const copy = copyOf(serverUpdateCopy)
  const full = deps as SwitchDeps
  checkedRecord(deps.layout, record)
  if (record.step === 'done') return
  if (record.step === 'recovery') {
    if (currentName(deps.layout) !== record.fromDir) restoreRecoveryPointer(full, record)
    else checkRecovery(full, record, 'original')
    repairReason(full, record)
    return
  }
  repairReason(full, record)
  if (record.step === 'switched') {
    const status = await spawnResumer(record)
    if (status === 'started') deps.log(copy.resumeStarted(record.to))
    else if (status === 'accepted') deps.log(copy.resumeSubmitted(record.to))
    return
  }
  if (record.step === 'verified') {
    finishVerified(full, record)
    return
  }
  pointAt(deps.layout, 'current', record.fromDir)
  pointAt(deps.layout, 'previous', record.previousDir)
  await spawnResumer(record)
}
