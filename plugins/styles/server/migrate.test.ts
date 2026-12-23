import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { STYLE_LOOK, StyleBrief } from '@dfs/contracts'
import { afterEach, describe, expect, it } from 'vitest'
import { Blobs } from './blobs.ts'
import { DB_FILE, OLD_DB_FILE, openDatabase } from './db.ts'
import { Library } from './library.ts'
import { MIGRATED_KEY, migrate, OLD_COVERS_DIR, OLD_SHOT_CAPTION, OLD_SHOT_SECTION } from './migrate.ts'
import { JPEG, PNG, tempDir, writeLegacyStyle } from './testing.ts'

let temp: ReturnType<typeof tempDir> | null = null

afterEach(() => {
  temp?.cleanup()
  temp = null
})

const OLD_SCHEMA = `
CREATE TABLE prompts (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, prompt TEXT NOT NULL, brand INTEGER NOT NULL DEFAULT 0, cover TEXT,
  shots TEXT NOT NULL DEFAULT '[]', version INTEGER NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`
const A = 'sty_01M8SPMJK9KNY0ASCG9XMC0NK2'
const B = 'sty_01M8W3NENFAK5BC88JVX9NKY65'
const C = 'sty_01M8W3NENFAK5BC88JVX9NKY66'
const OLD_NAME = '琥珀终端'.repeat(20)

function snapshot(dir: string): Record<string, string> {
  return Object.fromEntries(
    readdirSync(dir, { recursive: true, encoding: 'utf8' })
      .filter(
        (file) => !file.startsWith(DB_FILE) && !file.startsWith('blobs') && statSync(path.join(dir, file)).isFile(),
      )
      .sort()
      .map((file) => [file, readFileSync(path.join(dir, file)).toString('base64')]),
  )
}

function writeOldLibrary(dir: string) {
  const covers = path.join(dir, OLD_COVERS_DIR)
  mkdirSync(covers, { recursive: true })
  writeFileSync(path.join(covers, `${B}-3-aaaaaaaa.png`), PNG)
  writeFileSync(path.join(covers, `${B}-shot-11111111.jpg`), JPEG)
  writeFileSync(path.join(covers, `${B}-shot-22222222.png`), PNG)
  const old = new DatabaseSync(path.join(dir, OLD_DB_FILE))
  old.exec(OLD_SCHEMA)
  const insert = old.prepare(
    'INSERT INTO prompts (id, name, prompt, brand, cover, shots, version, created_at, updated_at, deleted_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
  )
  insert.run(A, OLD_NAME, '深底，琥珀色的字。', 0, null, '[]', 2, 1, 2, null)
  insert.run(
    B,
    'DFS 暗底卡片',
    '暗底卡片。',
    1,
    `${B}-3-aaaaaaaa.png`,
    JSON.stringify([`${B}-shot-11111111.jpg`, `${B}-shot-missing.jpg`, `${B}-shot-22222222.png`]),
    6,
    3,
    4,
    null,
  )
  insert.run(C, '删掉的', '删了。', 0, null, '[]', 3, 5, 6, 7)
  old.close()
}

function start(dir: string) {
  const db = openDatabase(path.join(dir, DB_FILE))
  const library = new Library({ db, blobs: new Blobs(dir) })
  try {
    const migrated = migrate(db, library, dir)
    return { migrated, list: library.list(), b: library.detail(B), c: library.detail(C), library }
  } finally {
    db.close()
  }
}

describe('旧的提示词库变成新的风格库', () => {
  it('提示词成了长相，参考截图成了挂在设计镜头上的示例；ID、名字、封面、品牌标记、版本不变，删了的照样删着', () => {
    temp = tempDir()
    writeOldLibrary(temp.dir)
    const { migrated, list, b, c } = start(temp.dir)
    expect(migrated).toEqual({ source: 'prompts', added: 3 })
    expect(list.map((item) => item.id)).toEqual([B, A])
    for (const item of list) expect(StyleBrief.safeParse(item).success).toBe(true)
    expect(list.find((item) => item.id === A)).toMatchObject({
      name: OLD_NAME,
      look: '深底，琥珀色的字。',
      brand: false,
    })
    expect(b).toMatchObject({
      name: 'DFS 暗底卡片',
      brand: true,
      cover: true,
      version: 6,
      sectionExamples: { design: 2 },
    })
    expect(b?.sections).toEqual({ [STYLE_LOOK]: '暗底卡片。' })
    expect(
      b?.examples.map(({ kind, source, name, caption, section }) => ({ kind, source, name, caption, section })),
    ).toEqual([
      { kind: 'image', source: 'added', name: '参考截图 1.jpg', caption: OLD_SHOT_CAPTION, section: OLD_SHOT_SECTION },
      { kind: 'image', source: 'added', name: '参考截图 3.png', caption: OLD_SHOT_CAPTION, section: OLD_SHOT_SECTION },
    ])
    expect(c).toMatchObject({ deleted: true, look: '删了。' })
  })

  it('只做一次，旧库和旧的封面、截图一个字节都不动', () => {
    temp = tempDir()
    writeOldLibrary(temp.dir)
    const before = snapshot(temp.dir)
    const first = start(temp.dir)
    const second = start(temp.dir)
    expect(second.migrated).toBeNull()
    expect(second.list).toEqual(first.list)
    expect(snapshot(temp.dir)).toEqual(before)
  })

  it('封面和示例的文件从新库读得到', () => {
    temp = tempDir()
    writeOldLibrary(temp.dir)
    const db = openDatabase(path.join(temp.dir, DB_FILE))
    const library = new Library({ db, blobs: new Blobs(temp.dir) })
    migrate(db, library, temp.dir)
    const cover = library.cover(B)
    expect(cover?.type).toBe('image/png')
    expect(library.blobs.read(cover?.hash ?? '')?.equals(PNG)).toBe(true)
    const example = library.detail(B)?.examples[0]
    expect(library.blobs.read(library.example(B, example?.id ?? '')?.hash ?? '')?.equals(JPEG)).toBe(true)
    db.close()
  })

  it('旧库读不出来时新库什么都不写，下次重来', () => {
    temp = tempDir()
    writeFileSync(path.join(temp.dir, OLD_DB_FILE), 'not a database')
    expect(() => start(temp?.dir ?? '')).toThrow()
    const db = openDatabase(path.join(temp.dir, DB_FILE))
    expect(db.prepare('SELECT * FROM meta WHERE key = ?').get(MIGRATED_KEY)).toBeUndefined()
    expect(db.prepare('SELECT COUNT(*) AS n FROM styles').get()).toEqual({ n: 0 })
    db.close()
  })

  it('新库里已经有同一个 ID 的不再写一遍', () => {
    temp = tempDir()
    writeOldLibrary(temp.dir)
    const db = openDatabase(path.join(temp.dir, DB_FILE))
    const library = new Library({ db, blobs: new Blobs(temp.dir) })
    library.add({ id: A, name: '已经有了', brand: false, sections: {}, cover: null, materials: [], examples: [] })
    expect(migrate(db, library, temp.dir)).toEqual({ source: 'prompts', added: 2 })
    expect(library.detail(A)?.name).toBe('已经有了')
    db.close()
  })
})

describe('没有提示词库时从更早的旧库变', () => {
  it('每种风格变成一条，只写长相，只做一次，旧库不动', () => {
    temp = tempDir()
    const legacy = path.join(temp.dir, 'library')
    writeLegacyStyle(legacy, 'dark', { 'style.json': JSON.stringify({ name: '深底', description: '深底' }) })
    writeLegacyStyle(legacy, 'odd', { 'style.json': '{' })
    const before = snapshot(temp.dir)
    const first = start(temp.dir)
    expect(first.migrated).toEqual({ source: 'legacy', added: 1 })
    expect(first.list).toMatchObject([{ name: '深底', look: '照「深底」这种风格定画面长什么样。\n深底。' }])
    expect(start(temp.dir).migrated).toBeNull()
    expect(snapshot(temp.dir)).toEqual(before)
  })

  it('什么都没有时是空的', () => {
    temp = tempDir()
    expect(start(temp.dir)).toMatchObject({ migrated: { source: 'legacy', added: 0 }, list: [] })
  })
})

const SCHEMA_0084 = `
CREATE TABLE styles (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, brand INTEGER NOT NULL DEFAULT 0, cover TEXT, cover_type TEXT,
  version INTEGER NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, deleted_at INTEGER
);
CREATE TABLE sections (style_id TEXT NOT NULL, section TEXT NOT NULL, text TEXT NOT NULL, PRIMARY KEY (style_id, section));
CREATE TABLE materials (
  style_id TEXT NOT NULL, path TEXT NOT NULL, blob TEXT NOT NULL, size INTEGER NOT NULL, kind TEXT NOT NULL,
  PRIMARY KEY (style_id, path)
);
CREATE TABLE examples (
  style_id TEXT NOT NULL, id TEXT NOT NULL, position INTEGER NOT NULL, kind TEXT NOT NULL, source TEXT NOT NULL,
  name TEXT NOT NULL, blob TEXT NOT NULL, size INTEGER NOT NULL, caption TEXT NOT NULL DEFAULT '', section TEXT,
  PRIMARY KEY (style_id, id)
);
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
PRAGMA user_version = 1;
`
const HASH = 'a'.repeat(64)

function write0084Library(dir: string) {
  const db = new DatabaseSync(path.join(dir, DB_FILE))
  db.exec(SCHEMA_0084)
  db.prepare('INSERT INTO styles VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(A, '深色粒子风', 1, null, null, 4, 1, 9, null)
  db.prepare('INSERT INTO styles VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(C, '删掉的', 0, null, null, 2, 1, 5, 6)
  db.prepare('INSERT INTO sections VALUES (?, ?, ?)').run(A, STYLE_LOOK, '深底。')
  db.prepare('INSERT INTO materials VALUES (?, ?, ?, ?, ?)').run(A, '00_索引.md', HASH, 3, 'markdown')
  db.prepare('INSERT INTO examples VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
    A,
    'ex_00000001',
    0,
    'image',
    'added',
    '截图.png',
    HASH,
    3,
    '说明',
    STYLE_LOOK,
  )
  db.prepare('INSERT INTO meta VALUES (?, ?)').run(MIGRATED_KEY, 'prompts 1')
  db.close()
}

function rows(file: string, columns?: readonly string[][]) {
  const db = new DatabaseSync(file, { readOnly: true })
  try {
    return ['styles', 'sections', 'materials', 'examples', 'meta'].map((table, at) => {
      const kept = columns?.[at]
      return db
        .prepare(`SELECT * FROM ${table} ORDER BY rowid`)
        .all()
        .map((row) => (kept ? Object.fromEntries(Object.entries(row).filter(([key]) => kept.includes(key))) : row))
    })
  } finally {
    db.close()
  }
}

function columnsOf(file: string) {
  const db = new DatabaseSync(file, { readOnly: true })
  try {
    return ['styles', 'sections', 'materials', 'examples', 'meta'].map((table) =>
      (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((column) => column.name),
    )
  } finally {
    db.close()
  }
}

describe('已有的风格补上第一版', () => {
  it('0084 的库加上历史的表，每条补一版（照现在的版本号，记成原有内容）；再开不重复补；原来的行不动', () => {
    temp = tempDir()
    write0084Library(temp.dir)
    const file = path.join(temp.dir, DB_FILE)
    const before = rows(file)
    const columns = columnsOf(file)
    const open = () => {
      const db = openDatabase(file)
      const library = new Library({ db, blobs: new Blobs(temp?.dir ?? '') })
      return { db, library }
    }
    const first = open()
    expect(migrate(first.db, first.library, temp.dir)).toBeNull()
    expect(first.library.startHistory()).toBe(2)
    expect(first.library.history(A)).toMatchObject([{ version: 4, action: 'start', by: 'owner', at: 9, changes: {} }])
    expect(first.library.version(A, 4)).toMatchObject({
      name: '深色粒子风',
      brand: true,
      sections: { [STYLE_LOOK]: '深底。' },
      examples: [{ id: 'ex_00000001', caption: '说明', section: STYLE_LOOK }],
      materials: { files: 1, bytes: 3 },
    })
    expect(first.library.history(C)?.map((entry) => entry.version)).toEqual([2])
    first.db.close()
    expect(rows(file, columns)).toEqual(before)
    const second = open()
    expect(second.library.startHistory()).toBe(0)
    expect(second.library.history(A)).toHaveLength(1)
    const changed = second.library.update(A, { sections: { [STYLE_LOOK]: '浅底。' } }, 4)
    expect(changed).toMatchObject({ ok: true, style: { version: 5 } })
    expect(second.library.history(A)?.map((entry) => [entry.version, entry.action])).toEqual([
      [5, 'edit'],
      [4, 'start'],
    ])
    second.db.close()
  })

  it('补不成时整个回退，库照旧；改的时候再补', () => {
    temp = tempDir()
    write0084Library(temp.dir)
    const file = path.join(temp.dir, DB_FILE)
    const db = openDatabase(file)
    const library = new Library({ db, blobs: new Blobs(temp.dir) })
    db.exec(
      "CREATE TRIGGER no_versions BEFORE INSERT ON versions WHEN NEW.style_id = 'sty_01M8W3NENFAK5BC88JVX9NKY66' BEGIN SELECT RAISE(ABORT, 'disk full'); END",
    )
    expect(() => library.startHistory()).toThrow('disk full')
    expect(db.prepare('SELECT COUNT(*) AS n FROM versions').get()).toEqual({ n: 0 })
    expect(library.detail(A)).toMatchObject({ version: 4, look: '深底。' })
    expect(library.update(A, { name: '深色粒子风 v1' }, 4)).toMatchObject({ ok: true, style: { version: 5 } })
    expect(library.history(A)?.map((entry) => entry.version)).toEqual([5, 4])
    db.close()
  })

  it('从提示词库变来的每条都带第一版', () => {
    temp = tempDir()
    writeOldLibrary(temp.dir)
    const db = openDatabase(path.join(temp.dir, DB_FILE))
    const library = new Library({ db, blobs: new Blobs(temp.dir) })
    migrate(db, library, temp.dir)
    expect(library.startHistory()).toBe(0)
    expect(library.history(B)).toMatchObject([{ version: 6, action: 'start' }])
    db.close()
  })
})
