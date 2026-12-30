import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { readUserVersion, regularDatabase } from '@dfs/updater/data'
import { CONSOLE_SETTINGS } from '../shared/api.ts'
import {
  type DatabaseOpening,
  type Migration,
  type MigrationContext,
  migrateInPlace,
  newerDatabaseMessage,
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
  {
    version: 8,
    name: 'Remote grants between two consoles: peers, invites, grants, audit, granted projects (0205)',
    up: (db) => {
      db.exec(`CREATE TABLE IF NOT EXISTS remote_peers (
  id TEXT PRIMARY KEY,
  role TEXT NOT NULL CHECK (role IN ('grantor', 'grantee')),
  name TEXT NOT NULL,
  public_key TEXT NOT NULL,
  address TEXT,
  confirmed_at INTEGER,
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER,
  UNIQUE (role, public_key)
);
CREATE TABLE IF NOT EXISTS remote_invites (
  code_hash TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at INTEGER
);
CREATE TABLE IF NOT EXISTS remote_grants (
  peer_id TEXT PRIMARY KEY REFERENCES remote_peers(id) ON DELETE CASCADE,
  project_ids TEXT NOT NULL,
  scopes TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  generation INTEGER NOT NULL,
  revoked_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS remote_audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  peer_id TEXT NOT NULL,
  peer_name TEXT NOT NULL,
  generation INTEGER,
  at INTEGER NOT NULL,
  session TEXT,
  kind TEXT NOT NULL,
  project_id TEXT,
  target TEXT,
  ok INTEGER NOT NULL,
  detail TEXT
);
CREATE INDEX IF NOT EXISTS remote_audit_peer ON remote_audit (peer_id, id);
CREATE TABLE IF NOT EXISTS remote_projects (
  peer_id TEXT NOT NULL REFERENCES remote_peers(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL,
  name TEXT NOT NULL,
  title TEXT,
  engine TEXT,
  scopes TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  generation INTEGER NOT NULL,
  revoked_at INTEGER,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (peer_id, project_id)
)`)
    },
  },
  {
    version: 9,
    name: 'Remote writes: operation ids, each write of a turn and undone turns (0207)',
    up: (db) => {
      db.exec(`CREATE TABLE IF NOT EXISTS remote_ops (
  peer_id TEXT NOT NULL,
  op_id TEXT NOT NULL,
  digest TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('running', 'done')),
  ok INTEGER NOT NULL,
  result TEXT,
  code TEXT,
  error TEXT,
  check_info TEXT,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (peer_id, op_id)
);
CREATE TABLE IF NOT EXISTS remote_turn_writes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  peer_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  session TEXT NOT NULL,
  turn TEXT NOT NULL,
  path TEXT NOT NULL,
  before_hash TEXT,
  after_hash TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS remote_turn_writes_turn ON remote_turn_writes (peer_id, project_id, session, turn, id);
CREATE TABLE IF NOT EXISTS remote_turn_undone (
  peer_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  session TEXT NOT NULL,
  turn TEXT NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (peer_id, project_id, session, turn)
)`)
    },
  },
  {
    version: 10,
    name: 'Bidirectional peer relationships and pending removals (0129)',
    up: (db) => {
      db.prepare(
        `UPDATE remote_grants SET revoked_at = ?
         WHERE revoked_at IS NULL AND peer_id IN (
           SELECT id FROM remote_peers WHERE role = 'grantee' AND confirmed_at IS NULL
         )`,
      ).run(Date.now())
      db.exec(`ALTER TABLE remote_peers ADD COLUMN epoch TEXT NOT NULL DEFAULT 'legacy';
DELETE FROM remote_invites;
INSERT INTO remote_peers (id, role, name, public_key, confirmed_at, created_at, last_seen_at)
SELECT 'peer_' || lower(hex(randomblob(12))), CASE role WHEN 'grantee' THEN 'grantor' ELSE 'grantee' END,
       name, public_key, confirmed_at, created_at, last_seen_at
FROM remote_peers GROUP BY public_key HAVING count(*) = 1;
UPDATE remote_peers AS p SET confirmed_at = (
  SELECT max(confirmed_at) FROM remote_peers WHERE public_key = p.public_key
) WHERE confirmed_at IS NULL;
CREATE TABLE remote_removals (
  public_key TEXT NOT NULL,
  epoch TEXT NOT NULL,
  address TEXT,
  PRIMARY KEY (public_key, epoch)
)`)
    },
  },
  {
    version: 11,
    name: 'Per-project grants, operation ownership and initiating consoles (0205)',
    up: (db) => {
      db.exec(`ALTER TABLE remote_grants RENAME TO remote_grants_legacy;
CREATE TABLE remote_grants (
  peer_id TEXT NOT NULL REFERENCES remote_peers(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL,
  scopes TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  generation INTEGER NOT NULL,
  revoked_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (peer_id, project_id)
);
INSERT OR IGNORE INTO remote_grants
SELECT g.peer_id, j.value, g.scopes, g.expires_at, g.generation, g.revoked_at, g.created_at, g.updated_at
FROM remote_grants_legacy g, json_each(CASE WHEN json_valid(g.project_ids) THEN g.project_ids ELSE '[]' END) j
WHERE j.type = 'text' AND typeof(j.key) = 'integer';
DROP TABLE remote_grants_legacy;
ALTER TABLE remote_grants ADD COLUMN first_generation INTEGER NOT NULL DEFAULT 1;
CREATE TABLE remote_closed_threads (
  thread_id TEXT PRIMARY KEY REFERENCES threads(id) ON DELETE CASCADE
);
ALTER TABLE remote_ops ADD COLUMN owner TEXT;
ALTER TABLE remote_audit ADD COLUMN initiator_id TEXT;
ALTER TABLE remote_audit ADD COLUMN initiator_name TEXT;
UPDATE remote_audit SET initiator_id = peer_id, initiator_name = peer_name;`)
    },
  },
  {
    version: 12,
    name: 'Per-peer agent grants, delegated sessions and project task bindings (0217)',
    up: (db) => {
      db.exec(`CREATE TABLE remote_agent_grants (
  peer_id TEXT NOT NULL REFERENCES remote_peers(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  epoch TEXT NOT NULL,
  grant_id TEXT NOT NULL UNIQUE,
  PRIMARY KEY (peer_id, provider)
);
CREATE TABLE remote_agent_tasks (
  id TEXT PRIMARY KEY,
  session TEXT NOT NULL,
  binding TEXT NOT NULL,
  host TEXT NOT NULL
);
CREATE INDEX remote_agent_sessions ON remote_agent_tasks(session);
CREATE TABLE remote_project_tasks (
  id TEXT PRIMARY KEY,
  session TEXT NOT NULL,
  binding TEXT NOT NULL,
  task TEXT NOT NULL,
  claimed INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX remote_project_sessions ON remote_project_tasks(session);`)
    },
  },
  {
    version: 13,
    name: 'Acknowledged delegated history on the agent (0217)',
    up: (db) => {
      db.exec(`CREATE TABLE remote_agent_history (
  session TEXT PRIMARY KEY REFERENCES threads(id) ON DELETE CASCADE,
  task_id TEXT NOT NULL REFERENCES remote_agent_tasks(id),
  title TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  entries TEXT NOT NULL
);`)
    },
  },
  {
    version: 14,
    name: 'Delegated history preparations and project decisions (0217)',
    up: (db) => {
      db.exec(`CREATE TABLE remote_agent_receipts (
  digest TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES remote_agent_tasks(id) ON DELETE CASCADE
);
CREATE TABLE remote_project_receipts (
  task_id TEXT PRIMARY KEY REFERENCES remote_project_tasks(id) ON DELETE CASCADE,
  digest TEXT NOT NULL,
  sequence INTEGER NOT NULL
);`)
    },
  },
  {
    version: 15,
    name: 'Keep existing agent preferences when switching to opt-in agents (0015)',
    up: (db, from) => {
      if (from === 0 && !hadData(db)) return
      const insert = db.prepare('INSERT OR IGNORE INTO settings (key, value, updated_at) VALUES (?, ?, ?)')
      for (const id of ['claude', 'codex', 'antigravity', 'pi']) {
        insert.run(`providers.${id}.enabled`, 'true', Date.now())
      }
    },
  },
  {
    version: 16,
    name: 'Project access and undoable changes of native Codex conversations (0240)',
    up: (db) => {
      db.exec(`CREATE TABLE codex_access (
  thread TEXT NOT NULL,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  scope TEXT NOT NULL CHECK (scope IN ('read', 'edit', 'render')),
  library INTEGER NOT NULL,
  version INTEGER NOT NULL,
  granted_at INTEGER NOT NULL,
  PRIMARY KEY (thread, project_id)
);
CREATE TABLE codex_changes (
  id TEXT PRIMARY KEY,
  thread TEXT NOT NULL,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  turn TEXT,
  tool TEXT NOT NULL,
  subject TEXT,
  before_commit TEXT,
  after_commit TEXT,
  files TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  undone_at INTEGER
);
CREATE INDEX codex_changes_by_thread ON codex_changes (project_id, thread, created_at);`)
    },
  },
  {
    version: 17,
    name: 'Which project each native Codex conversation works on (0241)',
    up: (db) => {
      db.exec(`CREATE TABLE codex_bindings (
  thread TEXT PRIMARY KEY,
  project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
  origin TEXT NOT NULL CHECK (origin IN ('chosen', 'none', 'opened', 'fork', 'folder')),
  bound_at INTEGER NOT NULL
);`)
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
  if (path !== ':memory:' && regularDatabase(path)) {
    const from = readUserVersion(path)
    const to = schemaVersionOf(migrations)
    if (from > to) throw new Error(newerDatabaseMessage(from, to))
  }
  const db = connect(path)
  try {
    migrateInPlace(db, migrations)
  } catch (error) {
    db.close()
    throw error
  }
  return db
}

export function prepareDataDir(
  dataDir: string,
  migrations: Migration[] = MIGRATIONS,
  context: MigrationContext = {},
): DatabaseOpening {
  mkdirSync(dataDir, { recursive: true, mode: 0o700 })
  return prepareDatabase({
    ...context,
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
