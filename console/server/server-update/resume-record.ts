import { existsSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { processAlive } from '@dfs/updater/data-lock'
import type { SwitchRecord } from './switch-record.ts'

export const RESUME_TICKET = 'DFS_UPDATE_RESUME_TICKET'

export function resumeKey(record: SwitchRecord) {
  return `${record.id}:${record.step}`
}

export function running(db: DatabaseSync) {
  const pid = db.prepare('SELECT pid FROM running WHERE id = 1').get()?.pid
  return typeof pid === 'number' && pid > 0 && processAlive(pid) ? pid : null
}

export function guardFile(lockFile: string) {
  return `${lockFile}.resume.sqlite`
}

export function resumeHolder(lockFile: string): number | 'busy' | null {
  const path = guardFile(lockFile)
  if (!existsSync(path)) return null
  const db = new DatabaseSync(path, { readOnly: true })
  try {
    if (!db.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'running'").get()) return null
    return running(db)
  } catch (error) {
    if ((error as { errcode?: number }).errcode === 5) return 'busy'
    throw error
  } finally {
    db.close()
  }
}

export function withAdmission<T>(file: string, action: (db: DatabaseSync) => T, timeout = 1000): T | 'busy' {
  const db = new DatabaseSync(guardFile(file), { timeout })
  try {
    try {
      db.exec('BEGIN EXCLUSIVE')
    } catch (error) {
      if ((error as { errcode?: number }).errcode === 5) return 'busy'
      throw error
    }
    db.exec('CREATE TABLE IF NOT EXISTS running (id INTEGER PRIMARY KEY, pid INTEGER NOT NULL)')
    db.exec('CREATE TABLE IF NOT EXISTS claim (id INTEGER PRIMARY KEY, ticket TEXT NOT NULL, step TEXT NOT NULL)')
    const result = action(db)
    db.exec('COMMIT')
    return result
  } finally {
    db.close()
  }
}
