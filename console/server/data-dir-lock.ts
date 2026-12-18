import { createHash, randomUUID } from 'node:crypto'
import {
  closeSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  renameSync,
  rmdirSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { copyOf } from '@dfs/contracts'
import {
  DATA_DIR_LOCK_FILE,
  DATABASE_EXIT_CODE,
  type DataDirLock,
  describeDataDirLock,
  LOCKED_EXIT_CODE,
} from '@dfs/contracts/desktop'
import { localLock as readDataDirLock } from '@dfs/contracts/local-console'
import { mainCopy } from './copy/main.ts'
import { processAlive } from './process-alive.ts'

export type LockResult =
  | { ok: true; instanceId: string; owns: (dir: string) => boolean; release: () => void }
  | { ok: false; holder: DataDirLock | null; unsafe: boolean; error?: string }

export { processAlive, readDataDirLock }

export const OWNER_GUARD = 'console.owner.sqlite'

function identity(path: string, kind: 'file' | 'directory' | 'root') {
  const stats = kind === 'root' ? statSync(path, { bigint: true }) : lstatSync(path, { bigint: true })
  if (kind === 'file' ? !stats.isFile() || stats.nlink !== 1n : !stats.isDirectory()) return null
  return [stats.dev, stats.ino].join('/')
}

function ownerProof(dataDir: string) {
  const dir = join(dataDir, DATA_DIR_LOCK_FILE)
  const file = join(dir, 'owner.json')
  const ids = [
    identity(dataDir, 'root'),
    identity(dir, 'directory'),
    identity(file, 'file'),
    identity(join(dataDir, OWNER_GUARD), 'file'),
  ]
  if (ids.includes(null) || readdirSync(dir).length !== 1) return null
  const raw = readFileSync(file, 'utf8')
  if (!validRecord(JSON.parse(raw))) return null
  return createHash('sha256').update(JSON.stringify(ids)).update(raw).digest('hex')
}

function validRecord(record: DataDirLock) {
  if (
    !Number.isSafeInteger(record.pid) ||
    record.pid <= 0 ||
    record.pid > 2147483647 ||
    !Number.isSafeInteger(record.startedAt) ||
    record.startedAt <= 0 ||
    !Number.isInteger(record.port) ||
    record.port < 1 ||
    record.port > 65535 ||
    !['service', 'desktop'].includes(record.kind) ||
    typeof record.command !== 'string' ||
    !record.command.trim() ||
    typeof record.cwd !== 'string' ||
    !isAbsolute(record.cwd) ||
    typeof record.instanceId !== 'string' ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(record.instanceId)
  )
    return false
  return true
}

function storedProof(db: DatabaseSync) {
  return db.prepare('SELECT proof FROM console_owner WHERE id=1').get()?.proof
}

const heldGuards = new Map<string, DatabaseSync>()

function verifiedOwner(dir: string, opened?: DatabaseSync) {
  try {
    const proof = ownerProof(dir)
    if (!proof) return false
    return opened ? storedProof(opened) === proof : guardIssue(dir, proof) === null
  } catch {
    return false
  }
}

function usesRollbackJournal(file: string) {
  const fd = openSync(file, 'r')
  try {
    const versions = Buffer.alloc(2)
    return readSync(fd, versions, 0, 2, 18) === 2 && versions[0] === 1 && versions[1] === 1
  } finally {
    closeSync(fd)
  }
}

function guardIssue(dataDir: string, expected?: string) {
  const file = join(dataDir, OWNER_GUARD)
  let probe: DatabaseSync | undefined
  try {
    for (const side of ['-wal', '-shm', '-journal']) {
      if (lstatSync(file + side, { throwIfNoEntry: false })) return file + side
    }
    const stat = lstatSync(file, { throwIfNoEntry: false })
    if (!stat) return expected ? file : null
    const id = identity(file, 'file')
    if (!id) return file
    const held = heldGuards.get(id)
    if (held) return expected && storedProof(held) === expected ? null : file
    if (stat.size === 0) return expected ? file : null
    if (!usesRollbackJournal(file)) return file
    probe = new DatabaseSync(file, { readOnly: true })
    probe.exec('PRAGMA trusted_schema=OFF')
    const proof = storedProof(probe)
    if (expected) return proof === expected ? null : file
    return /^[0-9a-f]{64}$/.test(String(proof)) ? null : file
  } catch {
    return file
  } finally {
    probe?.close()
  }
}

export function uncertainLockMessage(dataDir: string) {
  const file = join(dataDir, DATA_DIR_LOCK_FILE)
  const issue = guardIssue(dataDir)
  return issue ? copyOf(mainCopy).guardProblem(issue) : copyOf(mainCopy).uncertainLock(file)
}

export function lockState(dataDir: string, alive = processAlive) {
  const path = join(dataDir, DATA_DIR_LOCK_FILE)
  const stat = lstatSync(path, { throwIfNoEntry: false })
  if (!stat) return guardIssue(dataDir) ? 'unknown' : 'free'
  const holder = readDataDirLock(dataDir)
  if (!holder) return 'unknown'
  if (stat.isDirectory() && !verifiedOwner(dataDir)) return 'unknown'
  if (alive(holder.pid)) return 'active'
  return stat.isDirectory() ? 'interrupted' : 'unknown'
}

export function blockedStart(dataDir: string) {
  const state = lockState(dataDir)
  if (state === 'free' || state === 'interrupted') return null
  const holder = readDataDirLock(dataDir)
  if (state === 'active' && holder) return describeDataDirLock(holder, dataDir)
  return uncertainLockMessage(dataDir)
}

export function acquireDataDirLock(
  dataDir: string,
  mine: Omit<DataDirLock, 'pid' | 'startedAt'>,
  alive: (pid: number) => boolean = processAlive,
): LockResult {
  const file = join(dataDir, DATA_DIR_LOCK_FILE)
  const owner = join(file, 'owner.json')
  const instanceId = randomUUID()
  const record: DataDirLock = { ...mine, instanceId, pid: process.pid, startedAt: Date.now() }
  if (!validRecord(record)) return { ok: false, holder: null, unsafe: true }
  let guard: DatabaseSync | undefined
  let acquired = false
  const refused = (): LockResult => {
    const holder = readDataDirLock(dataDir)
    return { ok: false, holder, unsafe: !holder || !alive(holder.pid) }
  }
  try {
    mkdirSync(dataDir, { recursive: true, mode: 0o700 })
    const existing = lstatSync(file, { throwIfNoEntry: false })
    if (existing && !existing.isDirectory()) return refused()
    if (existing && !verifiedOwner(dataDir)) return { ok: false, holder: readDataDirLock(dataDir), unsafe: true }
    const guardPath = join(dataDir, OWNER_GUARD)
    const stat = lstatSync(guardPath, { throwIfNoEntry: false })
    if (!existing && guardIssue(dataDir)) return { ok: false, holder: null, unsafe: true }
    if (stat && (!stat.isFile() || stat.nlink !== 1)) return refused()
    guard = new DatabaseSync(guardPath)
    guard.exec('PRAGMA trusted_schema=OFF')
    try {
      guard.exec('PRAGMA busy_timeout = 250; BEGIN IMMEDIATE')
    } catch (error) {
      if ((error as { errcode?: number }).errcode === 5) return refused()
      throw error
    }

    if (stat?.size && !/^[0-9a-f]{64}$/.test(String(storedProof(guard)))) return refused()
    let interrupted = false
    try {
      mkdirSync(file, { mode: 0o700 })
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
      const holder = readDataDirLock(dataDir)
      if (!holder || alive(holder.pid) || !verifiedOwner(dataDir, guard)) return refused()
      interrupted = true
    }
    const temp = join(file, instanceId)
    try {
      writeFileSync(temp, JSON.stringify(record), { flag: 'wx', mode: 0o600 })
      renameSync(temp, owner)
    } catch (error) {
      try {
        unlinkSync(temp)
      } catch {}
      if (!interrupted) {
        try {
          rmdirSync(file)
        } catch {}
      }
      throw error
    }
    const proof = ownerProof(dataDir)
    if (!proof) return refused()
    guard.exec('CREATE TABLE IF NOT EXISTS console_owner(id INTEGER PRIMARY KEY,proof TEXT NOT NULL)')
    guard.prepare('INSERT OR REPLACE INTO console_owner(id,proof) VALUES(1,?)').run(proof)
    guard.exec('COMMIT; BEGIN IMMEDIATE')
    const owns = (dir: string) => {
      try {
        return acquired && ownerProof(dir) === proof
      } catch {
        return false
      }
    }
    const guardId = identity(guardPath, 'file')
    if (!guardId || !verifiedOwner(dataDir, guard)) return refused()
    heldGuards.set(guardId, guard)
    acquired = true
    return {
      ok: true,
      instanceId,
      owns,
      release: () => {
        if (!acquired) return
        try {
          if (!owns(dataDir)) return
          unlinkSync(owner)
          rmdirSync(file)
        } catch {
        } finally {
          acquired = false
          heldGuards.delete(guardId)
          guard?.close()
        }
      },
    }
  } catch (error) {
    return { ok: false, holder: null, unsafe: true, error: (error as Error).message }
  } finally {
    if (!acquired) guard?.close()
  }
}

export type HeldLock = Extract<LockResult, { ok: true }>

export class DataLockError extends Error {
  readonly exitCode: number
  constructor(message: string, exitCode = DATABASE_EXIT_CODE) {
    super(message)
    this.exitCode = exitCode
  }
}

export function takeDataLock(dir: string, port: number, kind: DataDirLock['kind']) {
  const result = acquireDataDirLock(dir, {
    port,
    kind,
    command: launchCommand(process.env, process.argv),
    cwd: process.cwd(),
  })
  if (result.ok) return result
  const path = join(dir, DATA_DIR_LOCK_FILE)
  if (result.error) throw new DataLockError(copyOf(mainCopy).lockFailure(path, result.error))
  if (result.unsafe || !result.holder) throw new DataLockError(uncertainLockMessage(dir))
  throw new DataLockError(describeDataDirLock(result.holder, dir), LOCKED_EXIT_CODE)
}

export function launchCommand(env: Record<string, string | undefined>, argv: string[]) {
  return env.npm_lifecycle_script || argv.join(' ')
}
