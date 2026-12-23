import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { databaseFiles, databaseVersions, readUserVersion, SNAPSHOT_FILE, snapshotDatabases } from './data.ts'

let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'updater-data-'))
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

function makeDb(path: string, version: number, rows = 0) {
  mkdirSync(join(path, '..'), { recursive: true })
  const db = new DatabaseSync(path)
  db.exec('CREATE TABLE IF NOT EXISTS t (v TEXT)')
  db.exec('BEGIN')
  const insert = db.prepare('INSERT INTO t VALUES (?)')
  for (let i = 0; i < rows; i++) insert.run(`row ${i}`)
  db.exec('COMMIT')
  db.exec(`PRAGMA user_version = ${version}`)
  return db
}

describe('数据目录里的库', () => {
  it('工作台的库和插件目录下两层以内的库都算，隐藏目录不算', () => {
    makeDb(join(dir, 'console.db'), 3).close()
    makeDb(join(dir, 'data', 'styles', 'styles.db'), 2).close()
    makeDb(join(dir, 'data', 'styles', 'effects', 'effect-library.db'), 1).close()
    makeDb(join(dir, 'data', 'styles', 'library', '.git', 'x.db'), 1).close()
    expect(databaseFiles(dir)).toEqual(['console.db', 'data/styles/styles.db', 'data/styles/effects/effect-library.db'])
    expect(databaseVersions(dir)['data/styles/effects/effect-library.db']).toBe(1)
  })
})

describe('换版前的快照', () => {
  it('每个库在线备份一份、记下版本；开着写的库也能拿到一致的一份，原库不动', async () => {
    const open = makeDb(join(dir, 'console.db'), 7, 50)
    makeDb(join(dir, 'data', 'assets', 'assets.db'), 4, 3).close()
    const before = readFileSync(join(dir, 'console.db'))
    const target = join(dir, 'backups', 'update-x')
    const snapshot = await snapshotDatabases({ dataDir: dir, target, now: () => 1 })
    open.close()
    expect(snapshot.databases).toEqual({ 'console.db': 7, 'data/assets/assets.db': 4 })
    expect(readdirSync(target).sort()).toEqual(['console.db', 'data', SNAPSHOT_FILE].sort())
    expect(readUserVersion(join(target, 'console.db'))).toBe(7)
    const copy = new DatabaseSync(join(target, 'console.db'), { readOnly: true })
    expect((copy.prepare('SELECT count(*) AS n FROM t').get() as { n: number }).n).toBe(50)
    copy.close()
    expect(JSON.parse(readFileSync(join(target, SNAPSHOT_FILE), 'utf8')).databases['console.db']).toBe(7)
    expect(readFileSync(join(dir, 'console.db'))).toEqual(before)
  })
})
