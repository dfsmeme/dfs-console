import type { DatabaseSync } from 'node:sqlite'
import {
  type AssignCollectionsBody,
  COLLECTION_NAME_LIMIT,
  type CollectionResponse,
  copyOf,
  newCollectionId,
} from '@dfs/contracts'
import { collectionsCopy } from './copy/collections.ts'

export interface CollectionTables {
  favorites: string
  item: string
}

export interface CollectionsOptions {
  db: DatabaseSync
  tables: CollectionTables
  existing: (ids: readonly string[]) => readonly string[]
  changed: () => void
  now?: () => number
}

export interface CollectionRow {
  id: string
  name: string
  createdAt: number
}

export interface ItemMarks {
  favorite: boolean
  collections: string[]
}

const NAME_ORDER = new Intl.Collator('zh', { numeric: true, sensitivity: 'accent' })
const PICKED = 'SELECT value FROM json_each(?)'

export function cleanCollectionName(name: string) {
  return name
    .replace(/[\r\n\t]+/g, ' ')
    .trim()
    .slice(0, COLLECTION_NAME_LIMIT)
    .trim()
}

function nameKey(name: string) {
  return name.normalize('NFKC').toLocaleLowerCase()
}

export class Collections {
  readonly #db: DatabaseSync
  readonly #tables: CollectionTables
  readonly #existing: CollectionsOptions['existing']
  readonly #changed: () => void
  readonly #now: () => number

  constructor({ db, tables, existing, changed, now = Date.now }: CollectionsOptions) {
    this.#db = db
    this.#tables = tables
    this.#existing = existing
    this.#changed = changed
    this.#now = now
  }

  list(): CollectionRow[] {
    const rows = this.#db.prepare('SELECT id, name, created_at FROM collections').all() as {
      id: string
      name: string
      created_at: number
    }[]
    return rows
      .map((row) => ({ id: row.id, name: row.name, createdAt: row.created_at }))
      .sort((a, b) => NAME_ORDER.compare(a.name, b.name) || a.createdAt - b.createdAt)
  }

  get(id: string) {
    return this.list().find((collection) => collection.id === id)
  }

  named(name: string) {
    const key = nameKey(cleanCollectionName(name))
    return this.list().find((collection) => nameKey(collection.name) === key)
  }

  #insert(name: string) {
    const id = newCollectionId()
    this.#db.prepare('INSERT INTO collections (id, name, created_at) VALUES (?, ?, ?)').run(id, name, this.#now())
    return id
  }

  #nameProblem(name: string, except: string | null) {
    if (!name) return copyOf(collectionsCopy).emptyName
    const taken = this.named(name)
    return taken && taken.id !== except ? copyOf(collectionsCopy).exists(taken.name) : null
  }

  create(raw: string): CollectionResponse {
    const name = cleanCollectionName(raw)
    const error = this.#nameProblem(name, null)
    if (error) return { ok: false, error }
    const id = this.#insert(name)
    this.#changed()
    return { ok: true, id }
  }

  rename(id: string, raw: string): CollectionResponse {
    if (!this.get(id)) return { ok: false, error: copyOf(collectionsCopy).missing }
    const name = cleanCollectionName(raw)
    const error = this.#nameProblem(name, id)
    if (error) return { ok: false, error }
    this.#db.prepare('UPDATE collections SET name = ? WHERE id = ?').run(name, id)
    this.#changed()
    return { ok: true, id }
  }

  remove(id: string) {
    const removed = this.#db.prepare('DELETE FROM collections WHERE id = ?').run(id).changes > 0
    if (removed) this.#changed()
    return removed
  }

  #together<T>(run: () => T): T {
    this.#db.exec('BEGIN IMMEDIATE')
    try {
      const result = run()
      this.#db.exec('COMMIT')
      return result
    } catch (error) {
      this.#db.exec('ROLLBACK')
      throw error
    }
  }

  assign({ ids, add, remove, create }: AssignCollectionsBody): CollectionResponse {
    if (add.some((id) => !this.get(id))) return { ok: false, error: copyOf(collectionsCopy).missing }
    const name = create === null ? null : cleanCollectionName(create)
    const error = name === null ? null : this.#nameProblem(name, null)
    if (error) return { ok: false, error }
    const { item } = this.#tables
    const picked = JSON.stringify(this.#existing(ids))
    const created = this.#together(() => {
      const made = name === null ? null : this.#insert(name)
      const put = this.#db.prepare(
        `INSERT OR IGNORE INTO collection_items (collection_id, ${item}, added_at) SELECT ?, value, ? FROM json_each(?)`,
      )
      for (const id of made ? [...add, made] : add) put.run(id, this.#now(), picked)
      const take = this.#db.prepare(`DELETE FROM collection_items WHERE collection_id = ? AND ${item} IN (${PICKED})`)
      for (const id of remove) take.run(id, JSON.stringify(ids))
      return made
    })
    this.#changed()
    return { ok: true, id: created }
  }

  favorite(ids: readonly string[], favorite: boolean) {
    const { favorites, item } = this.#tables
    const result = favorite
      ? this.#db
          .prepare(`INSERT OR IGNORE INTO ${favorites} (${item}, added_at) SELECT value, ? FROM json_each(?)`)
          .run(this.#now(), JSON.stringify(this.#existing(ids)))
      : this.#db.prepare(`DELETE FROM ${favorites} WHERE ${item} IN (${PICKED})`).run(JSON.stringify(ids))
    if (result.changes > 0) this.#changed()
  }

  forget(id: string) {
    const { favorites, item } = this.#tables
    this.#db.prepare(`DELETE FROM ${favorites} WHERE ${item} = ?`).run(id)
    this.#db.prepare(`DELETE FROM collection_items WHERE ${item} = ?`).run(id)
  }

  marks(ids: readonly string[]) {
    const { favorites: starred, item } = this.#tables
    const picked = JSON.stringify(ids)
    const favorites = new Set(
      (
        this.#db.prepare(`SELECT ${item} AS id FROM ${starred} WHERE ${item} IN (${PICKED})`).all(picked) as {
          id: string
        }[]
      ).map((row) => row.id),
    )
    const inside = new Map<string, string[]>()
    const rows = this.#db
      .prepare(
        `SELECT ${item} AS id, collection_id FROM collection_items WHERE ${item} IN (${PICKED}) ORDER BY added_at, collection_id`,
      )
      .all(picked) as { id: string; collection_id: string }[]
    for (const row of rows) {
      const held = inside.get(row.id)
      if (held) held.push(row.collection_id)
      else inside.set(row.id, [row.collection_id])
    }
    return (id: string): ItemMarks => ({ favorite: favorites.has(id), collections: inside.get(id) ?? [] })
  }
}
