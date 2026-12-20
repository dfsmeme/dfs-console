import { chmodSync, existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { copyOf } from '@dfs/contracts'
import { assertIntegrity, verifiedVersion } from '@dfs/updater/data'
import { dbMigrationsCopy } from './copy/db-migrations.ts'

export interface Migration {
  version: number
  name: string
  up: (db: DatabaseSync, from: number) => void
}

export interface MigrationReport {
  from: number
  to: number
  backup: string | null
  steps: string[]
}

export type DatabaseOpening =
  | { ok: true; db: DatabaseSync; migrated: MigrationReport | null }
  | {
      ok: false
      kind: 'newer' | 'backup' | 'failed' | 'unreadable'
      message: string
      dbVersion: number | null
      appVersion: number
      backup: string | null
    }

export const KEPT_BACKUPS = 3

const BACKUP_NAME = /^console-v\d+-to-v\d+-\d{8}T\d{6}(?:-\d+)?\.db$/

export function schemaVersionOf(migrations: Migration[]) {
  return migrations.reduce((max, migration) => Math.max(max, migration.version), 0)
}

function userVersion(db: DatabaseSync) {
  const row = db.prepare('PRAGMA user_version').get() as { user_version: number } | undefined
  return row?.user_version ?? 0
}

function pendingOf(migrations: Migration[], from: number) {
  return migrations.filter((migration) => migration.version > from).sort((a, b) => a.version - b.version)
}

function errorText(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

function noSpace(error: unknown) {
  const code = (error as { code?: unknown; errcode?: unknown } | null)?.code
  return code === 'ENOSPC' || /SQLITE_FULL|disk is full|ENOSPC/i.test(errorText(error))
}

export function newerDatabaseMessage(dbVersion: number, appVersion: number) {
  return copyOf(dbMigrationsCopy).newer(dbVersion, appVersion)
}

function runStep(db: DatabaseSync, migration: Migration, from: number) {
  db.exec('BEGIN IMMEDIATE')
  try {
    migration.up(db, from)
    db.exec(`PRAGMA user_version = ${migration.version}`)
    db.exec('COMMIT')
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK')
    throw error
  }
}

export function migrateInPlace(db: DatabaseSync, migrations: Migration[]) {
  const from = userVersion(db)
  const to = schemaVersionOf(migrations)
  if (from > to) throw new Error(newerDatabaseMessage(from, to))
  for (const migration of pendingOf(migrations, from)) runStep(db, migration, from)
}

function stamp(now: Date) {
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}T${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
}

function backupPath(dir: string, from: number, to: number, now: Date) {
  const base = `console-v${from}-to-v${to}-${stamp(now)}`
  let path = join(dir, `${base}.db`)
  for (let n = 2; existsSync(path); n++) path = join(dir, `${base}-${n}.db`)
  return path
}

function backUp(file: string, target: string) {
  const source = new DatabaseSync(file, { readOnly: true, timeout: 5000 })
  try {
    source.prepare('VACUUM INTO ?').run(target)
  } finally {
    source.close()
  }
  chmodSync(target, 0o600)
}

export function pruneBackups(dir: string, keep = KEPT_BACKUPS) {
  let names: string[]
  try {
    names = readdirSync(dir).filter((name) => BACKUP_NAME.test(name))
  } catch {
    return []
  }
  const byAge = names
    .map((name) => ({ name, at: statSync(join(dir, name)).mtimeMs }))
    .sort((a, b) => b.at - a.at || b.name.localeCompare(a.name))
  const removed: string[] = []
  for (const { name } of byAge.slice(keep)) {
    rmSync(join(dir, name), { force: true })
    removed.push(name)
  }
  return removed
}

function readVersion(file: string) {
  const db = new DatabaseSync(file, { readOnly: true, timeout: 5000 })
  try {
    return userVersion(db)
  } finally {
    db.close()
  }
}

export interface MigrationContext {
  snapshot?: string
  progress?: (version: number) => void
}

export function prepareDatabase(
  options: MigrationContext & {
    file: string
    backupDir: string
    migrations: Migration[]
    connect: (file: string) => DatabaseSync
    now?: () => Date
    keepBackups?: number
  },
): DatabaseOpening {
  const appVersion = schemaVersionOf(options.migrations)
  const existed = existsSync(options.file)
  let from = 0
  if (existed) {
    try {
      from = readVersion(options.file)
    } catch (error) {
      return {
        ok: false,
        kind: 'unreadable',
        message: copyOf(dbMigrationsCopy).unreadable(options.file, errorText(error)),
        dbVersion: null,
        appVersion,
        backup: null,
      }
    }
  }
  if (from > appVersion) {
    return {
      ok: false,
      kind: 'newer',
      message: newerDatabaseMessage(from, appVersion),
      dbVersion: from,
      appVersion,
      backup: null,
    }
  }
  const pending = pendingOf(options.migrations, from)
  let backup: string | null = null
  if (existed && pending.length) {
    const target = backupPath(options.backupDir, from, appVersion, (options.now ?? (() => new Date()))())
    try {
      if (!options.snapshot) {
        mkdirSync(options.backupDir, { recursive: true, mode: 0o700 })
        backUp(options.file, target)
      }
      backup = options.snapshot ?? target
      if (verifiedVersion(backup) !== from) throw new Error(copyOf(dbMigrationsCopy).unreadable(backup, from))
      if (!options.snapshot) pruneBackups(options.backupDir, options.keepBackups)
    } catch (error) {
      if (!options.snapshot) rmSync(target, { force: true })
      const reason = noSpace(error) ? copyOf(dbMigrationsCopy).noSpace : errorText(error)
      return {
        ok: false,
        kind: 'backup',
        message: copyOf(dbMigrationsCopy).backupFailed(reason, options.backupDir),
        dbVersion: from,
        appVersion,
        backup: null,
      }
    }
  }
  const db = options.connect(options.file)
  const steps: string[] = []
  for (const [index, migration] of pending.entries()) {
    try {
      if (index === 0) {
        db.exec('BEGIN IMMEDIATE')
        if (userVersion(db) !== from) throw new Error(copyOf(dbMigrationsCopy).unreadable(options.file, from))
      }
      options.progress?.(migration.version)
      migration.up(db, from)
      db.exec(`PRAGMA user_version = ${migration.version}`)
      if (index === pending.length - 1) {
        assertIntegrity(db, options.file)
        db.exec('COMMIT')
      }
      steps.push(migration.name)
    } catch (error) {
      db.close()
      const step = copyOf(dbMigrationsCopy).step(
        index + 1,
        pending.length,
        migration.name,
        migration.version - 1,
        migration.version,
      )
      const lines = [copyOf(dbMigrationsCopy).migrateFailed(step, errorText(error))]
      if (backup) lines.push(copyOf(dbMigrationsCopy).restored(backup))
      lines.push(copyOf(dbMigrationsCopy).fallback)
      return { ok: false, kind: 'failed', message: lines.join('\n'), dbVersion: from, appVersion, backup }
    }
  }
  return {
    ok: true,
    db,
    migrated: pending.length ? { from, to: appVersion, backup, steps } : null,
  }
}
