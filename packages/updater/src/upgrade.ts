import { randomUUID } from 'node:crypto'
import { lstatSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { copyOf } from '@dfs/contracts'
import { databaseCopy } from './copy/database.ts'
import {
  databaseVersions,
  dataCompatible,
  readUserVersion,
  regularDatabase,
  type Snapshot,
  snapshotDatabases,
  verifiedVersion,
  verifySnapshot,
} from './data.ts'
import { acquireDataDirLock } from './data-lock.ts'
import { type PluginDatabase, pluginDatabases, pluginFormats, probePlugin } from './formats.ts'

export const CONSOLE_FORMAT = 16
export const INVENTORY = 'database-state.json'
export const PROGRESS = 'migration-progress.json'

type Versions = Record<string, number>
export interface Inventory {
  release: string
  databases: Versions
  pending: null | { to: string; snapshot: Snapshot }
}

export function atomicJson(file: string, value: unknown) {
  const tmp = `${file}.${randomUUID()}.tmp`
  try {
    writeFileSync(tmp, JSON.stringify(value), { flag: 'wx', mode: 0o600, flush: true })
    renameSync(tmp, file)
  } finally {
    rmSync(tmp, { force: true })
  }
}

function validVersions(value: unknown): value is Versions {
  return (
    !!value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.entries(value).every(
      ([name, v]) =>
        /^(?:[^/\\]+\/)*[^/\\]+\.db$/.test(name) &&
        !name.split('/').some((part) => part === '.' || part === '..') &&
        Number.isSafeInteger(v) &&
        v >= 0,
    )
  )
}

export function readInventory(home: string): Inventory | null {
  const path = join(home, INVENTORY)
  if (!lstatSync(path, { throwIfNoEntry: false })) return null
  const value = JSON.parse(readFileSync(path, 'utf8')) as Inventory
  const pending = value.pending
  if (
    typeof value.release !== 'string' ||
    !validVersions(value.databases) ||
    (pending !== null &&
      (!pending?.to ||
        !validVersions(pending.snapshot?.databases) ||
        dirname(pending.snapshot.dir) !== join(home, 'backups')))
  )
    throw new Error(copyOf(databaseCopy).invalid(path))
  return value
}

export function requireDatabases(home: string, expected: Versions) {
  if (!validVersions(expected)) throw new Error(copyOf(databaseCopy).invalid(home))
  for (const [name, version] of Object.entries(expected)) {
    const file = join(home, name)
    const stat = regularDatabase(file)
    if (!stat || (!stat.size && version !== 0) || readUserVersion(file) < version)
      throw new Error(copyOf(databaseCopy).missing(file))
  }
}

export function inspectDatabases(home: string, inventory: Inventory | null, consoleVersion: number) {
  if (inventory) {
    requireDatabases(home, inventory.databases)
  }
  for (const dir of ['data', ...pluginDatabases.map((id) => dirname(pluginFormats[id].name)), 'data/styles']) {
    const path = join(home, dir)
    const stat = lstatSync(path, { throwIfNoEntry: false })
    if (stat && !stat.isDirectory()) throw new Error(copyOf(databaseCopy).invalid(path))
  }
  const file = join(home, 'console.db')
  const stat = regularDatabase(file)
  let from = 0
  if (stat) {
    const db = new DatabaseSync(file, { readOnly: true, timeout: 5000 })
    try {
      from = Number(db.prepare('PRAGMA user_version').get()?.user_version)
      if (from > consoleVersion) throw new Error(copyOf(databaseCopy).newer(file, from, consoleVersion))
      if (from < 0) throw new Error(copyOf(databaseCopy).invalid(file))
      if (from || db.prepare('SELECT 1 FROM sqlite_schema LIMIT 1').get()) {
        if (!db.prepare("SELECT 1 FROM sqlite_schema WHERE name='threads' AND type='table'").get())
          throw new Error(copyOf(databaseCopy).invalid(file))
        db.prepare('SELECT id,project_id,provider,model,permission_mode,provider_session_id FROM threads LIMIT 0')
      }
      if (from > 0) {
        db.prepare('SELECT key,value FROM settings LIMIT 0')
        db.prepare('SELECT id,session_hash FROM devices LIMIT 0')
        db.prepare('SELECT id,dir FROM projects LIMIT 0')
      }
    } finally {
      db.close()
    }
  }
  const pending: PluginDatabase[] = []
  for (const id of pluginDatabases) {
    const probe = probePlugin(join(home, pluginFormats[id].name), id)
    if (probe?.blank && inventory && pluginFormats[id].name in inventory.databases) {
      const original = inventory.pending?.snapshot
      if (!original || !probePlugin(join(original.dir, pluginFormats[id].name), id)?.blank)
        throw new Error(copyOf(databaseCopy).missing(pluginFormats[id].name))
    }
    if (probe && !stat?.size) throw new Error(copyOf(databaseCopy).missing(file))
    if (probe?.pending) pending.push(id)
  }
  return { from, existing: !!stat?.size, pending }
}

export function rollbackCheck(home: string, before: Versions) {
  const after = databaseVersions(home, (file) => {
    const known = Object.keys(before).find((name) => join(home, name) === file)
    const version = verifiedVersion(file)
    if (known && version < before[known]) return -1
    if (version === 0) {
      const db = new DatabaseSync(file, { readOnly: true })
      try {
        if (db.prepare('SELECT 1 FROM sqlite_schema LIMIT 1').get() && !known) return -1
      } finally {
        db.close()
      }
    }
    return version
  })
  return dataCompatible(before, after)
}

export async function stageSnapshot(
  home: string,
  to: string,
  inventory: Inventory | null,
  progress?: (name: string, index: number, total: number) => void,
) {
  const backups = join(home, 'backups')
  const stat = lstatSync(backups, { throwIfNoEntry: false })
  if (stat && !stat.isDirectory()) throw new Error(copyOf(databaseCopy).invalid(backups))
  const snapshot = await snapshotDatabases({
    dataDir: home,
    target: join(backups, `upgrade-${Date.now()}-${randomUUID()}`),
    progress,
  })
  verifySnapshot(snapshot.dir, snapshot.databases)
  atomicJson(join(home, INVENTORY), {
    release: inventory?.release ?? '',
    databases: snapshot.databases,
    pending: { to, snapshot },
  } satisfies Inventory)
  return snapshot
}

export function finishUpgrade(home: string, release: string) {
  const previous = readInventory(home)
  if (previous) requireDatabases(home, previous.databases)
  const databases = databaseVersions(home)
  if (!validVersions(databases)) throw new Error(copyOf(databaseCopy).invalid(home))
  atomicJson(join(home, INVENTORY), { release, databases, pending: null } satisfies Inventory)
}

export async function withInstallSnapshot<T>(
  home: string,
  port: number,
  to: string,
  install: (snapshot: Snapshot) => T | Promise<T>,
  beforeSnapshot?: () => Promise<void>,
) {
  const lock = acquireDataDirLock(home, { kind: 'desktop', port, command: 'install', cwd: process.cwd() })
  if (!lock.ok) throw new Error(lock.error ?? copyOf(databaseCopy).occupied)
  try {
    const state = readInventory(home)
    if (state?.pending) throw new Error(copyOf(databaseCopy).recovery(state.pending.snapshot.dir))
    inspectDatabases(home, state, CONSOLE_FORMAT)
    if (beforeSnapshot) await beforeSnapshot()
    const snapshot = await stageSnapshot(home, to, state)
    if (!lock.owns(home)) throw new Error(copyOf(databaseCopy).occupied)
    try {
      return await install(snapshot)
    } catch (error) {
      throw new Error(`${(error as Error).message}\n${copyOf(databaseCopy).recovery(snapshot.dir)}`)
    }
  } finally {
    lock.release()
  }
}

export function legacyExpected(home: string, release: string) {
  const path = join(home, 'desktop', 'update-install.json')
  if (!lstatSync(path, { throwIfNoEntry: false })) return
  const { record } = JSON.parse(readFileSync(path, 'utf8'))
  if (record?.to === release) requireDatabases(home, record.databases)
}
