import { closeSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeSync } from 'node:fs'
import { dirname } from 'node:path'
import type { UpdateOutcome } from '@dfs/contracts/desktop'
import type { DataVerdict } from '@dfs/updater/data'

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

export function stepIndex(step: SwitchStep) {
  return SWITCH_STEPS.indexOf(step)
}
