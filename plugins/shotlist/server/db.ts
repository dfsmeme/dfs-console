import type { DatabaseSync } from 'node:sqlite'
import { MotionContent, ShotContent, ShotList, StoryboardBrief } from '@dfs/contracts'
import { openPluginDatabase, transaction } from '@dfs/plugin-server/database'
import { type ItemVersion, ProjectStore } from '@dfs/plugin-server/project-store'
import { motionContent, shotContent } from './records.ts'

export type Database = DatabaseSync

export const DB_FILE = 'shotlist.db'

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
  return openPluginDatabase(file, 'shotlist', (db) => {
    db.exec(SCHEMA)
  })
}

export interface StoredList {
  revision: number
  list: ShotList
}

export type ShotVersion = ItemVersion<ShotContent>
export type MotionVersion = ItemVersion<MotionContent>

const SHOTS = { table: 'shot_versions', column: 'shot_id' }
const MOTIONS = { table: 'motion_versions', column: 'motion_id' }

const PROJECT_TABLES = [
  'shot_lists',
  'shot_versions',
  'motion_versions',
  'shot_turns',
  'shot_seen',
  'storyboard_briefs',
] as const

export class Store extends ProjectStore {
  constructor(db: Database, projectId: string) {
    super(db, projectId, { docs: 'shot_lists', turns: 'shot_turns', seen: 'shot_seen' })
  }

  load(): StoredList | null {
    const stored = this.loadDoc()
    return stored && { revision: stored.revision, list: ShotList.parse(stored.doc) }
  }

  save(expected: number | null, list: ShotList, revision: number, at: number) {
    transaction(this.db, () => {
      this.writeDoc(expected, list, revision, at)
      for (const shot of list.shots) if (shot.version === revision) this.keepVersion(SHOTS, shot, shotContent(shot))
      for (const motion of list.motions)
        if (motion.version === revision) this.keepVersion(MOTIONS, motion, motionContent(motion))
    })
  }

  lastShotVersion(id: string): ShotVersion | null {
    return this.version(SHOTS, ShotContent, id, 'latest')
  }

  lastMotionVersion(id: string): MotionVersion | null {
    return this.version(MOTIONS, MotionContent, id, 'latest')
  }

  shotVersions(id: string): ShotVersion[] {
    return this.versions(SHOTS, ShotContent, id)
  }

  shotVersion(id: string, version: number): ShotVersion | null {
    return this.version(SHOTS, ShotContent, id, version)
  }

  motionVersions(id: string): MotionVersion[] {
    return this.versions(MOTIONS, MotionContent, id)
  }

  motionVersion(id: string, version: number): MotionVersion | null {
    return this.version(MOTIONS, MotionContent, id, version)
  }

  usedIds(): Set<string> {
    const rows = this.db
      .prepare(
        `SELECT shot_id AS id FROM shot_versions WHERE project_id = ?
         UNION SELECT motion_id FROM motion_versions WHERE project_id = ?
         UNION SELECT item_id FROM shot_seen WHERE project_id = ?`,
      )
      .all(this.projectId, this.projectId, this.projectId) as { id: string }[]
    return new Set(rows.map((row) => row.id))
  }

  versionCounts(): Map<string, number> {
    return this.countVersions([SHOTS, MOTIONS])
  }

  deleteProject() {
    transaction(this.db, () => {
      for (const table of PROJECT_TABLES)
        this.db.prepare(`DELETE FROM ${table} WHERE project_id = ?`).run(this.projectId)
    })
  }

  storyboard(): StoryboardBrief | null {
    const row = this.db.prepare('SELECT brief FROM storyboard_briefs WHERE project_id = ?').get(this.projectId) as
      | { brief: string }
      | undefined
    if (!row) return null
    const parsed = StoryboardBrief.safeParse(JSON.parse(row.brief))
    return parsed.success ? parsed.data : null
  }

  saveStoryboard(brief: StoryboardBrief, now: number) {
    this.db
      .prepare(
        `INSERT INTO storyboard_briefs (project_id, brief, updated_at) VALUES (?, ?, ?)
         ON CONFLICT (project_id) DO UPDATE SET brief = excluded.brief, updated_at = excluded.updated_at`,
      )
      .run(this.projectId, JSON.stringify(brief), now)
  }
}
