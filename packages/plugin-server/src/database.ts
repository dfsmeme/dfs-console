import { randomUUID } from 'node:crypto'
import { mkdirSync, writeSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { copyOf, PLUGIN_DATA_DIR_ENV } from '@dfs/contracts'
import { localLock } from '@dfs/contracts/local-console'
import { databaseCopy } from '@dfs/updater/copy/database'
import { assertIntegrity, checkSpace, verifiedVersion } from '@dfs/updater/data'
import { processAlive } from '@dfs/updater/data-lock'
import { inspectFormat, type PluginDatabase, pluginFormats, probePlugin } from '@dfs/updater/formats'

function backupDatabase(file: string, id: PluginDatabase, version: number) {
  const dir = join(dirname(file), '.backups')
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  checkSpace(dir, [file])
  const target = join(dir, `${id}-v${version}-${randomUUID()}.db`)
  const source = new DatabaseSync(file, { readOnly: true, timeout: 5000 })
  try {
    source.prepare('VACUUM INTO ?').run(target)
    if (verifiedVersion(target) !== version) throw new Error(copyOf(databaseCopy).invalid(target))
    return target
  } finally {
    source.close()
  }
}

function checkOwner() {
  const dir = process.env[PLUGIN_DATA_DIR_ENV]
  const instance = process.env.DFS_PLUGIN_MIGRATION_OWNER
  if (!dir || !instance) throw new Error(copyOf(databaseCopy).occupied)
  const holder = localLock(dirname(dirname(dir)))
  if (holder?.instanceId !== instance || !processAlive(holder.pid)) throw new Error(copyOf(databaseCopy).occupied)
}

export function transaction<T>(db: DatabaseSync, run: () => T): T {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = run()
    db.exec('COMMIT')
    return result
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

export function openPluginDatabase(file: string, id: PluginDatabase, upgrade: (db: DatabaseSync) => void) {
  const memory = file === ':memory:'
  const { version, name } = pluginFormats[id]
  const before = memory ? null : probePlugin(file, id)
  const mode = process.env.DFS_PLUGIN_MIGRATE
  if (mode) checkOwner()
  if (!mode && process.env.DFS_PLUGIN_MIGRATION_OWNER && before?.pending)
    throw new Error(copyOf(databaseCopy).invalid(file))
  if ((mode || process.env.DFS_PLUGIN_REQUIRED?.split(',').includes(id)) && !before)
    throw new Error(copyOf(databaseCopy).missing(file))
  if (!memory) mkdirSync(dirname(file), { recursive: true })
  const db = new DatabaseSync(file, { timeout: 10000 })
  let backup: string | undefined
  try {
    if (!before || before.pending) {
      db.exec('BEGIN IMMEDIATE')
      const current = inspectFormat(db, id)
      if (current.pending) {
        if (!current.blank) {
          assertIntegrity(db, file)
          if (mode && process.env.DFS_PLUGIN_SNAPSHOT) {
            backup = join(process.env.DFS_PLUGIN_SNAPSHOT, name)
            if (verifiedVersion(backup) !== current.from) throw new Error(copyOf(databaseCopy).invalid(backup))
          } else backup = backupDatabase(file, id, current.from)
        } else if (before && !before.blank) throw new Error(copyOf(databaseCopy).invalid(file))
        if (mode) {
          checkOwner()
          writeSync(1, 'migrate\n')
        }
        upgrade(db)
        db.exec(`PRAGMA user_version = ${version}`)
        if (inspectFormat(db, id).pending) throw new Error(copyOf(databaseCopy).invalid(file))
        assertIntegrity(db, file)
      }
      if (mode) checkOwner()
      db.exec('COMMIT')
    } else if (inspectFormat(db, id).pending) throw new Error(copyOf(databaseCopy).invalid(file))
    if (!memory) db.exec('PRAGMA journal_mode = WAL')
    return db
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK')
    db.close()
    if (backup) throw new Error(`${(error as Error).message}\n${copyOf(databaseCopy).recovery(backup)}`)
    throw error
  }
}

export function migrateOnly(id: PluginDatabase, open: (file: string) => DatabaseSync) {
  if (process.env.DFS_PLUGIN_MIGRATE !== id) return
  const dir = process.env[PLUGIN_DATA_DIR_ENV]
  if (!dir) throw new Error(PLUGIN_DATA_DIR_ENV)
  const file = join(dir, ...pluginFormats[id].name.split('/').slice(2))
  open(file).close()
  process.exit(0)
}
