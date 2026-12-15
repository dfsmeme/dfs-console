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
