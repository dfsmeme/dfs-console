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
import { uptime } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { DATA_DIR_LOCK_FILE, type DataDirLock } from '@dfs/contracts/desktop'
import { localLock as readDataDirLock } from '@dfs/contracts/local-console'

export function processAlive(pid: number) {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

export type LockResult =
  | { ok: true; instanceId: string; owns: (dir: string) => boolean; release: () => void }
  | { ok: false; holder: DataDirLock | null; unsafe: boolean; error?: string }

export { readDataDirLock }

export const OWNER_GUARD = 'console.owner.sqlite'
const DEVICE_PROOF = 1
const INODE_PROOF = 2

function identity(path: string, kind: 'file' | 'directory' | 'root') {
  const stats = kind === 'root' ? statSync(path, { bigint: true }) : lstatSync(path, { bigint: true })
  if (kind === 'file' ? !stats.isFile() || stats.nlink !== 1n : !stats.isDirectory()) return null
  return { dev: stats.dev, ino: stats.ino }
}

function fileKey(id: { dev: bigint; ino: bigint }) {
  return [id.dev, id.ino].join('/')
}

type FileId = NonNullable<ReturnType<typeof identity>>

interface Owner {
  record: DataDirLock
  raw: string
  ids: FileId[]
}

function ownerOf(dataDir: string): Owner | null {
  const dir = join(dataDir, DATA_DIR_LOCK_FILE)
  const file = join(dir, 'owner.json')
  const ids = [
    identity(dataDir, 'root'),
    identity(dir, 'directory'),
    identity(file, 'file'),
    identity(join(dataDir, OWNER_GUARD), 'file'),
  ].filter((id) => id !== null)
  if (ids.length !== 4 || readdirSync(dir).length !== 1) return null
  const raw = readFileSync(file, 'utf8')
  const record = JSON.parse(raw)
  return validRecord(record) ? { record, raw, ids } : null
}

function proofOf({ ids, raw }: Owner, name: (id: FileId) => string) {
  return createHash('sha256')
    .update(JSON.stringify(ids.map(name)))
    .update(raw)
    .digest('hex')
}

const deviceProof = (owner: Owner) => proofOf(owner, fileKey)
const inodeProof = (owner: Owner) => proofOf(owner, (id) => String(id.ino))

function beforeBoot(record: DataDirLock) {
  return record.startedAt > 0 && record.startedAt < Date.now() - uptime() * 1000
}

function renumberedProof(owner: Owner, stored: unknown) {
  const dev = owner.ids[0]?.dev
  if (dev === undefined || !beforeBoot(owner.record) || owner.ids.some((id) => id.dev !== dev)) return false
  const major = dev - (dev & 0xffn)
  for (let minor = 0n; minor < 256n; minor++) {
    if (proofOf(owner, (id) => fileKey({ dev: major + minor, ino: id.ino })) === stored) return true
  }
  return false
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

function storedProof(db: DatabaseSync, id = DEVICE_PROOF) {
  return db.prepare('SELECT proof FROM console_owner WHERE id=?').get(id)?.proof
}

function proves(db: DatabaseSync, owner: Owner) {
  const stored = storedProof(db)
  return (
    storedProof(db, INODE_PROOF) === inodeProof(owner) ||
    stored === deviceProof(owner) ||
    renumberedProof(owner, stored)
  )
}

const heldGuards = new Map<string, DatabaseSync>()

function verifiedOwner(dir: string, opened?: DatabaseSync) {
  try {
    const owner = ownerOf(dir)
    if (!owner) return false
    return opened ? proves(opened, owner) : guardIssue(dir, owner) === null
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

export function guardIssue(dataDir: string, expected?: Owner) {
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
    const held = heldGuards.get(fileKey(id))
    if (held) return expected && proves(held, expected) ? null : file
    if (stat.size === 0) return expected ? file : null
    if (!usesRollbackJournal(file)) return file
    probe = new DatabaseSync(file, { readOnly: true })
    probe.exec('PRAGMA trusted_schema=OFF')
    if (expected) return proves(probe, expected) ? null : file
    return /^[0-9a-f]{64}$/.test(String(storedProof(probe))) ? null : file
  } catch {
    return file
  } finally {
    probe?.close()
  }
}

function guardFree(dataDir: string) {
  if (!verifiedOwner(dataDir)) return false
  const file = join(dataDir, OWNER_GUARD)
  let probe: DatabaseSync | undefined
  try {
    const id = identity(file, 'file')
    if (!id || heldGuards.has(fileKey(id))) return false
    probe = new DatabaseSync(file)
    probe.exec('PRAGMA trusted_schema=OFF; BEGIN IMMEDIATE; ROLLBACK')
    return true
  } catch {
    return false
  } finally {
    probe?.close()
  }
}

export function activeLock(dataDir: string, alive = processAlive) {
  const holder = readDataDirLock(dataDir)
  if (!holder || !alive(holder.pid)) return null
  return beforeBoot(holder) && guardFree(dataDir) ? null : holder
}

export function lockState(dataDir: string, alive = processAlive) {
  const path = join(dataDir, DATA_DIR_LOCK_FILE)
  const stat = lstatSync(path, { throwIfNoEntry: false })
  if (!stat) return guardIssue(dataDir) ? 'unknown' : 'free'
  const holder = readDataDirLock(dataDir)
  if (!holder) return 'unknown'
  if (stat.isDirectory() && !verifiedOwner(dataDir)) return 'unknown'
  if (activeLock(dataDir, alive)) return 'active'
  return stat.isDirectory() ? 'interrupted' : 'unknown'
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
      if (!holder || !verifiedOwner(dataDir, guard) || (alive(holder.pid) && !beforeBoot(holder))) return refused()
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
    const written = ownerOf(dataDir)
    if (!written) return refused()
    const proof = inodeProof(written)
    guard.exec('CREATE TABLE IF NOT EXISTS console_owner(id INTEGER PRIMARY KEY,proof TEXT NOT NULL)')
    const save = guard.prepare('INSERT OR REPLACE INTO console_owner(id,proof) VALUES(?,?)')
    save.run(DEVICE_PROOF, deviceProof(written))
    save.run(INODE_PROOF, proof)
    guard.exec('COMMIT; BEGIN IMMEDIATE')
    const owns = (dir: string) => {
      try {
        const current = acquired && ownerOf(dir)
        return current !== false && current !== null && inodeProof(current) === proof
      } catch {
        return false
      }
    }
    const guardFile = identity(guardPath, 'file')
    if (!guardFile || !verifiedOwner(dataDir, guard)) return refused()
    const guardId = fileKey(guardFile)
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
