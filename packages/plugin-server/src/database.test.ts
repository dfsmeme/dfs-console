import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { verifiedVersion } from '@dfs/updater/data'
import { pluginDatabases } from '@dfs/updater/formats'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { openPluginDatabase } from './database.ts'

let dir: string
let file: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'dfs-plugin-migration-'))
  file = join(dir, 'library.db')
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

it.each(pluginDatabases)('%s 拒绝过新版本，不切换日志模式也不触发迁移', (id) => {
  const db = new DatabaseSync(file)
  db.exec('CREATE TABLE sentinel (id TEXT); PRAGMA user_version=99')
  db.close()
  const before = readFileSync(file)
  expect(() =>
    openPluginDatabase(file, id, () => {
      throw Error('unexpected')
    }),
  ).toThrow('99')
  expect(readFileSync(file)).toEqual(before)
  expect(readdirSync(dir)).toEqual(['library.db'])
})

it('旧库事务失败保留原有数据和可核验的副本', () => {
  const db = new DatabaseSync(file)
  db.exec(`CREATE TABLE effects (id,version,state,created_at,updated_at,deleted_at);
    CREATE TABLE effect_versions (effect_id,version,at,by,action,changes,state);
    CREATE TABLE effect_drafts (effect_id,kind,base,state,thread,frames,created_at,updated_at);
    INSERT INTO effects (id,state) VALUES ('keep','{"name":"Test","description":"","files":[],"originals":[]}')`)
  db.close()
  expect(() =>
    openPluginDatabase(file, 'effects', (connection) => {
      connection.exec("UPDATE effects SET id='wrong'; PRAGMA user_version=1")
      throw Error('interrupted')
    }),
  ).toThrow('interrupted')
  const backups = join(dir, '.backups')
  const files = readdirSync(backups)
  expect(files).toHaveLength(1)
  for (const path of [file, join(backups, files[0] ?? '')]) {
    expect(verifiedVersion(path)).toBe(0)
    const copy = new DatabaseSync(path, { readOnly: true })
    expect(copy.prepare('SELECT id FROM effects').get()).toEqual({ id: 'keep' })
    copy.close()
  }
})
