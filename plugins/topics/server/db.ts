import type { DatabaseSync } from 'node:sqlite'
import { openPluginDatabase } from '@dfs/plugin-server/database'

export type Database = DatabaseSync

export const DB_FILE = 'topics.db'

const SCHEMA = `
CREATE TABLE sources (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  url TEXT NOT NULL UNIQUE,
  enabled INTEGER NOT NULL,
  preset INTEGER NOT NULL,
  checked_at INTEGER,
  ok_at INTEGER,
  error TEXT,
  created_at INTEGER NOT NULL
);
CREATE TABLE leads (
  id TEXT PRIMARY KEY,
  link_key TEXT NOT NULL UNIQUE,
  title_key TEXT NOT NULL,
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  url TEXT NOT NULL,
  published_at INTEGER,
  found_at INTEGER NOT NULL,
  state TEXT NOT NULL DEFAULT 'new',
  verdict TEXT NOT NULL DEFAULT 'pending',
  reason TEXT NOT NULL DEFAULT '',
  angle TEXT NOT NULL DEFAULT '',
  merged_into TEXT,
  project_id TEXT
);
CREATE INDEX leads_title ON leads (title_key);
CREATE INDEX leads_found ON leads (found_at);
CREATE TABLE lead_seen (
  lead_id TEXT NOT NULL,
  source_id TEXT NOT NULL,
  source_name TEXT NOT NULL,
  url TEXT NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (lead_id, source_id)
);
CREATE TABLE runs (
  day TEXT PRIMARY KEY,
  started_at INTEGER NOT NULL,
  finished_at INTEGER,
  attempts INTEGER NOT NULL,
  added INTEGER NOT NULL,
  repeated INTEGER NOT NULL,
  failed_sources INTEGER NOT NULL,
  screen_error TEXT
);
CREATE TABLE topics (
  project_id TEXT PRIMARY KEY,
  revision INTEGER NOT NULL,
  title TEXT NOT NULL,
  brief TEXT NOT NULL,
  kind TEXT NOT NULL,
  lead TEXT,
  selected TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE outlines (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  number INTEGER NOT NULL,
  batch INTEGER NOT NULL,
  base TEXT,
  direction TEXT NOT NULL,
  author TEXT NOT NULL,
  doc TEXT NOT NULL,
  at INTEGER NOT NULL,
  UNIQUE (project_id, number)
);
CREATE TABLE materials (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  direction TEXT NOT NULL,
  revision INTEGER NOT NULL,
  origin TEXT NOT NULL,
  state TEXT NOT NULL,
  kind TEXT NOT NULL,
  text TEXT NOT NULL,
  given TEXT,
  source TEXT,
  scope TEXT,
  url TEXT,
  asset_id TEXT,
  note TEXT,
  test TEXT,
  author TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX materials_direction ON materials (project_id, direction, created_at);
CREATE TABLE jobs (
  project_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  thread_id TEXT NOT NULL,
  title TEXT NOT NULL,
  link TEXT NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (project_id, kind)
);
CREATE TABLE note_folders (
  dir TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  added_at INTEGER NOT NULL
);
`

export function openDatabase(file: string): Database {
  return openPluginDatabase(file, 'topics', (db) => {
    db.exec(SCHEMA)
  })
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
