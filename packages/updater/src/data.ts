import { randomUUID } from 'node:crypto'
import {
  type Dirent,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statfsSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import { backup, DatabaseSync } from 'node:sqlite'
import { copyOf } from '@dfs/contracts'
import { databaseCopy } from './copy/database.ts'

const NESTED_DEPTH = 2

export function readUserVersion(file: string, timeout = 5000) {
  const db = new DatabaseSync(file, { readOnly: true, timeout })
  try {
    return (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version
  } finally {
    db.close()
  }
}

export function assertIntegrity(db: DatabaseSync, file: string) {
  const rows = db.prepare('PRAGMA integrity_check(1)').all()
  if (rows.length !== 1 || rows[0]?.integrity_check !== 'ok') throw new Error(copyOf(databaseCopy).invalid(file))
}

export function verifiedVersion(file: string) {
  const db = new DatabaseSync(file, { readOnly: true, timeout: 5000 })
  try {
    assertIntegrity(db, file)
    const version = Number(db.prepare('PRAGMA user_version').get()?.user_version)
    if (version < 0) throw new Error(copyOf(databaseCopy).invalid(file))
    return version
  } finally {
    db.close()
  }
}

export function regularDatabase(file: string) {
  const stat = lstatSync(file, { throwIfNoEntry: false })
  for (const suffix of ['', '-wal', '-shm', '-journal']) {
    const item = suffix ? lstatSync(file + suffix, { throwIfNoEntry: false }) : stat
    if (item && (!stat || !item.isFile() || item.nlink !== 1))
      throw new Error(copyOf(databaseCopy).invalid(file + suffix))
  }
  return stat
}

function entriesIn(dir: string) {
  const stat = lstatSync(dir, { throwIfNoEntry: false })
  if (!stat) return []
  if (!stat.isDirectory()) throw new Error(copyOf(databaseCopy).invalid(dir))
  return readdirSync(dir, { withFileTypes: true })
}

function databasesIn(dir: string, prefix: string, depth: number, files: string[]) {
  const entries: Dirent[] = entriesIn(dir)
  const sorted = entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
  for (const entry of sorted) {
    if (/\.db(?:-(?:wal|shm|journal))?$/.test(entry.name)) {
      const name = entry.name.replace(/-(wal|shm|journal)$/, '')
      regularDatabase(join(dir, name))
      if (name === entry.name) files.push(`${prefix}${name}`)
    }
  }
  if (depth <= 0) return
  for (const entry of sorted)
    if (entry.isDirectory() && !entry.name.startsWith('.'))
      databasesIn(join(dir, entry.name), `${prefix}${entry.name}/`, depth - 1, files)
}

export function databaseFiles(dataDir: string) {
  const files: string[] = []
  databasesIn(dataDir, '', 0, files)
  const plugins = entriesIn(join(dataDir, 'data'))
    .filter((entry) => {
      if (entry.isSymbolicLink()) throw new Error(copyOf(databaseCopy).invalid(entry.name))
      return entry.isDirectory()
    })
    .map((entry) => entry.name)
    .sort()
  for (const plugin of plugins) databasesIn(join(dataDir, 'data', plugin), `data/${plugin}/`, NESTED_DEPTH, files)
  return files
}

export function databaseVersions(dataDir: string, read: (file: string) => number = readUserVersion) {
  const versions: Record<string, number> = {}
  for (const name of databaseFiles(dataDir)) {
    try {
      versions[name] = read(join(dataDir, name))
    } catch {
      versions[name] = -1
    }
  }
  return versions
}

export interface DataVerdict {
  compatible: boolean
  newer: string[]
  missing: string[]
  unreadable: string[]
}

export function dataCompatible(before: Record<string, number>, after: Record<string, number>): DataVerdict {
  const newer: string[] = []
  const missing: string[] = []
  const unreadable: string[] = []
  for (const [name, was] of Object.entries(before)) {
    const now = after[name]
    if (was < 0) unreadable.push(name)
    else if (now === undefined) missing.push(name)
    else if (now < 0) unreadable.push(name)
    else if (now > was) newer.push(name)
  }
  for (const [name, now] of Object.entries(after)) {
    if (name in before) continue
    if (now < 0) unreadable.push(name)
    else if (now > 0) newer.push(name)
  }
  return {
    compatible: newer.length === 0 && missing.length === 0 && unreadable.length === 0,
    newer: newer.sort(),
    missing: missing.sort(),
    unreadable: unreadable.sort(),
  }
}

export const SNAPSHOT_FILE = 'snapshot.json'

export interface Snapshot {
  dir: string
  at: number
  databases: Record<string, number>
}

function settleCopy(file: string) {
  const db = new DatabaseSync(file)
  try {
    db.exec('PRAGMA journal_mode = DELETE')
    assertIntegrity(db, file)
    return (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version
  } finally {
    db.close()
  }
}

export function checkSpace(dir: string, files: string[]) {
  const bytes = files.reduce(
    (sum, file) => sum + statSync(file).size + (lstatSync(`${file}-wal`, { throwIfNoEntry: false })?.size ?? 0),
    0,
  )
  const stat = statfsSync(dir)
  if (stat.bavail * stat.bsize < bytes + 1024 * 1024) throw new Error(copyOf(databaseCopy).space(dir))
}

export function verifySnapshot(
  dir: string,
  expected: Record<string, number>,
  progress?: (name: string, index: number) => void,
) {
  const info = JSON.parse(readFileSync(join(dir, SNAPSHOT_FILE), 'utf8')) as Snapshot
  const files = databaseFiles(dir)
  if (files.length !== Object.keys(expected).length || files.length !== Object.keys(info.databases).length)
    throw new Error(copyOf(databaseCopy).invalid(dir))
  for (const [index, name] of files.entries()) {
    progress?.(name, index)
    if (info.databases[name] !== expected[name] || verifiedVersion(join(dir, name)) !== expected[name])
      throw new Error(copyOf(databaseCopy).invalid(name))
  }
}

export async function snapshotDatabases(options: {
  dataDir: string
  target: string
  now?: () => number
  progress?: (name: string, done: number, total: number) => void
}) {
  const { dataDir, target } = options
  const files = databaseFiles(dataDir)
  const partial = `${target}.${randomUUID()}.partial`
  if (lstatSync(target, { throwIfNoEntry: false })) throw new Error(copyOf(databaseCopy).invalid(target))
  checkSpace(
    dataDir,
    files.map((name) => join(dataDir, name)),
  )
  mkdirSync(partial, { recursive: true, mode: 0o700 })
  const databases: Record<string, number> = {}
  try {
    for (const [index, name] of files.entries()) {
      options.progress?.(name, index, files.length)
      const copy = join(partial, name)
      mkdirSync(dirname(copy), { recursive: true, mode: 0o700 })
      const source = new DatabaseSync(join(dataDir, name), { readOnly: true, timeout: 10_000 })
      try {
        await backup(source, copy)
      } finally {
        source.close()
      }
      databases[name] = settleCopy(copy)
      if (databases[name] < 0 || databases[name] !== readUserVersion(join(dataDir, name)))
        throw new Error(copyOf(databaseCopy).invalid(name))
    }
    const at = (options.now ?? Date.now)()
    writeFileSync(join(partial, SNAPSHOT_FILE), `${JSON.stringify({ at, databases }, null, 2)}\n`, {
      mode: 0o600,
      flush: true,
    })
    if (JSON.stringify(databaseFiles(dataDir)) !== JSON.stringify(files))
      throw new Error(copyOf(databaseCopy).invalid(dataDir))
    renameSync(partial, target)
    return { dir: target, at, databases } satisfies Snapshot
  } catch (error) {
    rmSync(partial, { recursive: true, force: true })
    throw error
  }
}
