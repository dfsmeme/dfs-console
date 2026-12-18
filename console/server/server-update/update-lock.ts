import { randomUUID } from 'node:crypto'
import {
  closeSync,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  type Stats,
  unlinkSync,
  writeSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import type { ServerLayout } from './layout.ts'
import { resumeKey, running, withAdmission } from './resume-record.ts'
import { completeStep, isOpen, needsHandoff, readSwitch, SWITCH_FILE, type SwitchRecord } from './switch-record.ts'
import { matchesTarget } from './switch-target.ts'
import { inspectUpdateLock, lockHolder } from './update-lock-holder.ts'

export { lockHolder } from './update-lock-holder.ts'

type Refusal = 'unknown' | 'busy' | 'unclaimed' | 'handoff' | number
type Lock = { ok: true; release: () => void; owns: () => boolean } | { ok: false; reason: Refusal }

function matches(file: string, identity: Stats, text: string) {
  const current = lstatSync(file, { throwIfNoEntry: false })
  return (
    current?.isFile() &&
    current.nlink === 1 &&
    current.dev === identity.dev &&
    current.ino === identity.ino &&
    readFileSync(file, 'utf8') === text
  )
}

export function canStartForUpdate(layout: ServerLayout, record: SwitchRecord | null) {
  if (!needsHandoff(layout.switchFile, record)) return matchesTarget(layout, record, true)
  if (
    !record ||
    record.resumeProtocol !== undefined ||
    record.step !== 'switched' ||
    !completeStep(record) ||
    !matchesTarget(layout, record, true)
  )
    return false
  const owner = lockHolder(layout.lockFile)
  return !!owner && owner !== 'unknown' && owner.at <= record.startedAt
}

interface Admission {
  layout?: ServerLayout
  resume?: { file: string; key: string | null }
  ticket?: string
  timeout?: number
}

function refusal(db: DatabaseSync, options: Admission, switchFile: string): Refusal | null {
  const record = readSwitch(switchFile)
  if (needsHandoff(switchFile, record) || !matchesTarget(options.layout, record)) return 'handoff'
  const pid = running(db)
  const key = record && isOpen(record) ? resumeKey(record) : null
  if (options.resume && options.resume.key !== key) return 'unclaimed'
  if (options.ticket === undefined) return pid
  if (pid !== process.pid || !record || !key || record.step === 'recovery') return 'unclaimed'
  const match = db.prepare('SELECT 1 FROM claim WHERE id = 1 AND ticket = ? AND step = ?').get(options.ticket, key)
  return match ? null : 'unclaimed'
}

function acquire(file: string, db: DatabaseSync, options: Admission, switchFile: string): Lock {
  const reason = refusal(db, options, switchFile)
  if (reason) return { ok: false, reason }
  const found = inspectUpdateLock(file)
  if (found === 'unknown') return { ok: false, reason: found }
  if (found) {
    if (!found.dead) return { ok: false, reason: found.owner.pid }
    if (!matches(file, found.identity, found.text)) return { ok: false, reason: 'unknown' }
    unlinkSync(file)
  }
  const text = JSON.stringify({ pid: process.pid, at: Date.now(), id: randomUUID() })
  let fd: number
  try {
    fd = openSync(file, 'wx', 0o600)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') return { ok: false, reason: 'unknown' }
    throw error
  }
  let identity: Stats
  try {
    identity = fstatSync(fd)
    writeSync(fd, text)
  } finally {
    closeSync(fd)
  }
  if (!matches(file, identity, text)) return { ok: false, reason: 'unknown' }
  let released = false
  const release = () => {
    if (released) return
    released = true
    if (matches(file, identity, text)) unlinkSync(file)
  }
  const changed = refusal(db, options, switchFile)
  if (changed) {
    release()
    return { ok: false, reason: changed }
  }
  return { ok: true, release, owns: () => !released && !!matches(file, identity, text) }
}

export function takeLock(file: string, options: Admission = {}): Lock {
  const switchFile = options.resume?.file ?? join(dirname(file), SWITCH_FILE)
  const record = readSwitch(switchFile)
  if (needsHandoff(switchFile, record) || !matchesTarget(options.layout, record))
    return { ok: false, reason: 'handoff' }
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
  const lock = withAdmission(file, (db) => acquire(file, db, options, switchFile), options.timeout)
  return lock === 'busy' ? { ok: false, reason: lock } : lock
}
