import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import {
  BoardStyle,
  boardBeforeShotList,
  copyOf,
  PanelContent,
  Storyboard,
  type StoryboardAuthor,
  type StoryboardPanel,
} from '@dfs/contracts'
import { dbCopy } from './copy/db.ts'
import { type Diff, panelContent, parseKey } from './records.ts'
import { addUsedIds, emptyUsedIds, type UsedId, type UsedIds, usedInContent, usedInPanels } from './used-ids.ts'

export type Database = DatabaseSync

export const DB_FILE = 'storyboard.db'
export const PANEL_VERSIONS_KEPT = 100
export const TURNS_KEPT = 200
const SCHEMA_VERSION = 7
const MAIN_STYLE_VERSION = 5
const SEEN_VERSION = 6
const USED_IDS_VERSION = 7

const SCHEMA = `
CREATE TABLE IF NOT EXISTS panel_boards (
  project_id TEXT PRIMARY KEY,
  revision INTEGER NOT NULL,
  doc TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS panel_versions (
  project_id TEXT NOT NULL,
  panel_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  content TEXT NOT NULL,
  author TEXT NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (project_id, panel_id, version)
);
CREATE TABLE IF NOT EXISTS panel_turns (
  project_id TEXT NOT NULL,
  turn_id TEXT NOT NULL,
  thread_id TEXT NOT NULL,
  entry TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  undone_at INTEGER,
  PRIMARY KEY (project_id, turn_id)
);
CREATE TABLE IF NOT EXISTS main_style_pending (
  project_id TEXT PRIMARY KEY
);
CREATE TABLE IF NOT EXISTS style_inherit_since (
  at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS climb_bases (
  project_id TEXT NOT NULL,
  climb_id TEXT NOT NULL,
  base TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (project_id, climb_id)
);
CREATE TABLE IF NOT EXISTS climb_drafts (
  project_id TEXT NOT NULL,
  climb_id TEXT NOT NULL,
  round INTEGER NOT NULL,
  panels TEXT NOT NULL,
  saved_at INTEGER NOT NULL,
  PRIMARY KEY (project_id, climb_id, round)
);
CREATE TABLE IF NOT EXISTS climb_decisions (
  project_id TEXT NOT NULL,
  climb_id TEXT NOT NULL,
  round INTEGER NOT NULL,
  item TEXT NOT NULL,
  decision TEXT NOT NULL,
  mapping TEXT NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (project_id, climb_id, round, item)
);
CREATE TABLE IF NOT EXISTS panel_seen (
  project_id TEXT NOT NULL,
  item_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  PRIMARY KEY (project_id, item_id)
);
CREATE TABLE IF NOT EXISTS used_ids (
  project_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  id TEXT NOT NULL,
  mark TEXT NOT NULL,
  PRIMARY KEY (project_id, kind, id, mark)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS asset_names (
  asset_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  gone INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);
`

export function openDatabase(file: string, now = Date.now()): Database {
  if (file !== ':memory:') mkdirSync(path.dirname(file), { recursive: true })
  const db = new DatabaseSync(file, { timeout: 5000 })
  if (file !== ':memory:') db.exec('PRAGMA journal_mode = WAL')
  db.exec(SCHEMA)
  db.prepare('INSERT INTO style_inherit_since (at) SELECT ? WHERE NOT EXISTS (SELECT 1 FROM style_inherit_since)').run(
    now,
  )
  markAllSeen(db)
  markUsedIds(db)
  markMainStylePending(db)
  return db
}

function userVersion(db: Database) {
  return (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version
}

const SEE =
  'INSERT INTO panel_seen (project_id, item_id, version) VALUES (?, ?, ?) ON CONFLICT (project_id, item_id) DO UPDATE SET version = max(version, excluded.version)'

export function markAllSeen(db: Database) {
  if (userVersion(db) >= SEEN_VERSION) return
  transaction(db, () => {
    const see = db.prepare(SEE)
    const rows = db.prepare('SELECT project_id, doc FROM panel_boards').all() as { project_id: string; doc: string }[]
    for (const row of rows) {
      const parsed = Storyboard.safeParse(JSON.parse(row.doc))
      if (!parsed.success) continue
      for (const panel of parsed.data.panels) see.run(row.project_id, panel.id, panel.version)
    }
  })
}

const USE = 'INSERT OR IGNORE INTO used_ids (project_id, kind, id, mark) VALUES (?, ?, ?, ?)'

function parsedJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

function usedInDiff(entry: unknown): UsedId[] {
  const diff = (entry as { diff?: Diff } | null)?.diff ?? {}
  return Object.entries(diff).flatMap(([key, change]) => {
    const parsed = parseKey(key)
    if (parsed.kind !== 'panel') return []
    return [
      { kind: 'panel' as const, id: parsed.id, mark: '' },
      ...usedInContent(change?.before),
      ...usedInContent(change?.after),
    ]
  })
}

export function markUsedIds(db: Database) {
  if (userVersion(db) >= USED_IDS_VERSION) return
  transaction(db, () => {
    const use = db.prepare(USE)
    const collect = (sql: string, usedIn: (row: Record<string, string>) => UsedId[]) => {
      for (const row of db.prepare(sql).iterate() as Iterable<Record<string, string>>)
        for (const { kind, id, mark } of usedIn(row)) use.run(row.project_id as string, kind, id, mark)
    }
    const text = (row: Record<string, string>, field: string) => parsedJson(row[field] ?? '')
    collect('SELECT project_id, doc FROM panel_boards', (row) =>
      usedInPanels((text(row, 'doc') as { panels?: unknown } | null)?.panels),
    )
    collect('SELECT project_id, panel_id, content FROM panel_versions', (row) => [
      { kind: 'panel', id: row.panel_id as string, mark: '' },
      ...usedInContent(text(row, 'content')),
    ])
    collect('SELECT project_id, entry FROM panel_turns', (row) => usedInDiff(text(row, 'entry')))
    collect('SELECT project_id, item_id FROM panel_seen', (row) => [
      { kind: 'panel', id: row.item_id as string, mark: '' },
    ])
    collect('SELECT project_id, base FROM climb_bases', (row) =>
      usedInPanels((text(row, 'base') as { panels?: unknown } | null)?.panels),
    )
    collect('SELECT project_id, mapping FROM climb_decisions', (row) =>
      Object.values((text(row, 'mapping') ?? {}) as Record<string, string>).map((id) => ({
        kind: 'panel',
        id,
        mark: '',
      })),
    )
  })
}

export function markMainStylePending(db: Database) {
  transaction(db, () => {
    const was = userVersion(db)
    if (was < MAIN_STYLE_VERSION)
      db.exec(`INSERT OR IGNORE INTO main_style_pending (project_id)
        SELECT project_id FROM panel_boards WHERE json_array_length(doc, '$.style.styleIds') > 0`)
    if (was < SCHEMA_VERSION) db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`)
  })
}

function transaction<T>(db: Database, run: () => T): T {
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

function hasTable(db: Database, name: string) {
  return db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name) !== undefined
}

export class RevisionConflict extends Error {}

export interface StoredBoard {
  revision: number
  board: Storyboard
  beforeShotList: boolean
}

export interface PanelVersion {
  version: number
  content: PanelContent
  by: StoryboardAuthor
  at: number
}

export interface StoredTurn {
  threadId: string
  diff: Diff
  interleaved: string[]
  undoneAt: number | null
}

interface VersionRow {
  version: number
  content: string
  author: StoryboardAuthor
  at: number
}

function panelVersionOf(row: VersionRow): PanelVersion {
  return { version: row.version, content: PanelContent.parse(JSON.parse(row.content)), by: row.author, at: row.at }
}

const VERSION_TABLES = {
  panel: { table: 'panel_versions', column: 'panel_id' },
} as const

type VersionKind = keyof typeof VERSION_TABLES

const PROJECT_TABLES = [
  'panel_boards',
  'main_style_pending',
  'panel_versions',
  'shot_versions',
  'panel_turns',
  'boards',
  'segment_versions',
  'board_turns',
  'climb_bases',
  'climb_drafts',
  'climb_decisions',
  'panel_seen',
  'used_ids',
] as const

export class Store {
  readonly #db: Database
  readonly #projectId: string

  constructor(db: Database, projectId: string) {
    this.#db = db
    this.#projectId = projectId
  }

  revision(): number | null {
    const row = this.#db.prepare('SELECT revision FROM panel_boards WHERE project_id = ?').get(this.#projectId) as
      | { revision: number }
      | undefined
    return row?.revision ?? null
  }

  load(): StoredBoard | null {
    const row = this.#db.prepare('SELECT revision, doc FROM panel_boards WHERE project_id = ?').get(this.#projectId) as
      | { revision: number; doc: string }
      | undefined
    if (!row) return null
    const doc: unknown = JSON.parse(row.doc)
    return { revision: row.revision, board: Storyboard.parse(doc), beforeShotList: boardBeforeShotList(doc) }
  }

  save(expected: number | null, board: Storyboard, revision: number, at: number) {
    transaction(this.#db, () => {
      const current = this.revision()
      if (current !== expected) throw new RevisionConflict(copyOf(dbCopy).changedElsewhere(current, expected))
      this.#db
        .prepare(
          `INSERT INTO panel_boards (project_id, revision, doc, updated_at) VALUES (?, ?, ?, ?)
           ON CONFLICT (project_id) DO UPDATE SET revision = excluded.revision, doc = excluded.doc, updated_at = excluded.updated_at`,
        )
        .run(this.#projectId, revision, JSON.stringify(board), at)
      const changed = board.panels.filter((panel) => panel.version === revision)
      for (const panel of changed) this.#keep('panel', panel.id, panel, panelContent(panel))
      const use = this.#db.prepare(USE)
      for (const { kind, id, mark } of usedInPanels(changed)) use.run(this.#projectId, kind, id, mark)
    })
  }

  usedIds(): UsedIds {
    const rows = this.#db
      .prepare('SELECT kind, id, mark FROM used_ids WHERE project_id = ?')
      .all(this.#projectId) as unknown as UsedId[]
    return addUsedIds(emptyUsedIds(), rows)
  }

  inheritSince(): number {
    const row = this.#db.prepare('SELECT at FROM style_inherit_since').get() as { at: number } | undefined
    return row?.at ?? Number.POSITIVE_INFINITY
  }

  styledBoards(): { projectId: string; style: BoardStyle }[] {
    const rows = this.#db
      .prepare(
        `SELECT project_id, json_extract(doc, '$.style') AS style FROM panel_boards
         WHERE project_id != ? AND project_id NOT IN (SELECT project_id FROM main_style_pending)
           AND (json_extract(doc, '$.style.main') IS NOT NULL OR json_extract(doc, '$.style.noMain') = 1)`,
      )
      .all(this.#projectId) as { project_id: string; style: string }[]
    return rows.flatMap((row) => {
      const style = BoardStyle.safeParse(JSON.parse(row.style))
      return style.success ? [{ projectId: row.project_id, style: style.data }] : []
    })
  }

  mainStylePending(): boolean {
    return this.#db.prepare('SELECT 1 FROM main_style_pending WHERE project_id = ?').get(this.#projectId) !== undefined
  }

  saveMainStyle(expected: number, board: Storyboard | null, at: number) {
    transaction(this.#db, () => {
      const current = this.revision()
      if (current !== expected) throw new RevisionConflict(copyOf(dbCopy).changedElsewhere(current, expected))
      if (board)
        this.#db
          .prepare('UPDATE panel_boards SET revision = ?, doc = ?, updated_at = ? WHERE project_id = ?')
          .run(expected + 1, JSON.stringify(board), at, this.#projectId)
      this.#db.prepare('DELETE FROM main_style_pending WHERE project_id = ?').run(this.#projectId)
    })
  }

  #keep(kind: VersionKind, id: string, item: StoryboardPanel, content: unknown) {
    const { table, column } = VERSION_TABLES[kind]
    this.#db
      .prepare(
        `INSERT OR REPLACE INTO ${table} (project_id, ${column}, version, content, author, at) VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(this.#projectId, id, item.version, JSON.stringify(content), item.by, item.at)
    this.#db
      .prepare(
        `DELETE FROM ${table} WHERE project_id = ? AND ${column} = ? AND version NOT IN
           (SELECT version FROM ${table} WHERE project_id = ? AND ${column} = ? ORDER BY version DESC LIMIT ?)`,
      )
      .run(this.#projectId, id, this.#projectId, id, PANEL_VERSIONS_KEPT)
  }

  #rows(kind: VersionKind, id: string, version: number | null) {
    const { table, column } = VERSION_TABLES[kind]
    const which = version === null ? '' : ' AND version = ?'
    return this.#db
      .prepare(
        `SELECT version, content, author, at FROM ${table} WHERE project_id = ? AND ${column} = ?${which} ORDER BY version`,
      )
      .all(this.#projectId, id, ...(version === null ? [] : [version])) as unknown as VersionRow[]
  }

  panelVersions(panelId: string): PanelVersion[] {
    return this.#rows('panel', panelId, null).map(panelVersionOf)
  }

  latestPanelVersion(panelId: string): PanelVersion | null {
    const row = this.#db
      .prepare(
        'SELECT version, content, author, at FROM panel_versions WHERE project_id = ? AND panel_id = ? ORDER BY version DESC LIMIT 1',
      )
      .get(this.#projectId, panelId) as unknown as VersionRow | undefined
    return row ? panelVersionOf(row) : null
  }

  panelVersion(panelId: string, version: number): PanelVersion | null {
    const [row] = this.#rows('panel', panelId, version)
    return row ? panelVersionOf(row) : null
  }

  versionCounts(): Map<string, number> {
    const counts = new Map<string, number>()
    for (const { table, column } of Object.values(VERSION_TABLES)) {
      const rows = this.#db
        .prepare(`SELECT ${column} AS id, count(*) AS n FROM ${table} WHERE project_id = ? GROUP BY ${column}`)
        .all(this.#projectId) as { id: string; n: number }[]
      for (const row of rows) counts.set(row.id, row.n)
    }
    return counts
  }

  stored() {
    const count = (table: string) =>
      !hasTable(this.#db, table)
        ? 0
        : (
            this.#db.prepare(`SELECT count(*) AS n FROM ${table} WHERE project_id = ?`).get(this.#projectId) as {
              n: number
            }
          ).n
    return {
      boards: count('panel_boards'),
      versions: count('panel_versions') + count('shot_versions'),
      turns: count('panel_turns'),
    }
  }

  deleteProject() {
    transaction(this.#db, () => {
      for (const table of PROJECT_TABLES) {
        if (hasTable(this.#db, table))
          this.#db.prepare(`DELETE FROM ${table} WHERE project_id = ?`).run(this.#projectId)
      }
    })
  }

  turn(turnId: string): StoredTurn | null {
    const row = this.#db
      .prepare('SELECT thread_id, entry, undone_at FROM panel_turns WHERE project_id = ? AND turn_id = ?')
      .get(this.#projectId, turnId) as { thread_id: string; entry: string; undone_at: number | null } | undefined
    if (!row) return null
    const { diff, interleaved } = JSON.parse(row.entry) as { diff: Diff; interleaved: string[] }
    return { threadId: row.thread_id, diff, interleaved, undoneAt: row.undone_at }
  }

  saveTurn(turnId: string, turn: StoredTurn, now: number) {
    this.#db
      .prepare(
        `INSERT INTO panel_turns (project_id, turn_id, thread_id, entry, updated_at, undone_at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (project_id, turn_id) DO UPDATE SET entry = excluded.entry, updated_at = excluded.updated_at, undone_at = excluded.undone_at`,
      )
      .run(
        this.#projectId,
        turnId,
        turn.threadId,
        JSON.stringify({ diff: turn.diff, interleaved: turn.interleaved }),
        now,
        turn.undoneAt,
      )
    this.#db
      .prepare(
        `DELETE FROM panel_turns WHERE project_id = ? AND turn_id NOT IN
           (SELECT turn_id FROM panel_turns WHERE project_id = ? ORDER BY updated_at DESC LIMIT ?)`,
      )
      .run(this.#projectId, this.#projectId, TURNS_KEPT)
  }

  seen(): Map<string, number> {
    const rows = this.#db
      .prepare('SELECT item_id, version FROM panel_seen WHERE project_id = ?')
      .all(this.#projectId) as { item_id: string; version: number }[]
    return new Map(rows.map((row) => [row.item_id, row.version]))
  }

  see(items: readonly { id: string; version: number }[]) {
    if (items.length === 0) return
    transaction(this.#db, () => {
      const see = this.#db.prepare(SEE)
      for (const item of items) see.run(this.#projectId, item.id, item.version)
    })
  }

  assetNames(ids: readonly string[]): Map<string, string> {
    const rows = this.#db
      .prepare('SELECT asset_id, name FROM asset_names WHERE asset_id IN (SELECT value FROM json_each(?))')
      .all(JSON.stringify(ids)) as { asset_id: string; name: string }[]
    return new Map(rows.map((row) => [row.asset_id, row.name]))
  }

  saveAssetNames(names: ReadonlyMap<string, string>, now: number) {
    const upsert = this.#db.prepare(
      `INSERT INTO asset_names (asset_id, name, gone, updated_at) VALUES (?, ?, 0, ?)
       ON CONFLICT (asset_id) DO UPDATE SET name = excluded.name, gone = 0, updated_at = excluded.updated_at
       WHERE asset_names.name <> excluded.name OR asset_names.gone <> 0`,
    )
    for (const [id, name] of names) upsert.run(id, name, now)
  }
}
