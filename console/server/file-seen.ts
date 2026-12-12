import type { Stats } from 'node:fs'
import type { FileMark } from '../shared/project-files.ts'
import type { Database } from './db.ts'

export const SEEN_MARGIN_MS = 1000
export const SEEN_ROW_LIMIT = 5000

export function ancestorsOf(path: string) {
  const result = ['']
  let index = path.indexOf('/')
  while (index >= 0) {
    result.push(path.slice(0, index))
    index = path.indexOf('/', index + 1)
  }
  if (path) result.push(path)
  return result
}

export function markOfStat(stat: Pick<Stats, 'birthtimeMs' | 'mtimeMs' | 'ctimeMs'>, seenAt: number): FileMark | null {
  const limit = seenAt + SEEN_MARGIN_MS
  if (stat.birthtimeMs > 0 && stat.birthtimeMs > limit) return 'added'
  if (Math.max(stat.mtimeMs, stat.ctimeMs) > limit) return 'modified'
  return null
}

export class FileSeen {
  readonly #db: Database
  readonly #cache = new Map<string, Map<string, number>>()

  constructor(db: Database) {
    this.#db = db
  }

  #rows(projectId: string) {
    let rows = this.#cache.get(projectId)
    if (!rows) {
      rows = new Map()
      const found = this.#db
        .prepare('SELECT path, seen_at FROM project_file_seen WHERE project_id = ?')
        .all(projectId) as unknown as { path: string; seen_at: number }[]
      for (const row of found) rows.set(row.path, row.seen_at)
      this.#cache.set(projectId, rows)
    }
    return rows
  }

  started(projectId: string) {
    return this.#rows(projectId).has('')
  }

  ensureStart(projectId: string, now = Date.now()) {
    if (!this.started(projectId)) this.mark(projectId, [''], now)
  }

  seenAt(projectId: string, path: string) {
    const rows = this.#rows(projectId)
    let latest = 0
    for (const ancestor of ancestorsOf(path)) latest = Math.max(latest, rows.get(ancestor) ?? 0)
    return latest
  }

  markOf(projectId: string) {
    return (path: string, stat: Pick<Stats, 'birthtimeMs' | 'mtimeMs' | 'ctimeMs'>) =>
      markOfStat(stat, this.seenAt(projectId, path))
  }

  mark(projectId: string, paths: readonly string[], now = Date.now()) {
    const rows = this.#rows(projectId)
    const insert = this.#db.prepare(
      'INSERT INTO project_file_seen (project_id, path, seen_at) VALUES (?, ?, ?) ON CONFLICT(project_id, path) DO UPDATE SET seen_at = excluded.seen_at',
    )
    this.#db.exec('BEGIN IMMEDIATE')
    try {
      if (paths.includes('')) {
        this.#db.prepare('DELETE FROM project_file_seen WHERE project_id = ?').run(projectId)
        rows.clear()
      }
      for (const path of paths) {
        insert.run(projectId, path, now)
        rows.set(path, now)
      }
      this.#db.exec('COMMIT')
    } catch (error) {
      this.#db.exec('ROLLBACK')
      throw error
    }
    if (rows.size > SEEN_ROW_LIMIT) this.#fold(projectId, rows)
  }

  #fold(projectId: string, rows: Map<string, number>) {
    const sorted = [...rows.entries()].filter(([path]) => path !== '').sort((a, b) => a[1] - b[1])
    const oldest = sorted.slice(0, Math.floor(sorted.length / 2))
    const newest = oldest.at(-1)?.[1] ?? 0
    const remove = this.#db.prepare('DELETE FROM project_file_seen WHERE project_id = ? AND path = ?')
    this.#db.exec('BEGIN IMMEDIATE')
    try {
      for (const [path] of oldest) {
        remove.run(projectId, path)
        rows.delete(path)
      }
      const root = Math.max(rows.get('') ?? 0, newest)
      this.#db
        .prepare(
          'INSERT INTO project_file_seen (project_id, path, seen_at) VALUES (?, ?, ?) ON CONFLICT(project_id, path) DO UPDATE SET seen_at = excluded.seen_at',
        )
        .run(projectId, '', root)
      rows.set('', root)
      this.#db.exec('COMMIT')
    } catch (error) {
      this.#db.exec('ROLLBACK')
      throw error
    }
  }

  forget(projectId: string) {
    this.#db.prepare('DELETE FROM project_file_seen WHERE project_id = ?').run(projectId)
    this.#cache.delete(projectId)
  }
}
