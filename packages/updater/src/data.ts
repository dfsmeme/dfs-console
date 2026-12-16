import { type Dirent, mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { backup, DatabaseSync } from 'node:sqlite'

const NESTED_DEPTH = 2

export function readUserVersion(file: string, timeout = 5000) {
  const db = new DatabaseSync(file, { readOnly: true, timeout })
  try {
    return (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version
  } finally {
    db.close()
  }
}

function databasesIn(dir: string, prefix: string, depth: number, files: string[]) {
  let entries: Dirent[]
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch {
    return
  }
  const sorted = entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
  for (const entry of sorted) if (entry.isFile() && entry.name.endsWith('.db')) files.push(`${prefix}${entry.name}`)
  if (depth <= 0) return
  for (const entry of sorted)
    if (entry.isDirectory() && !entry.name.startsWith('.'))
      databasesIn(join(dir, entry.name), `${prefix}${entry.name}/`, depth - 1, files)
}

export function databaseFiles(dataDir: string) {
  const files: string[] = []
  databasesIn(dataDir, '', 0, files)
  let plugins: string[] = []
  try {
    plugins = readdirSync(join(dataDir, 'data'), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort()
  } catch {}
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
    return (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version
  } finally {
    db.close()
  }
}

export async function snapshotDatabases(options: { dataDir: string; target: string; now?: () => number }) {
  const { dataDir, target } = options
  const partial = `${target}.partial`
  rmSync(partial, { recursive: true, force: true })
  mkdirSync(partial, { recursive: true, mode: 0o700 })
  const databases: Record<string, number> = {}
  try {
    for (const name of databaseFiles(dataDir)) {
      const copy = join(partial, name)
      mkdirSync(dirname(copy), { recursive: true, mode: 0o700 })
      const source = new DatabaseSync(join(dataDir, name), { readOnly: true, timeout: 10_000 })
      try {
        await backup(source, copy)
      } finally {
        source.close()
      }
      databases[name] = settleCopy(copy)
    }
    const at = (options.now ?? Date.now)()
    writeFileSync(join(partial, SNAPSHOT_FILE), `${JSON.stringify({ at, databases }, null, 2)}\n`, { mode: 0o600 })
    renameSync(partial, target)
    return { dir: target, at, databases } satisfies Snapshot
  } catch (error) {
    rmSync(partial, { recursive: true, force: true })
    throw error
  }
}
