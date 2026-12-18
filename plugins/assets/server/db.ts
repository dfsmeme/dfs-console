import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'

export type Database = DatabaseSync

export const DB_FILE = 'assets.db'
const SCHEMA_VERSION = 1

const SCHEMA = `
CREATE TABLE IF NOT EXISTS assets (
  id TEXT PRIMARY KEY,
  hash TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  guessed_kind TEXT NOT NULL,
  file_key TEXT NOT NULL,
  ext TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  media TEXT NOT NULL,
  size INTEGER NOT NULL,
  duration REAL,
  width INTEGER,
  height INTEGER,
  info TEXT NOT NULL,
  project_id TEXT,
  source_path TEXT,
  folder_path TEXT,
  uploaded_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS assets_by_time ON assets (uploaded_at);
CREATE TABLE IF NOT EXISTS asset_projects (
  asset_id TEXT NOT NULL REFERENCES assets (id) ON DELETE CASCADE,
  project_id TEXT NOT NULL,
  added_at INTEGER NOT NULL,
  PRIMARY KEY (asset_id, project_id)
);
CREATE INDEX IF NOT EXISTS asset_projects_by_project ON asset_projects (project_id);
CREATE TABLE IF NOT EXISTS asset_refs (
  asset_id TEXT NOT NULL REFERENCES assets (id) ON DELETE RESTRICT,
  project_id TEXT NOT NULL,
  path TEXT NOT NULL,
  registered_at INTEGER NOT NULL,
  PRIMARY KEY (asset_id, project_id, path)
);
CREATE INDEX IF NOT EXISTS asset_refs_by_project ON asset_refs (project_id);
CREATE TABLE IF NOT EXISTS asset_renders (
  asset_id TEXT NOT NULL REFERENCES assets (id) ON DELETE CASCADE,
  project_id TEXT NOT NULL,
  round INTEGER NOT NULL,
  composition TEXT NOT NULL,
  note TEXT NOT NULL,
  rendered_at INTEGER NOT NULL,
  PRIMARY KEY (asset_id, project_id, round)
);
CREATE TABLE IF NOT EXISTS uploads (
  id TEXT PRIMARY KEY,
  fingerprint TEXT NOT NULL,
  name TEXT NOT NULL,
  size INTEGER NOT NULL,
  mime_type TEXT,
  project_id TEXT,
  folder_path TEXT,
  part_key TEXT NOT NULL,
  state TEXT NOT NULL,
  asset_id TEXT,
  duplicate INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS uploads_by_fingerprint ON uploads (fingerprint, state);
CREATE TABLE IF NOT EXISTS upload_batches (
  id TEXT PRIMARY KEY,
  device_id TEXT NOT NULL,
  backend TEXT NOT NULL,
  target TEXT NOT NULL,
  project_id TEXT,
  folder TEXT,
  state TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS file_hashes (
  path TEXT PRIMARY KEY,
  size INTEGER NOT NULL,
  mtime_ns TEXT NOT NULL,
  ctime_ns TEXT NOT NULL,
  hash TEXT NOT NULL,
  read_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS file_hashes_by_time ON file_hashes (read_at);
CREATE INDEX IF NOT EXISTS assets_by_size ON assets (size);
CREATE TABLE IF NOT EXISTS asset_favorites (
  asset_id TEXT PRIMARY KEY REFERENCES assets (id) ON DELETE CASCADE,
  added_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS collections (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS collection_items (
  collection_id TEXT NOT NULL REFERENCES collections (id) ON DELETE CASCADE,
  asset_id TEXT NOT NULL REFERENCES assets (id) ON DELETE CASCADE,
  added_at INTEGER NOT NULL,
  PRIMARY KEY (collection_id, asset_id)
);
CREATE INDEX IF NOT EXISTS collection_items_by_asset ON collection_items (asset_id);
CREATE TABLE IF NOT EXISTS asset_origins (
  asset_id TEXT NOT NULL REFERENCES assets (id) ON DELETE CASCADE,
  machine TEXT NOT NULL,
  machine_name TEXT NOT NULL,
  origin_id TEXT NOT NULL,
  added_at INTEGER NOT NULL,
  PRIMARY KEY (asset_id, machine, origin_id)
);
CREATE INDEX IF NOT EXISTS asset_origins_by_origin ON asset_origins (machine, origin_id);
`

const ADDED_COLUMNS = [
  { table: 'assets', column: 'folder_path', type: 'TEXT' },
  { table: 'uploads', column: 'folder_path', type: 'TEXT' },
  { table: 'uploads', column: 'batch_id', type: 'TEXT' },
  { table: 'uploads', column: 'ordinal', type: 'INTEGER NOT NULL DEFAULT 0' },
  { table: 'uploads', column: 'last_modified', type: 'INTEGER' },
  { table: 'uploads', column: 'lease_device', type: 'TEXT' },
  { table: 'uploads', column: 'lease_until', type: 'INTEGER' },
  { table: 'uploads', column: 'sha256', type: 'TEXT' },
  { table: 'uploads', column: 'expired_at', type: 'INTEGER' },
  { table: 'uploads', column: 'origin', type: 'TEXT' },
] as const

function addMissingColumns(db: Database) {
  for (const { table, column, type } of ADDED_COLUMNS) {
    const columns = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]
    if (!columns.some((entry) => entry.name === column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`)
  }
}

export function openDatabase(file: string): Database {
  if (file !== ':memory:') mkdirSync(path.dirname(file), { recursive: true })
  const db = new DatabaseSync(file, { timeout: 5000 })
  if (file !== ':memory:') db.exec('PRAGMA journal_mode = WAL')
  db.exec('PRAGMA foreign_keys = ON')
  db.exec(SCHEMA)
  addMissingColumns(db)
  db.exec('CREATE INDEX IF NOT EXISTS uploads_by_batch ON uploads (batch_id, ordinal)')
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
