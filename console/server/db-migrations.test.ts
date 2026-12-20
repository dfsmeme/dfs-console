import { existsSync, mkdirSync, readdirSync, readFileSync, utimesSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  BACKUP_DIR,
  CONSOLE_DB_FILE,
  MIGRATIONS,
  type Migration,
  openDatabase,
  prepareDataDir,
  SCHEMA_VERSION,
} from './db.ts'
import { pruneBackups } from './db-migrations.ts'
import { RemoteStore } from './remote/store.ts'
import { tempDir } from './testing.ts'

let tmp: ReturnType<typeof tempDir>
let file: string

beforeEach(() => {
  tmp = tempDir()
  file = join(tmp.dir, CONSOLE_DB_FILE)
})

afterEach(() => tmp.remove())

function versionOf(path: string) {
  const db = new DatabaseSync(path, { readOnly: true })
  const row = db.prepare('PRAGMA user_version').get() as { user_version: number }
  db.close()
  return row.user_version
}

function oldDatabase() {
  const old = new DatabaseSync(file)
  old.exec('PRAGMA journal_mode = WAL')
  old.exec(
    'CREATE TABLE threads (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, provider TEXT NOT NULL, model TEXT NOT NULL, permission_mode TEXT NOT NULL, provider_session_id TEXT, title TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)',
  )
  old.exec("INSERT INTO threads VALUES ('thr_old', 'prj', 'codex', 'gpt-mini', 'supervised', NULL, '旧的', 1, 1)")
  old.close()
}

function backups() {
  const dir = join(tmp.dir, BACKUP_DIR)
  return existsSync(dir) ? readdirSync(dir) : []
}

const addNote: Migration = {
  version: SCHEMA_VERSION + 1,
  name: '对话加备注',
  up: (db) => db.exec('ALTER TABLE threads ADD COLUMN note TEXT'),
}

const broken: Migration = {
  version: SCHEMA_VERSION + 2,
  name: '坏掉的一步',
  up: (db) => {
    db.exec("UPDATE threads SET note = '改了一半'")
    throw new Error('故意失败')
  },
}

function columnsOf(db: DatabaseSync, table: string) {
  return (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((column) => column.name)
}

function firstVersionDatabase(withNoticeColumn = false) {
  const db = openDatabase(
    file,
    MIGRATIONS.filter((migration) => migration.version <= 1),
  )
  db.prepare(
    "INSERT INTO devices (id, session_hash, name, user_agent, paired_at, last_used_at) VALUES ('dev_old', 'h', '旧设备', 'ua', 1, 1)",
  ).run()
  if (withNoticeColumn) db.exec('ALTER TABLE devices ADD COLUMN notice_version INTEGER')
  db.close()
}

describe('第 2 版：设备记下看过的使用须知版本', () => {
  it('没有版本的老库一路迁到第 2 版，设备表有这一列', () => {
    oldDatabase()
    const opening = prepareDataDir(tmp.dir)
    expect(opening.ok).toBe(true)
    if (!opening.ok) return
    expect(opening.migrated).toMatchObject({ from: 0, to: SCHEMA_VERSION })
    expect(columnsOf(opening.db, 'devices')).toContain('notice_version')
    opening.db.close()
  })

  it('第 1 版的库先备份再迁到第 2 版，原来的设备还在、没看过须知', () => {
    firstVersionDatabase()
    expect(versionOf(file)).toBe(1)
    const opening = prepareDataDir(tmp.dir)
    expect(opening.ok).toBe(true)
    if (!opening.ok) return
    expect(opening.migrated).toMatchObject({ from: 1, to: SCHEMA_VERSION })
    expect(opening.migrated?.backup).toMatch(new RegExp(`console-v1-to-v${SCHEMA_VERSION}-\\d{8}T\\d{6}\\.db$`))
    expect(opening.db.prepare("SELECT name, notice_version FROM devices WHERE id = 'dev_old'").get()).toEqual({
      name: '旧设备',
      notice_version: null,
    })
    opening.db.close()
    expect(versionOf(file)).toBe(SCHEMA_VERSION)
  })

  it('这一列已经在了（开发时的库）：照样迁到第 2 版，不报错', () => {
    firstVersionDatabase(true)
    const opening = prepareDataDir(tmp.dir)
    expect(opening.ok).toBe(true)
    if (!opening.ok) return
    expect(opening.migrated).toMatchObject({ from: 1, to: SCHEMA_VERSION })
    expect(columnsOf(opening.db, 'devices').filter((name) => name === 'notice_version')).toHaveLength(1)
    opening.db.close()
  })
})

describe('库的版本和迁移', () => {
  it('新装的库直接建到当前版本，不备份', () => {
    const opening = prepareDataDir(tmp.dir)
    expect(opening.ok).toBe(true)
    if (!opening.ok) return
    expect(opening.migrated).toMatchObject({ from: 0, to: SCHEMA_VERSION, backup: null })
    opening.db.close()
    expect(versionOf(file)).toBe(SCHEMA_VERSION)
    expect(backups()).toEqual([])
  })

  it('0133 以前没有版本的库：先备份再迁到当前版本，旧会话还在', () => {
    oldDatabase()
    const opening = prepareDataDir(tmp.dir)
    expect(opening.ok).toBe(true)
    if (!opening.ok) return
    expect(opening.migrated?.from).toBe(0)
    expect(opening.migrated?.backup).toMatch(new RegExp(`console-v0-to-v${SCHEMA_VERSION}-\\d{8}T\\d{6}\\.db$`))
    const row = opening.db.prepare("SELECT title, fast, archived_at FROM threads WHERE id = 'thr_old'").get()
    expect(row).toEqual({ title: '旧的', fast: 0, archived_at: null })
    opening.db.close()
    const backup = opening.migrated?.backup ?? ''
    expect(versionOf(backup)).toBe(0)
    const copy = new DatabaseSync(backup, { readOnly: true })
    expect(copy.prepare('SELECT title FROM threads').all()).toEqual([{ title: '旧的' }])
    copy.close()
  })

  it('已经是当前版本的库：不备份、不迁移', () => {
    openDatabase(file).close()
    const opening = prepareDataDir(tmp.dir)
    expect(opening.ok && opening.migrated).toBe(null)
    if (opening.ok) opening.db.close()
    expect(backups()).toEqual([])
  })

  it('新版本加了一步：备份后迁移，库的版本跟着升', () => {
    oldDatabase()
    const first = prepareDataDir(tmp.dir)
    if (first.ok) first.db.close()
    const opening = prepareDataDir(tmp.dir, [...MIGRATIONS, addNote])
    expect(opening.ok).toBe(true)
    if (!opening.ok) return
    expect(opening.migrated).toMatchObject({ from: SCHEMA_VERSION, to: addNote.version, steps: ['对话加备注'] })
    opening.db.close()
    expect(versionOf(file)).toBe(addNote.version)
    expect(backups()).toHaveLength(2)
  })

  it('迁移失败：退回备份，写明哪一步，库还是旧版本的样子', () => {
    oldDatabase()
    const opening = prepareDataDir(tmp.dir, [...MIGRATIONS, addNote, broken])
    expect(opening.ok).toBe(false)
    if (opening.ok) return
    expect(opening.kind).toBe('failed')
    const steps = MIGRATIONS.length + 2
    expect(opening.message).toContain(`第 ${steps}/${steps} 步"坏掉的一步"`)
    expect(opening.message).toContain('故意失败')
    expect(opening.message).toContain('已回退到升级前的库')
    expect(opening.message).toContain(opening.backup ?? '没有备份')
    expect(versionOf(file)).toBe(0)
    const db = new DatabaseSync(file, { readOnly: true })
    const columns = db.prepare('PRAGMA table_info(threads)').all() as { name: string }[]
    expect(columns.map((column) => column.name)).not.toContain('note')
    expect(db.prepare('SELECT title FROM threads').all()).toEqual([{ title: '旧的' }])
    db.close()
    const again = prepareDataDir(tmp.dir)
    expect(again.ok).toBe(true)
    if (again.ok) again.db.close()
  })

  it('库比程序新（降级）：不打开、不改库', () => {
    const newer = prepareDataDir(tmp.dir, [...MIGRATIONS, addNote])
    if (newer.ok) newer.db.close()
    const before = readFileSync(file)
    const opening = prepareDataDir(tmp.dir)
    expect(opening.ok).toBe(false)
    if (opening.ok) return
    expect(opening.kind).toBe('newer')
    expect(opening.message).toContain(`库版本 ${addNote.version}，当前只支持到第 ${SCHEMA_VERSION} 版`)
    expect(opening.message).toContain('装回新版本')
    expect(versionOf(file)).toBe(addNote.version)
    expect(readFileSync(file).equals(before)).toBe(true)
    expect(backups()).toHaveLength(0)
    expect(() => openDatabase(file)).toThrow('装回新版本')
  })

  it('读不了的库：写明，不动它', () => {
    writeFileSync(file, 'not a database, just text that is long enough to have a header'.repeat(4))
    const opening = prepareDataDir(tmp.dir)
    expect(opening.ok).toBe(false)
    if (opening.ok) return
    expect(opening.kind).toBe('unreadable')
    expect(backups()).toEqual([])
  })

  it('备份只留最近的三份，别的文件不碰', () => {
    const dir = join(tmp.dir, 'kept')
    const names = [1, 2, 3, 4, 5].map((n) => `console-v${n - 1}-to-v${n}-2026120${n}T000000.db`)
    mkdirSync(dir)
    for (const [index, name] of names.entries()) {
      writeFileSync(join(dir, name), '')
      utimesSync(join(dir, name), index + 1, index + 1)
    }
    writeFileSync(join(dir, 'mine.db'), '')
    expect(pruneBackups(dir).sort()).toEqual(names.slice(0, 2).sort())
    expect(readdirSync(dir).sort()).toEqual([...names.slice(2), 'mine.db'].sort())
  })
})

describe('第 3 版：0131 之前用着的库保持中文界面', () => {
  function languageOf(db: DatabaseSync) {
    const row = db.prepare("SELECT value FROM settings WHERE key = 'console.language'").get() as
      | { value: string }
      | undefined
    return row ? JSON.parse(row.value) : null
  }

  it('有数据的旧库迁移后语言记成中文', () => {
    firstVersionDatabase()
    const opening = prepareDataDir(tmp.dir)
    expect(opening.ok).toBe(true)
    if (!opening.ok) return
    expect(languageOf(opening.db)).toBe('zh')
    opening.db.close()
  })

  it('新装的库不写语言，留给第一个打开的页面', () => {
    const opening = prepareDataDir(tmp.dir)
    expect(opening.ok).toBe(true)
    if (!opening.ok) return
    expect(languageOf(opening.db)).toBe(null)
    opening.db.close()
  })
})

describe('第 10 版：逐台互认', () => {
  it('只撤销原未核对方向的预存授权，反向确认不能让它生效', () => {
    const old = openDatabase(
      file,
      MIGRATIONS.filter((step) => step.version <= 9),
    )
    old.exec(`INSERT INTO remote_peers (id,role,name,public_key,created_at,confirmed_at) VALUES
      ('a','grantee','A','key-a',1,NULL),('ra','grantor','A','key-a',1,10),
      ('b','grantee','B','key-b',1,20),('rb','grantor','B','key-b',1,NULL),
      ('c','grantee','C','key-c',1,NULL),('d','grantee','D','key-d',1,NULL);
      INSERT INTO remote_grants VALUES
      ('a','["prj_a"]','["read"]',4102444800000,4,NULL,1,2),
      ('b','["prj_b"]','["read"]',4102444800000,5,NULL,1,2),
      ('c','["prj_c"]','["read"]',4102444800000,6,123,1,2),
      ('d','["prj_d"]','["read"]',4102444800000,7,NULL,1,2);
      INSERT INTO remote_audit (peer_id,peer_name,generation,at,kind,ok) VALUES ('a','A',4,1,'files.read',0)`)
    old.close()
    const start = Date.now()
    const db = openDatabase(
      file,
      MIGRATIONS.filter((step) => step.version <= 10),
    )
    try {
      expect(db.prepare("SELECT id,confirmed_at FROM remote_peers WHERE public_key='key-a' ORDER BY id").all()).toEqual(
        [
          { id: 'a', confirmed_at: 10 },
          { id: 'ra', confirmed_at: 10 },
        ],
      )
      const grants = db
        .prepare('SELECT peer_id,generation,revoked_at,updated_at FROM remote_grants ORDER BY peer_id')
        .all()
      expect(grants).toEqual([
        { peer_id: 'a', generation: 4, revoked_at: expect.any(Number), updated_at: 2 },
        { peer_id: 'b', generation: 5, revoked_at: null, updated_at: 2 },
        { peer_id: 'c', generation: 6, revoked_at: 123, updated_at: 2 },
        { peer_id: 'd', generation: 7, revoked_at: expect.any(Number), updated_at: 2 },
      ])
      expect(grants[0].revoked_at).toBeGreaterThanOrEqual(start)
      expect(db.prepare('SELECT peer_id,generation,ok FROM remote_audit').all()).toEqual([
        { peer_id: 'a', generation: 4, ok: 0 },
      ])
    } finally {
      db.close()
    }
  })

  it('保留两种角色的原 ID 和有效授权，单向补齐，普通配对不建立关系', () => {
    const db = openDatabase(
      file,
      MIGRATIONS.filter((step) => step.version <= 9),
    )
    db.exec(`INSERT INTO devices (id, session_hash, name, user_agent, paired_at, last_used_at) VALUES ('old', 'h', 'phone', 'ua', 1, 1);
      INSERT INTO remote_peers (id,role,name,public_key,created_at,confirmed_at) VALUES
      ('a','grantee','same','key-a',1,2),('b','grantor','same','key-b',1,NULL),
      ('c','grantor','same','key-c',1,2),('d','grantee','same','key-c',1,2);
      INSERT INTO remote_grants VALUES('a','["prj_a"]','["read"]',123,4,NULL,1,1);
      INSERT INTO remote_invites VALUES('hash',0,9,NULL)`)
    db.close()
    const result = prepareDataDir(tmp.dir)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    try {
      const upgraded = result.db
      expect(upgraded.prepare('SELECT * FROM remote_peers').all()).toHaveLength(6)
      expect(upgraded.prepare('SELECT id FROM remote_peers WHERE public_key = ? ORDER BY id').all('key-c')).toEqual([
        { id: 'c' },
        { id: 'd' },
      ])
      expect(upgraded.prepare('SELECT epoch,confirmed_at FROM remote_peers WHERE public_key = ?').all('key-b')).toEqual(
        Array(2).fill({ epoch: 'legacy', confirmed_at: null }),
      )
      expect(upgraded.prepare('SELECT generation FROM remote_grants WHERE peer_id = ?').get('a')).toEqual({
        generation: 4,
      })
      expect(upgraded.prepare('SELECT * FROM remote_invites').all()).toEqual([])
      expect(upgraded.prepare('SELECT id FROM devices').all()).toEqual([{ id: 'old' }])
    } finally {
      result.db.close()
    }
  })
})

describe('第 11 版：逐项目授权', () => {
  it('拆分旧授权，不改变范围、代次和已收回状态，旧操作的发起端和助手端同机', () => {
    const db = openDatabase(
      file,
      MIGRATIONS.filter((step) => step.version <= 10),
    )
    db.exec(`INSERT INTO remote_peers (id,role,name,public_key,created_at,confirmed_at) VALUES
      ('a','grantee','same','key-a',1,2),('b','grantee','same','key-b',1,2);
      INSERT INTO remote_grants VALUES('a','["p","q","q"]','["read"]',123,4,NULL,1,1),
      ('b','["p"]','["read","edit"]',456,2,78,1,1);
      INSERT INTO remote_audit (peer_id,peer_name,at,kind,ok) VALUES('a','same',1,'files.read',1),('b','same',2,'files.read',0)`)
    db.close()
    const result = prepareDataDir(tmp.dir)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    try {
      expect(
        result.db
          .prepare('SELECT peer_id, project_id, generation, revoked_at FROM remote_grants ORDER BY peer_id,project_id')
          .all(),
      ).toEqual([
        { peer_id: 'a', project_id: 'p', generation: 4, revoked_at: null },
        { peer_id: 'a', project_id: 'q', generation: 4, revoked_at: null },
        { peer_id: 'b', project_id: 'p', generation: 2, revoked_at: 78 },
      ])
      const store = new RemoteStore(result.db)
      const old = store.grant('b', 'p')
      expect(old).toMatchObject({ generation: 2, revokedAt: 78 })
      expect(store.setGrant('b', { projectIds: ['p'], scopes: ['read', 'edit'], expiresAt: 456 }, 100)).toMatchObject({
        generation: 3,
        firstGeneration: 3,
        revokedAt: null,
      })
      expect(store.grant('a', 'p')).toMatchObject({ generation: 4, revokedAt: null })
      expect(
        result.db.prepare('SELECT peer_id, initiator_id, initiator_name, ok FROM remote_audit ORDER BY at').all(),
      ).toEqual([
        { peer_id: 'a', initiator_id: 'a', initiator_name: 'same', ok: 1 },
        { peer_id: 'b', initiator_id: 'b', initiator_name: 'same', ok: 0 },
      ])
    } finally {
      result.db.close()
    }
  })
})

it('第 12 版不给已配对设备或已确认的互连关系默认授予助手调用权', () => {
  const db = openDatabase(
    file,
    MIGRATIONS.filter((step) => step.version <= 11),
  )
  db.exec(`INSERT INTO remote_peers (id,role,name,public_key,created_at,confirmed_at) VALUES
    ('a','grantee','old','key',1,2),('b','grantor','old','key',1,2)`)
  db.close()
  const result = prepareDataDir(tmp.dir)
  expect(result.ok).toBe(true)
  if (!result.ok) return
  try {
    expect(result.db.prepare('SELECT * FROM remote_agent_grants').all()).toEqual([])
    expect(result.db.prepare('SELECT * FROM remote_project_tasks').all()).toEqual([])
    expect(result.db.prepare('SELECT * FROM remote_agent_tasks').all()).toEqual([])
    expect(result.db.prepare('SELECT * FROM remote_peers').all()).toHaveLength(2)
  } finally {
    result.db.close()
  }
})

it('第 13 版不给没有送达记录的旧委托会话推定可见历史', () => {
  const db = openDatabase(
    file,
    MIGRATIONS.filter((step) => step.version <= 12),
  )
  db.exec("INSERT INTO remote_agent_tasks VALUES ('task','session','owner','host')")
  db.close()
  const result = prepareDataDir(tmp.dir)
  expect(result.ok).toBe(true)
  if (!result.ok) return
  try {
    expect(result.db.prepare('SELECT * FROM remote_agent_history').all()).toEqual([])
    expect(result.db.prepare('SELECT * FROM remote_agent_tasks').all()).toHaveLength(1)
  } finally {
    result.db.close()
  }
})

describe('0015 按需添加助手', () => {
  const switches = (db: DatabaseSync) =>
    Object.fromEntries(
      db
        .prepare("SELECT key, value FROM settings WHERE key LIKE 'providers.%.enabled'")
        .all()
        .map(({ key, value }) => [key, value]),
    )

  it('空库不添加，重开仍为空', () => {
    for (let i = 0; i < 2; i++) {
      const opening = prepareDataDir(tmp.dir)
      if (!opening.ok) throw new Error(opening.message)
      expect(switches(opening.db)).toEqual({})
      opening.db.close()
    }
  })

  it.each([false, true])('旧版即使无任何值也保留原助手，显式值 %s', (explicit) => {
    const db = openDatabase(
      file,
      MIGRATIONS.filter((m) => m.version <= 14),
    )
    if (explicit)
      db.exec(
        "INSERT INTO settings VALUES ('providers.codex.enabled','false',12),('providers.pi.enabled','true',13),('providers.codex.favoriteModels','[1]',14)",
      )
    db.close()
    const opening = prepareDataDir(tmp.dir)
    if (!opening.ok) throw new Error(opening.message)
    expect(opening.migrated?.from).toBe(14)
    expect(versionOf(opening.migrated?.backup ?? '')).toBe(14)
    expect(switches(opening.db)).toEqual({
      'providers.claude.enabled': 'true',
      'providers.codex.enabled': explicit ? 'false' : 'true',
      'providers.antigravity.enabled': 'true',
      'providers.pi.enabled': 'true',
    })
    if (explicit)
      expect(
        opening.db.prepare("SELECT value FROM settings WHERE key='providers.codex.favoriteModels'").get()?.value,
      ).toBe('[1]')
    opening.db.exec("UPDATE settings SET value='null' WHERE key LIKE 'providers.%.enabled'")
    opening.db.close()
    for (let i = 0; i < 2; i++) {
      const reopened = openDatabase(file)
      expect(Object.values(switches(reopened))).toEqual(['null', 'null', 'null', 'null'])
      reopened.close()
    }
  })
})
