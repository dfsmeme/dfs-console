import { CitationSource, sourceKey } from '@dfs/contracts'
import { BOOKMARKS_LIMIT, type StoredItem } from '../../shared/items.ts'
import { type Database, transaction } from '../db.ts'

export interface StoredBookmark {
  key: string
  source: CitationSource
  item: StoredItem
}

interface Row {
  source_key: string
  source: string
  item: string
}

export class BookmarksFull extends Error {}

export class Bookmarks {
  readonly #db: Database

  constructor(db: Database) {
    this.#db = db
  }

  list(projectId: string): StoredBookmark[] {
    const rows = this.#db
      .prepare('SELECT source_key, source, item FROM project_bookmarks WHERE project_id = ? ORDER BY id')
      .all(projectId) as unknown as Row[]
    return rows.flatMap((row) => {
      const source = CitationSource.safeParse(JSON.parse(row.source))
      return source.success
        ? [{ key: row.source_key, source: source.data, item: JSON.parse(row.item) as StoredItem }]
        : []
    })
  }

  has(projectId: string, source: CitationSource) {
    return (
      this.#db
        .prepare('SELECT 1 FROM project_bookmarks WHERE project_id = ? AND source_key = ?')
        .get(projectId, sourceKey(source)) !== undefined
    )
  }

  add(projectId: string, source: CitationSource, item: StoredItem, now = Date.now()) {
    return transaction(this.#db, () => {
      if (this.has(projectId, source)) return false
      const { count } = this.#db
        .prepare('SELECT COUNT(*) AS count FROM project_bookmarks WHERE project_id = ?')
        .get(projectId) as { count: number }
      if (count >= BOOKMARKS_LIMIT) throw new BookmarksFull()
      this.#db
        .prepare(
          'INSERT INTO project_bookmarks (project_id, source_key, source, item, created_at) VALUES (?, ?, ?, ?, ?)',
        )
        .run(projectId, sourceKey(source), JSON.stringify(source), JSON.stringify(item), now)
      return true
    })
  }

  remove(projectId: string, source: CitationSource) {
    const result = this.#db
      .prepare('DELETE FROM project_bookmarks WHERE project_id = ? AND source_key = ?')
      .run(projectId, sourceKey(source))
    return Number(result.changes) > 0
  }

  remember(projectId: string, key: string, item: StoredItem) {
    this.#db
      .prepare('UPDATE project_bookmarks SET item = ? WHERE project_id = ? AND source_key = ?')
      .run(JSON.stringify(item), projectId, key)
  }

  move(projectId: string, moved: (source: CitationSource) => CitationSource | null) {
    return transaction(this.#db, () => {
      let count = 0
      for (const bookmark of this.list(projectId)) {
        const next = moved(bookmark.source)
        if (!next) continue
        const key = sourceKey(next)
        if (key === bookmark.key) continue
        this.#db.prepare('DELETE FROM project_bookmarks WHERE project_id = ? AND source_key = ?').run(projectId, key)
        this.#db
          .prepare('UPDATE project_bookmarks SET source_key = ?, source = ? WHERE project_id = ? AND source_key = ?')
          .run(key, JSON.stringify(next), projectId, bookmark.key)
        count += 1
      }
      return count
    })
  }

  forget(projectId: string) {
    this.#db.prepare('DELETE FROM project_bookmarks WHERE project_id = ?').run(projectId)
  }
}
