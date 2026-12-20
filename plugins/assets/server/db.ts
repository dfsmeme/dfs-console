import { lstatSync, realpathSync } from 'node:fs'
import path from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { openPluginDatabase } from '@dfs/plugin-server/database'
import { fingerprint, identity } from './open-file.ts'

export type Database = DatabaseSync

export const DB_FILE = 'assets.db'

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
CREATE TABLE IF NOT EXISTS linked_sources (
  id TEXT PRIMARY KEY,
  root TEXT NOT NULL,
  identity TEXT NOT NULL,
  scope TEXT NOT NULL,
  offline INTEGER NOT NULL DEFAULT 0,
  warning TEXT,
  added INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS source_projects (
  source TEXT NOT NULL REFERENCES linked_sources(id) ON DELETE CASCADE,
  folder TEXT NOT NULL,
  project_id TEXT NOT NULL,
  PRIMARY KEY (source, folder, project_id)
);
CREATE TABLE IF NOT EXISTS asset_locations (
  asset_id TEXT NOT NULL REFERENCES assets (id) ON DELETE CASCADE,
  source TEXT NOT NULL,
  root TEXT NOT NULL,
  path TEXT NOT NULL,
  PRIMARY KEY (asset_id, source, path)
);
CREATE INDEX IF NOT EXISTS asset_locations_by_source ON asset_locations(source, path);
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
CREATE TABLE IF NOT EXISTS offline_links (
  project_id TEXT NOT NULL,
  ref TEXT NOT NULL,
  hash TEXT NOT NULL,
  grant_key TEXT NOT NULL,
  PRIMARY KEY (project_id, ref)
);
CREATE TABLE IF NOT EXISTS offline_pins (
  project_id TEXT NOT NULL,
  asset_id TEXT NOT NULL REFERENCES assets(id) ON DELETE RESTRICT,
  PRIMARY KEY (project_id, asset_id)
);
CREATE INDEX IF NOT EXISTS offline_pins_by_asset ON offline_pins(asset_id);
CREATE TABLE IF NOT EXISTS offline_cache (
  asset_id TEXT PRIMARY KEY REFERENCES assets(id) ON DELETE CASCADE,
  stamp TEXT NOT NULL,
  origin TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS offline_jobs (
  project_id TEXT PRIMARY KEY,
  job TEXT NOT NULL
);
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
  { table: 'assets', column: 'preservation', type: "TEXT NOT NULL DEFAULT 'managed'" },
  { table: 'asset_locations', column: 'fingerprint', type: 'TEXT' },
  { table: 'asset_locations', column: 'state', type: 'TEXT' },
  { table: 'asset_locations', column: 'candidate', type: 'TEXT' },
  { table: 'asset_locations', column: 'candidate_identity', type: 'TEXT' },
  { table: 'asset_locations', column: 'root_identity', type: 'TEXT' },
  { table: 'asset_locations', column: 'directories', type: 'TEXT' },
  { table: 'asset_refs', column: 'copy_file', type: 'TEXT' },
  { table: 'asset_refs', column: 'copy_stamp', type: 'TEXT' },
  { table: 'asset_projects', column: 'from_source', type: 'INTEGER NOT NULL DEFAULT 0' },
  { table: 'asset_projects', column: 'available_only', type: 'INTEGER NOT NULL DEFAULT 0' },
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

export type HistoricalLocation = {
  source: string
  root: string
  path: string
  asset_id: string
  fingerprint: string | null
  root_identity: string | null
}

export function recoverLocation(db: Database) {
  const update = db.prepare(
    `UPDATE asset_locations SET root_identity=? WHERE source=? AND root=? AND path=? AND asset_id=?
     AND fingerprint IS ? AND root_identity IS NULL AND state IS NOT NULL`,
  )
  return (row: HistoricalLocation, key: string) =>
    update.run(key, row.source, row.root, row.path, row.asset_id, row.fingerprint)
}

function recoverRoots(db: Database) {
  db.exec(`UPDATE asset_locations SET root_identity=(SELECT identity FROM linked_sources WHERE id=source AND root=asset_locations.root)
    WHERE state IS NOT NULL AND root_identity IS NULL`)
  const recover = recoverLocation(db)
  const rows = db
    .prepare(
      `SELECT root,source,path,asset_id,fingerprint,root_identity FROM asset_locations
       WHERE state IS NOT NULL AND (root_identity IS NULL OR directories IS NULL)
       GROUP BY root,path,fingerprint HAVING count(*)=1 AND root_identity IS NULL`,
    )
    .all() as HistoricalLocation[]
  for (const row of rows) {
    const root = row.root
    try {
      const file = path.join(root, row.path.split('/').slice(1).join('/'))
      if (realpathSync(file) !== file) continue
      const info = lstatSync(file, { bigint: true })
      if (!info.isFile() || fingerprint(info) !== row.fingerprint) continue
      const dir = lstatSync(root, { bigint: true })
      recover(row, identity(dir))
    } catch {}
  }
}

export function openDatabase(file: string): Database {
  const db = openPluginDatabase(file, 'assets', (db) => {
    const migrateLocations = !db
      .prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='asset_locations'")
      .get()
    db.exec(SCHEMA)
    addMissingColumns(db)
    db.exec('CREATE INDEX IF NOT EXISTS asset_refs_by_copy ON asset_refs (copy_file) WHERE copy_file IS NOT NULL')
    if (migrateLocations)
      db.exec(`INSERT INTO asset_locations (asset_id, source, root, path)
      SELECT id, 'device', '', COALESCE(folder_path, name) FROM assets`)
    db.exec('CREATE INDEX IF NOT EXISTS uploads_by_batch ON uploads (batch_id, ordinal)')
  })
  db.exec('PRAGMA foreign_keys = ON')
  if (db.prepare('SELECT 1 FROM asset_locations WHERE state IS NOT NULL AND root_identity IS NULL LIMIT 1').get())
    transaction(db, () => recoverRoots(db))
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
