import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'

export type Database = DatabaseSync

export const DB_FILE = 'style-library.db'
export const OLD_DB_FILE = 'prompts.db'
const SCHEMA_VERSION = 5

const ADDED_COLUMNS = [
  { table: 'examples', column: 'counter', type: 'INTEGER NOT NULL DEFAULT 0' },
  { table: 'version_examples', column: 'counter', type: 'INTEGER NOT NULL DEFAULT 0' },
  { table: 'versions', column: 'proposal', type: 'TEXT' },
  { table: 'proposals', column: 'example_id', type: 'TEXT' },
  { table: 'proposals', column: 'tier', type: 'TEXT' },
  { table: 'styles', column: 'originals', type: 'INTEGER' },
  { table: 'styles', column: 'curation', type: 'TEXT' },
  { table: 'versions', column: 'originals', type: 'INTEGER' },
  { table: 'versions', column: 'curation', type: 'TEXT' },
] as const

const SCHEMA = `
CREATE TABLE IF NOT EXISTS styles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  brand INTEGER NOT NULL DEFAULT 0,
  cover TEXT,
  cover_type TEXT,
  version INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE TABLE IF NOT EXISTS sections (
  style_id TEXT NOT NULL,
  section TEXT NOT NULL,
  text TEXT NOT NULL,
  PRIMARY KEY (style_id, section)
);
CREATE TABLE IF NOT EXISTS materials (
  style_id TEXT NOT NULL,
  path TEXT NOT NULL,
  blob TEXT NOT NULL,
  size INTEGER NOT NULL,
  kind TEXT NOT NULL,
  PRIMARY KEY (style_id, path)
);
CREATE TABLE IF NOT EXISTS examples (
  style_id TEXT NOT NULL,
  id TEXT NOT NULL,
  position INTEGER NOT NULL,
  kind TEXT NOT NULL,
  source TEXT NOT NULL,
  name TEXT NOT NULL,
  blob TEXT NOT NULL,
  size INTEGER NOT NULL,
  caption TEXT NOT NULL DEFAULT '',
  section TEXT,
  PRIMARY KEY (style_id, id)
);
CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS versions (
  style_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  at INTEGER NOT NULL,
  by TEXT NOT NULL,
  action TEXT NOT NULL,
  source INTEGER,
  changes TEXT NOT NULL,
  name TEXT NOT NULL,
  brand INTEGER NOT NULL,
  cover TEXT,
  cover_type TEXT,
  sections TEXT NOT NULL,
  materials INTEGER NOT NULL,
  PRIMARY KEY (style_id, version)
);
CREATE TABLE IF NOT EXISTS version_examples (
  style_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  id TEXT NOT NULL,
  position INTEGER NOT NULL,
  kind TEXT NOT NULL,
  source TEXT NOT NULL,
  name TEXT NOT NULL,
  blob TEXT NOT NULL,
  size INTEGER NOT NULL,
  caption TEXT NOT NULL,
  section TEXT,
  PRIMARY KEY (style_id, version, id)
);
CREATE TABLE IF NOT EXISTS material_sets (
  style_id TEXT NOT NULL,
  since INTEGER NOT NULL,
  path TEXT NOT NULL,
  blob TEXT NOT NULL,
  size INTEGER NOT NULL,
  kind TEXT NOT NULL,
  PRIMARY KEY (style_id, since, path)
);
CREATE TABLE IF NOT EXISTS proposals (
  id TEXT PRIMARY KEY,
  style_id TEXT NOT NULL,
  batch TEXT NOT NULL,
  position INTEGER NOT NULL,
  kind TEXT NOT NULL,
  section TEXT NOT NULL,
  find TEXT,
  text TEXT NOT NULL,
  reason TEXT NOT NULL,
  conflict TEXT,
  sources TEXT NOT NULL,
  blob TEXT,
  blob_kind TEXT,
  blob_size INTEGER,
  blob_name TEXT,
  project_id TEXT,
  project_name TEXT,
  thread_id TEXT,
  thread_title TEXT,
  turn_id TEXT,
  status TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  decided_at INTEGER,
  final_text TEXT,
  edited INTEGER NOT NULL DEFAULT 0,
  adopted_version INTEGER
);
CREATE TABLE IF NOT EXISTS original_sets (
  style_id TEXT NOT NULL,
  since INTEGER NOT NULL,
  path TEXT NOT NULL,
  blob TEXT NOT NULL,
  size INTEGER NOT NULL,
  kind TEXT NOT NULL,
  PRIMARY KEY (style_id, since, path)
);
CREATE TABLE IF NOT EXISTS drafts (
  style_id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  base INTEGER,
  name TEXT NOT NULL,
  cover TEXT,
  cover_type TEXT,
  sections TEXT NOT NULL,
  examples TEXT NOT NULL,
  base_head TEXT,
  sources TEXT NOT NULL,
  reasons TEXT NOT NULL,
  carried TEXT NOT NULL,
  review TEXT NOT NULL,
  source TEXT NOT NULL,
  thread TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS draft_files (
  style_id TEXT NOT NULL,
  side TEXT NOT NULL,
  path TEXT NOT NULL,
  blob TEXT NOT NULL,
  size INTEGER NOT NULL,
  kind TEXT NOT NULL,
  PRIMARY KEY (style_id, side, path)
);
CREATE TABLE IF NOT EXISTS item_favorites (
  item_id TEXT PRIMARY KEY,
  added_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS collections (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS collection_items (
  collection_id TEXT NOT NULL REFERENCES collections (id) ON DELETE CASCADE,
  item_id TEXT NOT NULL,
  added_at INTEGER NOT NULL,
  PRIMARY KEY (collection_id, item_id)
);
CREATE INDEX IF NOT EXISTS collection_items_by_item ON collection_items (item_id);
CREATE INDEX IF NOT EXISTS original_sets_blob ON original_sets (blob);
CREATE INDEX IF NOT EXISTS draft_files_blob ON draft_files (blob);
CREATE INDEX IF NOT EXISTS drafts_cover ON drafts (cover);
CREATE INDEX IF NOT EXISTS proposals_style ON proposals (style_id, status);
CREATE INDEX IF NOT EXISTS proposals_batch ON proposals (batch);
CREATE INDEX IF NOT EXISTS proposals_blob ON proposals (blob);
CREATE INDEX IF NOT EXISTS versions_cover ON versions (cover);
CREATE INDEX IF NOT EXISTS version_examples_blob ON version_examples (blob);
CREATE INDEX IF NOT EXISTS material_sets_blob ON material_sets (blob);
CREATE INDEX IF NOT EXISTS materials_blob ON materials (blob);
CREATE INDEX IF NOT EXISTS examples_blob ON examples (blob);
`

export function openDatabase(file: string): Database {
  if (file !== ':memory:') mkdirSync(path.dirname(file), { recursive: true })
  const db = new DatabaseSync(file, { timeout: 5000 })
  if (file !== ':memory:') db.exec('PRAGMA journal_mode = WAL')
  db.exec(SCHEMA)
  for (const { table, column, type } of ADDED_COLUMNS) {
    const columns = db.prepare(`PRAGMA table_info(${table})`).all() as unknown as { name: string }[]
    if (!columns.some((item) => item.name === column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`)
  }
  db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`)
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
