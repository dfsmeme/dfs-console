import type { DatabaseSync } from 'node:sqlite'
import { copyOf, type StoryboardAuthor } from '@dfs/contracts'
import { projectStoreCopy } from './copy/project-store.ts'
import { transaction } from './database.ts'
import type { Diff } from './records.ts'
import type { StoredTurn } from './turns.ts'

const VERSIONS_KEPT = 100
const TURNS_KEPT = 200

export class RevisionConflict extends Error {}

export interface ProjectTables {
  docs: string
  turns: string
  seen: string
}

export interface VersionTable {
  table: string
  column: string
}

export interface ItemVersion<T> {
  version: number
  content: T
  by: StoryboardAuthor
  at: number
}

interface VersionRow {
  version: number
  content: string
  author: StoryboardAuthor
  at: number
}

interface Parser<T> {
  parse(value: unknown): T
}

function versionOf<T>(row: VersionRow, parser: Parser<T>): ItemVersion<T> {
  return { version: row.version, content: parser.parse(JSON.parse(row.content)), by: row.author, at: row.at }
}

export function seenUpsert(table: string) {
  return `INSERT INTO ${table} (project_id, item_id, version) VALUES (?, ?, ?) ON CONFLICT (project_id, item_id) DO UPDATE SET version = max(version, excluded.version)`
}

export class ProjectStore {
  protected readonly db: DatabaseSync
  protected readonly projectId: string
  readonly #tables: ProjectTables

  constructor(db: DatabaseSync, projectId: string, tables: ProjectTables) {
    this.db = db
    this.projectId = projectId
    this.#tables = tables
  }

  revision(): number | null {
    const row = this.db.prepare(`SELECT revision FROM ${this.#tables.docs} WHERE project_id = ?`).get(this.projectId) as
      | { revision: number }
      | undefined
    return row?.revision ?? null
  }

  protected loadDoc(): { revision: number; doc: unknown } | null {
    const row = this.db
      .prepare(`SELECT revision, doc FROM ${this.#tables.docs} WHERE project_id = ?`)
      .get(this.projectId) as { revision: number; doc: string } | undefined
    return row ? { revision: row.revision, doc: JSON.parse(row.doc) } : null
  }

  protected checkRevision(expected: number | null) {
    const current = this.revision()
    if (current !== expected) throw new RevisionConflict(copyOf(projectStoreCopy).changedElsewhere(current, expected))
  }

  protected writeDoc(expected: number | null, doc: unknown, revision: number, at: number) {
    this.checkRevision(expected)
    this.db
      .prepare(
        `INSERT INTO ${this.#tables.docs} (project_id, revision, doc, updated_at) VALUES (?, ?, ?, ?)
         ON CONFLICT (project_id) DO UPDATE SET revision = excluded.revision, doc = excluded.doc, updated_at = excluded.updated_at`,
      )
      .run(this.projectId, revision, JSON.stringify(doc), at)
  }

  protected keepVersion(
    { table, column }: VersionTable,
    item: { id: string; version: number; by: StoryboardAuthor; at: number },
    content: unknown,
  ) {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO ${table} (project_id, ${column}, version, content, author, at) VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(this.projectId, item.id, item.version, JSON.stringify(content), item.by, item.at)
    this.db
      .prepare(
        `DELETE FROM ${table} WHERE project_id = ? AND ${column} = ? AND version NOT IN
           (SELECT version FROM ${table} WHERE project_id = ? AND ${column} = ? ORDER BY version DESC LIMIT ?)`,
      )
      .run(this.projectId, item.id, this.projectId, item.id, VERSIONS_KEPT)
  }

  protected versions<T>({ table, column }: VersionTable, parser: Parser<T>, id: string): ItemVersion<T>[] {
    const rows = this.db
      .prepare(
        `SELECT version, content, author, at FROM ${table} WHERE project_id = ? AND ${column} = ? ORDER BY version`,
      )
      .all(this.projectId, id) as unknown as VersionRow[]
    return rows.map((row) => versionOf(row, parser))
  }

  protected version<T>(
    { table, column }: VersionTable,
    parser: Parser<T>,
    id: string,
    version: number | 'latest',
  ): ItemVersion<T> | null {
    const which = version === 'latest' ? 'ORDER BY version DESC LIMIT 1' : 'AND version = ?'
    const row = this.db
      .prepare(`SELECT version, content, author, at FROM ${table} WHERE project_id = ? AND ${column} = ? ${which}`)
      .get(this.projectId, id, ...(version === 'latest' ? [] : [version])) as unknown as VersionRow | undefined
    return row ? versionOf(row, parser) : null
  }

  protected countVersions(tables: readonly VersionTable[]): Map<string, number> {
    const counts = new Map<string, number>()
    for (const { table, column } of tables) {
      const rows = this.db
        .prepare(`SELECT ${column} AS id, count(*) AS n FROM ${table} WHERE project_id = ? GROUP BY ${column}`)
        .all(this.projectId) as { id: string; n: number }[]
      for (const row of rows) counts.set(row.id, row.n)
    }
    return counts
  }

  turn(turnId: string): StoredTurn | null {
    const row = this.db
      .prepare(`SELECT thread_id, entry, undone_at FROM ${this.#tables.turns} WHERE project_id = ? AND turn_id = ?`)
      .get(this.projectId, turnId) as { thread_id: string; entry: string; undone_at: number | null } | undefined
    if (!row) return null
    const { diff, interleaved } = JSON.parse(row.entry) as { diff: Diff; interleaved: string[] }
    return { threadId: row.thread_id, diff, interleaved, undoneAt: row.undone_at }
  }

  saveTurn(turnId: string, turn: StoredTurn, now: number) {
    const { turns } = this.#tables
    this.db
      .prepare(
        `INSERT INTO ${turns} (project_id, turn_id, thread_id, entry, updated_at, undone_at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (project_id, turn_id) DO UPDATE SET entry = excluded.entry, updated_at = excluded.updated_at, undone_at = excluded.undone_at`,
      )
      .run(
        this.projectId,
        turnId,
        turn.threadId,
        JSON.stringify({ diff: turn.diff, interleaved: turn.interleaved }),
        now,
        turn.undoneAt,
      )
    this.db
      .prepare(
        `DELETE FROM ${turns} WHERE project_id = ? AND turn_id NOT IN
           (SELECT turn_id FROM ${turns} WHERE project_id = ? ORDER BY updated_at DESC LIMIT ?)`,
      )
      .run(this.projectId, this.projectId, TURNS_KEPT)
  }

  seen(): Map<string, number> {
    const rows = this.db
      .prepare(`SELECT item_id, version FROM ${this.#tables.seen} WHERE project_id = ?`)
      .all(this.projectId) as { item_id: string; version: number }[]
    return new Map(rows.map((row) => [row.item_id, row.version]))
  }

  see(items: readonly { id: string; version: number }[]) {
    if (items.length === 0) return
    transaction(this.db, () => {
      const see = this.db.prepare(seenUpsert(this.#tables.seen))
      for (const item of items) see.run(this.projectId, item.id, item.version)
    })
  }

  assetNames(ids: readonly string[]): Map<string, string> {
    const rows = this.db
      .prepare('SELECT asset_id, name FROM asset_names WHERE asset_id IN (SELECT value FROM json_each(?))')
      .all(JSON.stringify(ids)) as { asset_id: string; name: string }[]
    return new Map(rows.map((row) => [row.asset_id, row.name]))
  }

  saveAssetNames(names: ReadonlyMap<string, string>, now: number) {
    const upsert = this.db.prepare(
      `INSERT INTO asset_names (asset_id, name, gone, updated_at) VALUES (?, ?, 0, ?)
       ON CONFLICT (asset_id) DO UPDATE SET name = excluded.name, gone = 0, updated_at = excluded.updated_at
       WHERE asset_names.name <> excluded.name OR asset_names.gone <> 0`,
    )
    for (const [id, name] of names) upsert.run(id, name, now)
  }
}
