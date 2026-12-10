import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import {
  BoardStyle,
  copyOf,
  PanelContent,
  ShotContent,
  Storyboard,
  type StoryboardAuthor,
  type StoryboardPanel,
  type StoryboardShot,
} from '@dfs/contracts'
import { dbCopy } from './copy/db.ts'
import {
  flatContent,
  isFlatBoard,
  type OldBoard,
  type OldVersionContent,
  SceneMigration,
  splitFlatBoard,
  splitShot,
} from './migrate.ts'
import { type Diff, panelContent, shotContent } from './records.ts'

export type Database = DatabaseSync

export const DB_FILE = 'storyboard.db'
export const PANEL_VERSIONS_KEPT = 100
export const TURNS_KEPT = 200
const SCHEMA_VERSION = 5
const MAIN_STYLE_VERSION = 5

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
CREATE TABLE IF NOT EXISTS shot_versions (
  project_id TEXT NOT NULL,
  shot_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  content TEXT NOT NULL,
  author TEXT NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (project_id, shot_id, version)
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
  migrateShots(db)
  migrateScenes(db)
  markMainStylePending(db)
  return db
}

export function markMainStylePending(db: Database) {
  transaction(db, () => {
    const { user_version: was } = db.prepare('PRAGMA user_version').get() as { user_version: number }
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

interface OldBoardRow {
  project_id: string
  revision: number
  doc: string
  updated_at: number
}

interface OldVersionRow {
  segment_id: string
  version: number
  content: string
  author: StoryboardAuthor
  at: number
}

function hasTable(db: Database, name: string) {
  return db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name) !== undefined
}

export function migrateScenes(db: Database) {
  if (!hasTable(db, 'boards') || !hasTable(db, 'segment_versions')) return
  transaction(db, () => {
    const rows = db
      .prepare(
        'SELECT project_id, revision, doc, updated_at FROM boards WHERE project_id NOT IN (SELECT project_id FROM panel_boards)',
      )
      .all() as unknown as OldBoardRow[]
    for (const row of rows) {
      const migration = new SceneMigration(JSON.parse(row.doc) as OldBoard)
      const { board, shotOf } = splitFlatBoard(migration.board())
      db.prepare('INSERT INTO panel_boards (project_id, revision, doc, updated_at) VALUES (?, ?, ?, ?)').run(
        row.project_id,
        row.revision + 1,
        JSON.stringify(board),
        row.updated_at,
      )
      const versions = db
        .prepare('SELECT segment_id, version, content, author, at FROM segment_versions WHERE project_id = ?')
        .all(row.project_id) as unknown as OldVersionRow[]
      const keep = keepers(db, row.project_id)
      for (const version of versions) {
        const content = migration.content(version.segment_id, JSON.parse(version.content) as OldVersionContent)
        const shot = shotOf.get(version.segment_id)
        if (!content || !shot) continue
        const trace = { version: version.version, by: version.author, at: version.at }
        keep.panel(version.segment_id, trace, panelContent(content))
        keep.shot(shot, trace, splitShot(content))
      }
      for (const panel of board.panels) {
        keep.panel(panel.id, panel, panelContent(panel))
        for (const shot of panel.shots) keep.shot(shot.id, shot, shotContent(shot))
      }
    }
  })
}

interface Trace {
  version: number
  by: StoryboardAuthor
  at: number
}

function keepers(db: Database, projectId: string) {
  const panel = db.prepare(
    'INSERT OR REPLACE INTO panel_versions (project_id, panel_id, version, content, author, at) VALUES (?, ?, ?, ?, ?, ?)',
  )
  const shot = db.prepare(
    'INSERT OR REPLACE INTO shot_versions (project_id, shot_id, version, content, author, at) VALUES (?, ?, ?, ?, ?, ?)',
  )
  return {
    panel: (id: string, trace: Trace, content: PanelContent) =>
      panel.run(projectId, id, trace.version, JSON.stringify(content), trace.by, trace.at),
    shot: (id: string, trace: Trace, content: ShotContent) =>
      shot.run(projectId, id, trace.version, JSON.stringify(content), trace.by, trace.at),
  }
}

interface FlatVersionRow {
  panel_id: string
  version: number
  content: string
  author: StoryboardAuthor
  at: number
}

export function migrateShots(db: Database) {
  transaction(db, () => {
    const rows = db
      .prepare('SELECT project_id, revision, doc, updated_at FROM panel_boards')
      .all() as unknown as OldBoardRow[]
    for (const row of rows) {
      const doc = JSON.parse(row.doc) as { panels?: unknown[]; builds?: unknown[] }
      if (!isFlatBoard(doc)) continue
      const { board, shotOf } = splitFlatBoard(doc)
      db.prepare('UPDATE panel_boards SET revision = ?, doc = ? WHERE project_id = ?').run(
        row.revision + 1,
        JSON.stringify(board),
        row.project_id,
      )
      const versions = db
        .prepare(
          `SELECT panel_id, version, content, author, at FROM panel_versions WHERE project_id = ? AND content LIKE '%"html":%'`,
        )
        .all(row.project_id) as unknown as FlatVersionRow[]
      const keep = keepers(db, row.project_id)
      for (const version of versions) {
        const content = flatContent(JSON.parse(version.content))
        const trace = { version: version.version, by: version.author, at: version.at }
        keep.panel(version.panel_id, trace, panelContent(content))
        const shot = shotOf.get(version.panel_id)
        if (shot) keep.shot(shot, trace, splitShot(content))
      }
      db.prepare('DELETE FROM panel_turns WHERE project_id = ?').run(row.project_id)
    }
  })
}

export class RevisionConflict extends Error {}

export interface StoredBoard {
  revision: number
  board: Storyboard
}

export interface PanelVersion {
  version: number
  content: PanelContent
  by: StoryboardAuthor
  at: number
}

export interface ShotVersion {
  version: number
  content: ShotContent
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

function shotVersionOf(row: VersionRow): ShotVersion {
  return { version: row.version, content: ShotContent.parse(JSON.parse(row.content)), by: row.author, at: row.at }
}

const VERSION_TABLES = {
  panel: { table: 'panel_versions', column: 'panel_id' },
  shot: { table: 'shot_versions', column: 'shot_id' },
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
    return { revision: row.revision, board: Storyboard.parse(JSON.parse(row.doc)) }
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
      for (const panel of board.panels) {
        if (panel.version === revision) this.#keep('panel', panel.id, panel, panelContent(panel))
        for (const shot of panel.shots)
          if (shot.version === revision) this.#keep('shot', shot.id, shot, shotContent(shot))
      }
    })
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

  #keep(kind: VersionKind, id: string, item: StoryboardPanel | StoryboardShot, content: unknown) {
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

  panelVersion(panelId: string, version: number): PanelVersion | null {
    const [row] = this.#rows('panel', panelId, version)
    return row ? panelVersionOf(row) : null
  }

  shotVersions(shotId: string): ShotVersion[] {
    return this.#rows('shot', shotId, null).map(shotVersionOf)
  }

  shotVersion(shotId: string, version: number): ShotVersion | null {
    const [row] = this.#rows('shot', shotId, version)
    return row ? shotVersionOf(row) : null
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
      (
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
