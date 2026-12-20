import { once } from 'node:events'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { Worker } from 'node:worker_threads'
import { MIGRATION_PATH, type MigrationProgress } from '@dfs/contracts'
import { readUserVersion, verifiedVersion } from '@dfs/updater/data'
import { pluginFormats } from '@dfs/updater/formats'
import { CONSOLE_FORMAT, PROGRESS, readInventory, rollbackCheck, withInstallSnapshot } from '@dfs/updater/upgrade'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { loadConfig } from './config.ts'
import { SESSION_COOKIE } from './cookies.ts'
import { takeDataLock } from './data-dir-lock.ts'
import { MIGRATIONS, openDatabase, SCHEMA_VERSION } from './db.ts'
import { createDevice } from './devices.ts'
import { openWorkspace, runtimeMigrations } from './migration-start.ts'
import { loadPluginManifests } from './plugins/manifests.ts'
import { freePort } from './plugins/ports.ts'
import { tempDir } from './testing.ts'

let tmp: ReturnType<typeof tempDir>
let main: string
let effects: string
beforeEach(() => {
  tmp = tempDir()
  main = join(tmp.dir, 'console.db')
  effects = join(tmp.dir, pluginFormats.effects.name)
})
afterEach(() => tmp.remove())

function old() {
  const db = openDatabase(main, MIGRATIONS.slice(0, 14))
  db.exec(
    "INSERT INTO settings VALUES('providers.codex.enabled','false',1),('providers.pi.enabled','null',1),('providers.codex.favoriteModels','[1]',2)",
  )
  db.close()
}

function oldEffects() {
  mkdirSync(dirname(effects), { recursive: true })
  const db = new DatabaseSync(effects)
  db.exec(`CREATE TABLE effects(id TEXT PRIMARY KEY, version INTEGER NOT NULL, state TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, deleted_at INTEGER);
    CREATE TABLE effect_versions(effect_id TEXT, version INTEGER, at INTEGER, by TEXT, action TEXT, changes TEXT, state TEXT,PRIMARY KEY(effect_id,version));
    CREATE TABLE effect_drafts(effect_id TEXT PRIMARY KEY,kind TEXT,base INTEGER,state TEXT,thread TEXT,frames INTEGER,created_at INTEGER,updated_at INTEGER);
    INSERT INTO effects VALUES('keep',1,'{"name":"Sample","description":"","files":[],"originals":[]}',3,4,NULL)`)
  db.close()
}

const context = (release = 'new') => {
  const config = loadConfig({ DFS_CONSOLE_HOME: tmp.dir, DFS_CONSOLE_TAILSCALE: 'off' })
  const lock = takeDataLock(tmp.dir, config.port, 'service')
  const plugins = loadPluginManifests([join(process.cwd(), '../plugins')]).plugins
  return { config, lock, release, plugins, runtime: { command: process.execPath, env: {} } }
}
async function start(release = 'new', missingPlugin = false) {
  const ctx = context(release)
  try {
    if (missingPlugin) ctx.plugins = []
    const { opening, ready } = await openWorkspace(ctx, null, () => {}, false)
    if (!opening.ok) throw new Error(opening.message)
    try {
      ready()
    } finally {
      opening.db.close()
    }
  } finally {
    ctx.lock.release()
  }
}

it('新装与正常重开不拍快照，主库格式与安装器一致', async () => {
  expect(SCHEMA_VERSION).toBe(CONSOLE_FORMAT)
  await start()
  await start()
  expect(existsSync(join(tmp.dir, 'backups'))).toBe(false)
  expect(readInventory(tmp.dir)).toMatchObject({ release: 'new', pending: null, databases: { 'console.db': 15 } })
})

it('先拒绝过新、损坏、未知格式的插件，不先写主库', async () => {
  old()
  oldEffects()
  const before = readFileSync(main)
  const db = new DatabaseSync(effects)
  db.exec('PRAGMA user_version=99')
  db.close()
  const bytes = readFileSync(effects)
  await expect(start()).rejects.toThrow('99')
  expect(readFileSync(effects)).toEqual(bytes)
  rmSync(effects)
  const unknown = new DatabaseSync(effects)
  unknown.exec('CREATE TABLE wrong(id)')
  unknown.close()
  await expect(start()).rejects.toThrow()
  writeFileSync(effects, 'corrupt'.repeat(100))
  await expect(start()).rejects.toThrow()
  expect(readFileSync(main)).toEqual(before)
  expect(existsSync(join(tmp.dir, 'backups'))).toBe(false)
})

it('从 main 安装时旧窗口退出不能抢装公开更新，退出失败可直接重试', async () => {
  const quit = async () => {
    await expect(withInstallSnapshot(tmp.dir, 9010, 'public', () => {})).rejects.toThrow()
    throw new Error('quit failed')
  }
  await expect(withInstallSnapshot(tmp.dir, 9010, 'main', () => {}, quit)).rejects.toThrow('quit failed')
  expect(readInventory(tmp.dir)).toBeNull()
  await withInstallSnapshot(tmp.dir, 9010, 'main', () => {})
  expect(readInventory(tmp.dir)?.pending?.to).toBe('main')
})

it('换包前独占快照，中断后继续迁移，已迁的库不能换回，恢复副本仍为旧版本', async () => {
  old()
  oldEffects()
  const lock = takeDataLock(tmp.dir, 9010, 'service')
  try {
    await expect(withInstallSnapshot(tmp.dir, 9010, 'new', () => {})).rejects.toThrow()
  } finally {
    lock.release()
  }
  const snapshot = await withInstallSnapshot(tmp.dir, 9010, 'new', (s) => s)
  expect(rollbackCheck(tmp.dir, snapshot.databases).compatible).toBe(true)
  await expect(start('new', true)).rejects.toThrow(snapshot.dir)
  expect(readUserVersion(main)).toBe(15)
  expect(readUserVersion(effects)).toBe(0)
  expect(rollbackCheck(tmp.dir, snapshot.databases).newer).toContain('console.db')
  await expect(start('old')).rejects.toThrow()
  await start()
  await start()
  expect(existsSync(join(tmp.dir, PROGRESS))).toBe(false)
  expect(readdirSync(join(tmp.dir, 'backups'))).toHaveLength(1)
  expect(verifiedVersion(join(snapshot.dir, 'console.db'))).toBe(14)
  expect(verifiedVersion(join(snapshot.dir, pluginFormats.effects.name))).toBe(0)
  expect(verifiedVersion(effects)).toBe(1)
  const db = new DatabaseSync(effects, { readOnly: true })
  expect(db.prepare('SELECT id FROM effects').get()).toEqual({ id: 'keep' })
  db.close()
  const upgraded = new DatabaseSync(main, { readOnly: true })
  expect(
    upgraded
      .prepare(
        "SELECT value FROM settings WHERE key IN ('providers.codex.enabled','providers.pi.enabled','providers.codex.favoriteModels') ORDER BY key",
      )
      .all()
      .map((row) => row.value),
  ).toEqual(['false', '[1]', 'null'])
  upgraded.close()
  rmSync(effects)
  await expect(start()).rejects.toThrow()
  expect(existsSync(effects)).toBe(false)
}, 20000)

it('备份不可写不换包，已拍的快照损坏不开库', async () => {
  old()
  const dir = join(tmp.dir, 'backups')
  writeFileSync(dir, 'blocked')
  await expect(withInstallSnapshot(tmp.dir, 9010, 'new', () => {})).rejects.toThrow()
  rmSync(dir)
  const snapshot = await withInstallSnapshot(tmp.dir, 9010, 'new', (s) => s)
  writeFileSync(join(snapshot.dir, 'console.db'), 'broken')
  await expect(start()).rejects.toThrow()
  expect(readUserVersion(main)).toBe(14)
})

it('延迟打开同时请求同一库只迁一次，收尾清进度，失败报告对应库', async () => {
  await start()
  oldEffects()
  const events: (MigrationProgress | null)[] = []
  const ctx = context()
  try {
    const run = runtimeMigrations(ctx, (v) => events.push(v))
    const plugin = ctx.plugins.find((p) => p.manifest.id === 'styles')
    if (!plugin) throw Error('styles')
    await Promise.all([run(plugin), run(plugin)])
    expect(events.filter((e) => e?.phase === 'migrate')).toHaveLength(1)
    expect(events.at(-1)).toBe(null)
    expect(verifiedVersion(effects)).toBe(1)
    const db = new DatabaseSync(effects)
    db.exec('PRAGMA user_version=99')
    db.close()
    await expect(run(plugin)).rejects.toThrow('99')
    expect(events.at(-1)).toMatchObject({ phase: 'failed', database: 'effects' })
  } finally {
    ctx.lock.release()
  }
}, 20000)

it('旧安装器记录需要的库缺失时不补建，也不迁主库', async () => {
  old()
  mkdirSync(join(tmp.dir, 'desktop'))
  writeFileSync(
    join(tmp.dir, 'desktop', 'update-install.json'),
    JSON.stringify({
      record: { to: 'new', databases: { 'console.db': 14, [pluginFormats.effects.name]: 0 } },
    }),
  )
  await expect(start()).rejects.toThrow('effect-library.db')
  expect(readUserVersion(main)).toBe(14)
  expect(existsSync(effects)).toBe(false)
})

it('旧程序回退要区分全新空库与已写入数据的零版库', () => {
  old()
  const before = { 'console.db': 14 }
  mkdirSync(dirname(effects), { recursive: true })
  new DatabaseSync(effects).close()
  expect(rollbackCheck(tmp.dir, before).compatible).toBe(true)
  oldEffects()
  expect(rollbackCheck(tmp.dir, before).compatible).toBe(false)
})

it('已安装程序手工覆盖后首次启动只备份一次，旧快照可独立开库', async () => {
  await start('old')
  oldEffects()
  await start()
  await start()
  const root = join(tmp.dir, 'backups')
  const dirs = readdirSync(root)
  expect(dirs).toHaveLength(1)
  const file = join(root, dirs[0] ?? '', pluginFormats.effects.name)
  const db = new DatabaseSync(file, { readOnly: true })
  try {
    expect(db.prepare('SELECT id FROM effects').get()).toEqual({ id: 'keep' })
    expect(verifiedVersion(file)).toBe(0)
  } finally {
    db.close()
  }
}, 20000)

it('启动阶段只向已连接设备提供只读进度，重新打开读取最新阶段', async () => {
  const db = openDatabase(main)
  const { token } = createDevice(db, 'test')
  db.close()
  const port = await freePort()
  const worker = new Worker(new URL('./migration-listener.ts', import.meta.url), {
    workerData: { home: tmp.dir, port, host: '127.0.0.1', isolated: true },
  })
  try {
    await once(worker, 'message')
    const url = `http://127.0.0.1:${port}${MIGRATION_PATH}`
    const headers = { cookie: `${SESSION_COOKIE}=${token}` }
    const status: MigrationProgress = { phase: 'backup', database: 'console', done: 0, total: 4 }
    writeFileSync(join(tmp.dir, PROGRESS), JSON.stringify({ value: status }))
    expect((await fetch(url)).status).toBe(503)
    expect((await fetch(url, { headers, method: 'POST' })).status).toBe(503)
    expect(await (await fetch(url, { headers })).json()).toEqual(status)
    status.phase = 'migrate'
    status.done = 1
    writeFileSync(join(tmp.dir, PROGRESS), JSON.stringify({ value: status }))
    const page = await fetch(new URL('/', url), {
      headers: { ...headers, accept: 'text/html', 'accept-language': 'en' },
    })
    expect(await page.text()).toContain('1 of 4 steps complete')
    expect(await (await fetch(url, { headers })).json()).toEqual(status)
  } finally {
    await worker.terminate()
  }
}, 15000)

it('新装时的空白文件与已登记库被替换成空文件分开判断', async () => {
  old()
  mkdirSync(dirname(effects), { recursive: true })
  new DatabaseSync(effects).close()
  await withInstallSnapshot(tmp.dir, 9010, 'new', () => {})
  await start()
  expect(verifiedVersion(effects)).toBe(1)
  writeFileSync(effects, '')
  await expect(start()).rejects.toThrow()
  expect(readFileSync(effects)).toHaveLength(0)
}, 20000)

it('特效库的旧记录不可读时，主库和特效库都不落新版本', async () => {
  old()
  oldEffects()
  const db = new DatabaseSync(effects)
  db.exec("UPDATE effects SET state='{}'")
  db.close()
  const before = readFileSync(effects)
  await expect(start()).rejects.toThrow('effect-library.db')
  expect(readFileSync(effects)).toEqual(before)
  expect(readUserVersion(main)).toBe(14)
})
