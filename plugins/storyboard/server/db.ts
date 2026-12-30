import type { DatabaseSync } from 'node:sqlite'
import { BoardStyle, boardBeforeShotList, PanelContent, Storyboard } from '@dfs/contracts'
import { openPluginDatabase, transaction } from '@dfs/plugin-server/database'
import { type ItemVersion, ProjectStore, seenUpsert } from '@dfs/plugin-server/project-store'
import type { Diff } from '@dfs/plugin-server/records'
import { panelContent, parseKey } from './records.ts'
import { addUsedIds, emptyUsedIds, type UsedId, type UsedIds, usedInContent, usedInPanels } from './used-ids.ts'

export type Database = DatabaseSync

export const DB_FILE = 'storyboard.db'
const MAIN_STYLE_VERSION = 5
const SEEN_VERSION = 6
const USED_IDS_VERSION = 7

const TABLES = { docs: 'panel_boards', turns: 'panel_turns', seen: 'panel_seen' }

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
CREATE TABLE IF NOT EXISTS visual_jobs (
  project_id TEXT NOT NULL,
  id TEXT NOT NULL,
  state TEXT NOT NULL,
  doc TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (project_id, id)
);
CREATE TABLE IF NOT EXISTS asset_names (
  asset_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  gone INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);
`

export function openDatabase(file: string, now = Date.now()): Database {
  return openPluginDatabase(file, 'storyboard', (db) => {
    db.exec(SCHEMA)
    db.prepare(
      'INSERT INTO style_inherit_since (at) SELECT ? WHERE NOT EXISTS (SELECT 1 FROM style_inherit_since)',
    ).run(now)
    markMainStylePending(db)
    markAllSeen(db)
    markUsedIds(db)
  })
}

function userVersion(db: Database) {
  return (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version
}

function markAllSeen(db: Database) {
  if (userVersion(db) >= SEEN_VERSION) return
  const see = db.prepare(seenUpsert(TABLES.seen))
  const rows = db.prepare('SELECT project_id, doc FROM panel_boards').all() as { project_id: string; doc: string }[]
  for (const row of rows) {
    const parsed = Storyboard.safeParse(JSON.parse(row.doc))
    if (!parsed.success) continue
    for (const panel of parsed.data.panels) see.run(row.project_id, panel.id, panel.version)
  }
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

function markUsedIds(db: Database) {
  if (userVersion(db) >= USED_IDS_VERSION) return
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
}

function markMainStylePending(db: Database) {
  const was = userVersion(db)
  if (was < MAIN_STYLE_VERSION)
    db.exec(`INSERT OR IGNORE INTO main_style_pending (project_id)
        SELECT project_id FROM panel_boards WHERE json_array_length(doc, '$.style.styleIds') > 0`)
}

function hasTable(db: Database, name: string) {
  return db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name) !== undefined
}

export interface StoredBoard {
  revision: number
  board: Storyboard
  beforeShotList: boolean
}

export type PanelVersion = ItemVersion<PanelContent>

const PANELS = { table: 'panel_versions', column: 'panel_id' }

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
  'visual_jobs',
] as const

export class Store extends ProjectStore {
  constructor(db: Database, projectId: string) {
    super(db, projectId, TABLES)
  }

  load(): StoredBoard | null {
    const stored = this.loadDoc()
    if (!stored) return null
    const { revision, doc } = stored
    return { revision, board: Storyboard.parse(doc), beforeShotList: boardBeforeShotList(doc) }
  }

  save(expected: number | null, board: Storyboard, revision: number, at: number) {
    transaction(this.db, () => {
      this.writeDoc(expected, board, revision, at)
      const changed = board.panels.filter((panel) => panel.version === revision)
      for (const panel of changed) this.keepVersion(PANELS, panel, panelContent(panel))
      const use = this.db.prepare(USE)
      for (const { kind, id, mark } of usedInPanels(changed)) use.run(this.projectId, kind, id, mark)
    })
  }

  usedIds(): UsedIds {
    const rows = this.db
      .prepare('SELECT kind, id, mark FROM used_ids WHERE project_id = ?')
      .all(this.projectId) as unknown as UsedId[]
    return addUsedIds(emptyUsedIds(), rows)
  }

  inheritSince(): number {
    const row = this.db.prepare('SELECT at FROM style_inherit_since').get() as { at: number } | undefined
    return row?.at ?? Number.POSITIVE_INFINITY
  }

  styledBoards(): { projectId: string; style: BoardStyle }[] {
    const rows = this.db
      .prepare(
        `SELECT project_id, json_extract(doc, '$.style') AS style FROM panel_boards
         WHERE project_id != ? AND project_id NOT IN (SELECT project_id FROM main_style_pending)
           AND (json_extract(doc, '$.style.main') IS NOT NULL OR json_extract(doc, '$.style.noMain') = 1)`,
      )
      .all(this.projectId) as { project_id: string; style: string }[]
    return rows.flatMap((row) => {
      const style = BoardStyle.safeParse(JSON.parse(row.style))
      return style.success ? [{ projectId: row.project_id, style: style.data }] : []
    })
  }

  mainStylePending(): boolean {
    return this.db.prepare('SELECT 1 FROM main_style_pending WHERE project_id = ?').get(this.projectId) !== undefined
  }

  saveMainStyle(expected: number, board: Storyboard | null, at: number) {
    transaction(this.db, () => {
      this.checkRevision(expected)
      if (board)
        this.db
          .prepare('UPDATE panel_boards SET revision = ?, doc = ?, updated_at = ? WHERE project_id = ?')
          .run(expected + 1, JSON.stringify(board), at, this.projectId)
      this.db.prepare('DELETE FROM main_style_pending WHERE project_id = ?').run(this.projectId)
    })
  }

  panelVersions(panelId: string): PanelVersion[] {
    return this.versions(PANELS, PanelContent, panelId)
  }

  latestPanelVersion(panelId: string): PanelVersion | null {
    return this.version(PANELS, PanelContent, panelId, 'latest')
  }

  panelVersion(panelId: string, version: number): PanelVersion | null {
    return this.version(PANELS, PanelContent, panelId, version)
  }

  versionCounts(): Map<string, number> {
    return this.countVersions([PANELS])
  }

  stored() {
    const count = (table: string) =>
      !hasTable(this.db, table)
        ? 0
        : (
            this.db.prepare(`SELECT count(*) AS n FROM ${table} WHERE project_id = ?`).get(this.projectId) as {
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
    transaction(this.db, () => {
      for (const table of PROJECT_TABLES) {
        if (hasTable(this.db, table)) this.db.prepare(`DELETE FROM ${table} WHERE project_id = ?`).run(this.projectId)
      }
    })
  }
}
