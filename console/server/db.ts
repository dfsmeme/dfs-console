import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { CONSOLE_SETTINGS } from '../shared/api.ts'
import {
  type DatabaseOpening,
  type Migration,
  migrateInPlace,
  prepareDatabase,
  schemaVersionOf,
} from './db-migrations.ts'

export type { DatabaseOpening, Migration } from './db-migrations.ts'

const SCHEMA = `
CREATE TABLE IF NOT EXISTS pairing_codes (
  code_hash TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at INTEGER
);
CREATE TABLE IF NOT EXISTS devices (
  id TEXT PRIMARY KEY,
  session_hash TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  user_agent TEXT NOT NULL,
  paired_at INTEGER NOT NULL,
  last_used_at INTEGER NOT NULL,
  revoked_at INTEGER
);
CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  dir TEXT NOT NULL,
  name TEXT NOT NULL,
  opened_at INTEGER
);
CREATE TABLE IF NOT EXISTS threads (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  permission_mode TEXT NOT NULL,
  provider_session_id TEXT,
  title TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  effort TEXT,
  fast INTEGER NOT NULL DEFAULT 0,
  ultracode INTEGER NOT NULL DEFAULT 0,
  pinned_at INTEGER,
  archived_at INTEGER
);
CREATE INDEX IF NOT EXISTS threads_by_project ON threads (project_id, updated_at);
CREATE TABLE IF NOT EXISTS events (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  thread_id TEXT NOT NULL REFERENCES threads (id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  item_id TEXT NOT NULL,
  data TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS events_by_thread ON events (thread_id, seq);
CREATE TABLE IF NOT EXISTS checkpoints (
  turn_id TEXT PRIMARY KEY,
  thread_id TEXT NOT NULL REFERENCES threads (id) ON DELETE CASCADE,
  project_id TEXT NOT NULL,
  before_commit TEXT NOT NULL,
  after_commit TEXT,
  segments TEXT,
  files TEXT,
  owner_edits TEXT,
  created_at INTEGER NOT NULL,
  finished_at INTEGER,
  undone_at INTEGER,
  noted_at INTEGER
);
CREATE INDEX IF NOT EXISTS checkpoints_by_thread ON checkpoints (thread_id, created_at);
CREATE TABLE IF NOT EXISTS preferences (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS subtasks (
  id TEXT PRIMARY KEY,
  thread_id TEXT NOT NULL UNIQUE REFERENCES threads (id) ON DELETE CASCADE,
  isolation TEXT NOT NULL,
  status TEXT NOT NULL,
  result TEXT,
  created_at INTEGER NOT NULL,
  finished_at INTEGER,
  delivered_at INTEGER
);
CREATE TABLE IF NOT EXISTS removed_skills (
  plugin TEXT NOT NULL,
  name TEXT NOT NULL,
  removed_at INTEGER NOT NULL,
  PRIMARY KEY (plugin, name)
);
`

const ADDED_COLUMNS: { table: string; column: string; definition: string }[] = [
  { table: 'threads', column: 'effort', definition: 'TEXT' },
  { table: 'threads', column: 'fast', definition: 'INTEGER NOT NULL DEFAULT 0' },
  { table: 'threads', column: 'ultracode', definition: 'INTEGER NOT NULL DEFAULT 0' },
  { table: 'threads', column: 'pinned_at', definition: 'INTEGER' },
  { table: 'threads', column: 'archived_at', definition: 'INTEGER' },
  { table: 'threads', column: 'parent_id', definition: 'TEXT' },
  { table: 'threads', column: 'worktree', definition: 'TEXT' },
  { table: 'threads', column: 'audience', definition: 'TEXT' },
  { table: 'subtasks', column: 'hand_off', definition: 'TEXT' },
  { table: 'checkpoints', column: 'plugin_changes', definition: 'TEXT' },
  { table: 'checkpoints', column: 'undo_result', definition: 'TEXT' },
  { table: 'checkpoints', column: 'uncertain', definition: 'TEXT' },
  { table: 'checkpoints', column: 'worktree', definition: 'TEXT' },
]

export type Database = DatabaseSync

function hasColumn(db: Database, table: string, column: string) {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all() as unknown as { name: string }[]
  return columns.some((existing) => existing.name === column)
}

function addMissingColumns(db: Database) {
  for (const { table, column, definition } of ADDED_COLUMNS) {
    if (!hasColumn(db, table, column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`)
  }
}

export const MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: 'Record the database version (fill in tables and columns for databases before 0133)',
    up: (db) => {
      db.exec(SCHEMA)
      addMissingColumns(db)
    },
  },
  {
    version: 2,
    name: 'Devices record the first-run notice version they have seen (0130)',
    up: (db) => {
      if (!hasColumn(db, 'devices', 'notice_version')) db.exec('ALTER TABLE devices ADD COLUMN notice_version INTEGER')
    },
  },
  {
    version: 3,
    name: 'Databases in use before 0131 keep the Chinese UI',
    up: (db) => {
      if (!hadData(db)) return
      db.prepare('INSERT OR IGNORE INTO settings (key, value, updated_at) VALUES (?, ?, ?)').run(
        CONSOLE_SETTINGS.language,
        JSON.stringify('zh'),
        Date.now(),
      )
    },
  },
  {
    version: 4,
    name: 'Chats record the language of their agent guides; chats from before 0132 keep Chinese',
    up: (db) => {
      if (!hasColumn(db, 'threads', 'language'))
        db.exec("ALTER TABLE threads ADD COLUMN language TEXT NOT NULL DEFAULT 'zh'")
    },
  },
  {
    version: 5,
    name: 'Chats record when the owner last acted, where the title came from, and when the owner saw them (0169)',
    up: (db) => {
      if (!hasColumn(db, 'threads', 'acted_at')) {
        db.exec('ALTER TABLE threads ADD COLUMN acted_at INTEGER')
        db.exec('UPDATE threads SET acted_at = updated_at')
      }
      if (!hasColumn(db, 'threads', 'title_source')) {
        db.exec('ALTER TABLE threads ADD COLUMN title_source TEXT')
        db.exec("UPDATE threads SET title_source = 'owner'")
      }
      if (!hasColumn(db, 'threads', 'attention_dismissed_at'))
        db.exec('ALTER TABLE threads ADD COLUMN attention_dismissed_at INTEGER')
      db.exec(`CREATE TABLE IF NOT EXISTS thread_seen (
  thread_id TEXT PRIMARY KEY REFERENCES threads (id) ON DELETE CASCADE,
  seen_at INTEGER NOT NULL
)`)
    },
  },
  {
    version: 6,
    name: 'Files window remembers when each project path was last seen (0168)',
    up: (db) => {
      db.exec(`CREATE TABLE IF NOT EXISTS project_file_seen (
  project_id TEXT NOT NULL,
  path TEXT NOT NULL,
  seen_at INTEGER NOT NULL,
  PRIMARY KEY (project_id, path)
)`)
    },
  },
  {
    version: 7,
    name: 'Projects keep bookmarks of their files, assets, styles, panels and shots (0173)',
    up: (db) => {
      db.exec(`CREATE TABLE IF NOT EXISTS project_bookmarks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id TEXT NOT NULL,
  source_key TEXT NOT NULL,
  source TEXT NOT NULL,
  item TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE (project_id, source_key)
)`)
    },
  },
]

const IN_USE_TABLES = ['devices', 'projects', 'threads', 'settings', 'preferences']

function hadData(db: Database) {
  return IN_USE_TABLES.some((table) => db.prepare(`SELECT 1 FROM ${table} LIMIT 1`).get() !== undefined)
}

export const SCHEMA_VERSION = schemaVersionOf(MIGRATIONS)

export const CONSOLE_DB_FILE = 'console.db'

export const BACKUP_DIR = 'backups'

function connect(path: string) {
  const db = new DatabaseSync(path, { timeout: 5000 })
  db.exec('PRAGMA journal_mode = WAL')
  db.exec('PRAGMA foreign_keys = ON')
  return db
}

export function openDatabase(path: string, migrations: Migration[] = MIGRATIONS): Database {
  const db = connect(path)
  try {
    migrateInPlace(db, migrations)
  } catch (error) {
    db.close()
    throw error
  }
  return db
}

export function prepareDataDir(dataDir: string, migrations: Migration[] = MIGRATIONS): DatabaseOpening {
  mkdirSync(dataDir, { recursive: true, mode: 0o700 })
  return prepareDatabase({
    file: join(dataDir, CONSOLE_DB_FILE),
    backupDir: join(dataDir, BACKUP_DIR),
    migrations,
    connect,
  })
}

export function openDataDir(dataDir: string): Database {
  const opening = prepareDataDir(dataDir)
  if (!opening.ok) throw new Error(opening.message)
  return opening.db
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
