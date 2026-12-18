import {
  closeSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  writeSync,
} from 'node:fs'
import { dirname, isAbsolute } from 'node:path'
import type { UpdateOutcome } from '@dfs/contracts/desktop'
import type { DataVerdict } from '@dfs/updater/data'
import { VERSION_NAME } from '../service/pointer.ts'

export const SWITCH_FILE = 'update-switch.json'
export const RESUME_PROTOCOL = 1

export const SWITCH_STEPS = [
  'prepared',
  'locked',
  'snapshotted',
  'stopped',
  'switched',
  'verified',
  'rolling-back',
  'recovery',
  'done',
] as const

export type SwitchStep = (typeof SWITCH_STEPS)[number]

export interface SwitchRecord {
  id: string
  resumeProtocol?: number
  step: SwitchStep
  from: string
  to: string
  fromDir: string
  toDir: string
  previousDir: string | null
  startedAt: number
  updatedAt: number
  switchedAt: number | null
  backup: string | null
  databases: Record<string, number> | null
  reason: string | null
  verdict: DataVerdict | null
  outcome: UpdateOutcome | null
}

function syncWrite(file: string, text: string) {
  const fd = openSync(file, 'w', 0o600)
  try {
    writeSync(fd, text)
    fsyncSync(fd)
  } finally {
    closeSync(fd)
  }
}

export function writeSwitch(file: string, record: SwitchRecord) {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
  const staging = `${file}.tmp`
  syncWrite(staging, `${JSON.stringify(record, null, 2)}\n`)
  renameSync(staging, file)
  try {
    const fd = openSync(dirname(file), 'r')
    try {
      fsyncSync(fd)
    } finally {
      closeSync(fd)
    }
  } catch {}
}

export function readSwitch(file: string): SwitchRecord | null {
  try {
    const value = JSON.parse(readFileSync(file, 'utf8')) as SwitchRecord
    if (!value || typeof value !== 'object' || !SWITCH_STEPS.includes(value.step)) return null
    if (typeof value.from !== 'string' || typeof value.to !== 'string') return null
    if (typeof value.fromDir !== 'string' || typeof value.toDir !== 'string') return null
    return value
  } catch {
    return null
  }
}

export function clearSwitch(file: string) {
  rmSync(file, { force: true })
}

export function isOpen(record: SwitchRecord | null) {
  return record !== null && record.step !== 'done'
}

function matchesReleases(record: SwitchRecord) {
  return (
    typeof record.id === 'string' &&
    VERSION_NAME.test(record.id) &&
    VERSION_NAME.test(record.from) &&
    VERSION_NAME.test(record.to) &&
    record.from === record.fromDir &&
    record.to === record.toDir &&
    record.from !== record.to
  )
}

function validVerdict(verdict: DataVerdict | null, compatible: boolean) {
  return (
    verdict?.compatible === compatible &&
    [verdict.newer, verdict.missing, verdict.unreadable].every(
      (names) => Array.isArray(names) && names.every((name) => typeof name === 'string' && name.length > 0),
    ) &&
    (verdict.newer.length + verdict.missing.length + verdict.unreadable.length === 0) === compatible
  )
}

export function completeStep(record: SwitchRecord, acceptBlankReason = false) {
  const { step, previousDir, startedAt, updatedAt, switchedAt, backup, databases, reason, verdict, outcome } = record
  if (
    !matchesReleases(record) ||
    (previousDir !== null && (typeof previousDir !== 'string' || !VERSION_NAME.test(previousDir))) ||
    !Number.isSafeInteger(startedAt) ||
    startedAt <= 0 ||
    !Number.isSafeInteger(updatedAt) ||
    updatedAt < startedAt
  )
    return false
  if (stepIndex(step) >= stepIndex('snapshotted')) {
    if (typeof backup !== 'string' || !isAbsolute(backup)) return false
  } else if (backup !== null) return false
  if (stepIndex(step) >= stepIndex('stopped')) {
    if (!databases || typeof databases !== 'object' || Array.isArray(databases)) return false
    if (!Object.values(databases).every((value) => Number.isSafeInteger(value) && value >= -1)) return false
  } else if (databases !== null) return false
  if (stepIndex(step) >= stepIndex('switched')) {
    if (!switchedAt || !Number.isSafeInteger(switchedAt) || switchedAt < startedAt || switchedAt > updatedAt)
      return false
  } else if (switchedAt !== null) return false
  const hasReason =
    typeof reason === 'string' &&
    (reason.trim().length > 0 || (acceptBlankReason && record.resumeProtocol === RESUME_PROTOCOL))
  if (step === 'recovery')
    return (
      hasReason &&
      validVerdict(verdict, false) &&
      outcome?.kind === 'kept-new' &&
      outcome.from === record.from &&
      outcome.to === record.to &&
      outcome.reason === reason &&
      outcome.backups === backup &&
      typeof outcome.log === 'string' &&
      Number.isSafeInteger(outcome.at) &&
      outcome.at >= startedAt &&
      outcome.at <= updatedAt
    )
  if (outcome !== null) return false
  if (step === 'rolling-back') return hasReason && validVerdict(verdict, true)
  return reason === null && verdict === null
}

export function needsHandoff(file: string, record: SwitchRecord | null) {
  if (!record) {
    try {
      return !!lstatSync(file, { throwIfNoEntry: false })
    } catch {
      return true
    }
  }
  return isOpen(record) && (record.resumeProtocol !== RESUME_PROTOCOL || !completeStep(record, true))
}

export function unverifiedReturn(record: SwitchRecord) {
  const { outcome } = record
  if (record.step !== 'done' || (outcome?.kind !== 'rolled-back' && outcome?.kind !== 'not-installed')) return false
  return (
    record.resumeProtocol !== RESUME_PROTOCOL ||
    outcome.from !== record.from ||
    outcome.to !== record.to ||
    outcome.at < record.startedAt ||
    (outcome.kind === 'rolled-back' && !record.switchedAt)
  )
}

export function stepIndex(step: SwitchStep) {
  return SWITCH_STEPS.indexOf(step)
}
