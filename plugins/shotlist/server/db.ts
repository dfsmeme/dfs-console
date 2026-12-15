import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import {
  copyOf,
  type Motion,
  MotionContent,
  type Shot,
  ShotContent,
  ShotList,
  type StoryboardAuthor,
  StoryboardBrief,
} from '@dfs/contracts'
import { dbCopy } from './copy/db.ts'
import { type Diff, motionContent, shotContent } from './records.ts'

export type Database = DatabaseSync

export const DB_FILE = 'shotlist.db'
export const VERSIONS_KEPT = 100
export const TURNS_KEPT = 200
const SCHEMA_VERSION = 1

const SCHEMA = `
CREATE TABLE IF NOT EXISTS shot_lists (
  project_id TEXT PRIMARY KEY,
  revision INTEGER NOT NULL,
  doc TEXT NOT NULL,
  updated_at INTEGER NOT NULL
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
CREATE TABLE IF NOT EXISTS motion_versions (
  project_id TEXT NOT NULL,
  motion_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  content TEXT NOT NULL,
  author TEXT NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (project_id, motion_id, version)
);
CREATE TABLE IF NOT EXISTS shot_turns (
  project_id TEXT NOT NULL,
  turn_id TEXT NOT NULL,
  thread_id TEXT NOT NULL,
  entry TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  undone_at INTEGER,
  PRIMARY KEY (project_id, turn_id)
);
CREATE TABLE IF NOT EXISTS shot_seen (
  project_id TEXT NOT NULL,
  item_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  PRIMARY KEY (project_id, item_id)
);
CREATE TABLE IF NOT EXISTS storyboard_briefs (
  project_id TEXT PRIMARY KEY,
  brief TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS asset_names (
  asset_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  gone INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);
`

export function openDatabase(file: string): Database {
  if (file !== ':memory:') mkdirSync(path.dirname(file), { recursive: true })
  const db = new DatabaseSync(file, { timeout: 5000 })
  if (file !== ':memory:') db.exec('PRAGMA journal_mode = WAL')
  db.exec(SCHEMA)
  const { user_version } = db.prepare('PRAGMA user_version').get() as { user_version: number }
  if (user_version < SCHEMA_VERSION) db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`)
  return db
}

export function transaction<T>(db: Database, run: () => T): T {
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

export class RevisionConflict extends Error {}

export interface StoredList {
  revision: number
  list: ShotList
}

export interface ItemVersion<T> {
  version: number
  content: T
  by: StoryboardAuthor
  at: number
}

export type ShotVersion = ItemVersion<ShotContent>
export type MotionVersion = ItemVersion<MotionContent>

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

const VERSION_TABLES = {
  shot: { table: 'shot_versions', column: 'shot_id' },
  motion: { table: 'motion_versions', column: 'motion_id' },
} as const

export type VersionKind = keyof typeof VERSION_TABLES

const PROJECT_TABLES = [
  'shot_lists',
  'shot_versions',
  'motion_versions',
  'shot_turns',
  'shot_seen',
  'storyboard_briefs',
] as const

const SEE =
  'INSERT INTO shot_seen (project_id, item_id, version) VALUES (?, ?, ?) ON CONFLICT (project_id, item_id) DO UPDATE SET version = max(version, excluded.version)'

export class Store {
  readonly #db: Database
  readonly #projectId: string

  constructor(db: Database, projectId: string) {
    this.#db = db
    this.#projectId = projectId
  }

  revision(): number | null {
    const row = this.#db.prepare('SELECT revision FROM shot_lists WHERE project_id = ?').get(this.#projectId) as
      | { revision: number }
      | undefined
    return row?.revision ?? null
  }

  load(): StoredList | null {
    const row = this.#db.prepare('SELECT revision, doc FROM shot_lists WHERE project_id = ?').get(this.#projectId) as
      | { revision: number; doc: string }
      | undefined
    if (!row) return null
    return { revision: row.revision, list: ShotList.parse(JSON.parse(row.doc)) }
  }

  save(expected: number | null, list: ShotList, revision: number, at: number) {
    transaction(this.#db, () => {
      const current = this.revision()
      if (current !== expected) throw new RevisionConflict(copyOf(dbCopy).changedElsewhere(current, expected))
      this.#db
        .prepare(
          `INSERT INTO shot_lists (project_id, revision, doc, updated_at) VALUES (?, ?, ?, ?)
           ON CONFLICT (project_id) DO UPDATE SET revision = excluded.revision, doc = excluded.doc, updated_at = excluded.updated_at`,
        )
        .run(this.#projectId, revision, JSON.stringify(list), at)
      for (const shot of list.shots) if (shot.version === revision) this.keep('shot', shot, shotContent(shot))
      for (const motion of list.motions)
        if (motion.version === revision) this.keep('motion', motion, motionContent(motion))
    })
  }

  keep(kind: VersionKind, item: Shot | Motion, content: unknown) {
    const { table, column } = VERSION_TABLES[kind]
    this.#db
      .prepare(
        `INSERT OR REPLACE INTO ${table} (project_id, ${column}, version, content, author, at) VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(this.#projectId, item.id, item.version, JSON.stringify(content), item.by, item.at)
    this.#db
      .prepare(
        `DELETE FROM ${table} WHERE project_id = ? AND ${column} = ? AND version NOT IN
           (SELECT version FROM ${table} WHERE project_id = ? AND ${column} = ? ORDER BY version DESC LIMIT ?)`,
      )
      .run(this.#projectId, item.id, this.#projectId, item.id, VERSIONS_KEPT)
  }

  #last(kind: VersionKind, id: string) {
    const { table, column } = VERSION_TABLES[kind]
    return this.#db
      .prepare(
        `SELECT version, content, author, at FROM ${table} WHERE project_id = ? AND ${column} = ? ORDER BY version DESC LIMIT 1`,
      )
      .get(this.#projectId, id) as unknown as VersionRow | undefined
  }

  lastShotVersion(id: string): ShotVersion | null {
    const row = this.#last('shot', id)
    return row ? versionOf(row, ShotContent) : null
  }

  lastMotionVersion(id: string): MotionVersion | null {
    const row = this.#last('motion', id)
    return row ? versionOf(row, MotionContent) : null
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

  shotVersions(id: string): ShotVersion[] {
    return this.#rows('shot', id, null).map((row) => versionOf(row, ShotContent))
  }

  shotVersion(id: string, version: number): ShotVersion | null {
    const [row] = this.#rows('shot', id, version)
    return row ? versionOf(row, ShotContent) : null
  }

  motionVersions(id: string): MotionVersion[] {
    return this.#rows('motion', id, null).map((row) => versionOf(row, MotionContent))
  }

  motionVersion(id: string, version: number): MotionVersion | null {
    const [row] = this.#rows('motion', id, version)
    return row ? versionOf(row, MotionContent) : null
  }

  usedIds(): Set<string> {
    const rows = this.#db
      .prepare(
        `SELECT shot_id AS id FROM shot_versions WHERE project_id = ?
         UNION SELECT motion_id FROM motion_versions WHERE project_id = ?
         UNION SELECT item_id FROM shot_seen WHERE project_id = ?`,
      )
      .all(this.#projectId, this.#projectId, this.#projectId) as { id: string }[]
    return new Set(rows.map((row) => row.id))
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

  deleteProject() {
    transaction(this.#db, () => {
      for (const table of PROJECT_TABLES)
        this.#db.prepare(`DELETE FROM ${table} WHERE project_id = ?`).run(this.#projectId)
    })
  }

  turn(turnId: string): StoredTurn | null {
    const row = this.#db
      .prepare('SELECT thread_id, entry, undone_at FROM shot_turns WHERE project_id = ? AND turn_id = ?')
      .get(this.#projectId, turnId) as { thread_id: string; entry: string; undone_at: number | null } | undefined
    if (!row) return null
    const { diff, interleaved } = JSON.parse(row.entry) as { diff: Diff; interleaved: string[] }
    return { threadId: row.thread_id, diff, interleaved, undoneAt: row.undone_at }
  }

  saveTurn(turnId: string, turn: StoredTurn, now: number) {
    this.#db
      .prepare(
        `INSERT INTO shot_turns (project_id, turn_id, thread_id, entry, updated_at, undone_at) VALUES (?, ?, ?, ?, ?, ?)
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
        `DELETE FROM shot_turns WHERE project_id = ? AND turn_id NOT IN
           (SELECT turn_id FROM shot_turns WHERE project_id = ? ORDER BY updated_at DESC LIMIT ?)`,
      )
      .run(this.#projectId, this.#projectId, TURNS_KEPT)
  }

  seen(): Map<string, number> {
    const rows = this.#db
      .prepare('SELECT item_id, version FROM shot_seen WHERE project_id = ?')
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

  storyboard(): StoryboardBrief | null {
    const row = this.#db.prepare('SELECT brief FROM storyboard_briefs WHERE project_id = ?').get(this.#projectId) as
      | { brief: string }
      | undefined
    if (!row) return null
    const parsed = StoryboardBrief.safeParse(JSON.parse(row.brief))
    return parsed.success ? parsed.data : null
  }

  saveStoryboard(brief: StoryboardBrief, now: number) {
    this.#db
      .prepare(
        `INSERT INTO storyboard_briefs (project_id, brief, updated_at) VALUES (?, ?, ?)
         ON CONFLICT (project_id) DO UPDATE SET brief = excluded.brief, updated_at = excluded.updated_at`,
      )
      .run(this.#projectId, JSON.stringify(brief), now)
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

function versionOf<T>(row: VersionRow, parser: { parse(value: unknown): T }): ItemVersion<T> {
  return { version: row.version, content: parser.parse(JSON.parse(row.content)), by: row.author, at: row.at }
}
