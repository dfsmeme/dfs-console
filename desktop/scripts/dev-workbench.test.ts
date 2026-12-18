import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { snapshotDatabases } from '@dfs/updater/data'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { DevelopmentBuild } from './dev-sync.ts'
import { environment, instanceOf, onlyWeb, pruneBuilds, recoverData, workbench } from './dev-workbench.ts'

let root: string
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'dev-host-'))
})
afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(root, { recursive: true, force: true })
})

function fixture(sequence: number, fail = false): DevelopmentBuild {
  const dir = join(root, String(sequence).repeat(64), 'app')
  const dist = join(dir, 'console', 'dist-personal')
  mkdirSync(dist, { recursive: true })
  writeFileSync(join(dir, '..', 'index.json'), '[]')
  const main = fail
    ? `
      const db = new (require('node:sqlite').DatabaseSync)(process.env.DFS_CONSOLE_HOME + '/console.db')
      db.exec('PRAGMA user_version=20')
      db.close()
      process.exit(1)
    `
    : `
      const server = require('node:http').createServer((req, res) => {
        res.writeHead(req.url === '/pair' ? 200 : 401)
        res.end()
      })
      server.listen(Number(process.env.PORT), '127.0.0.1', () => {
        process.send({ type: 'ready', build: 'ui', version: process.env.DFS_CONSOLE_DEV_VERSION })
      })
      process.on('message', ({ id, version }) => process.send({ id, version }))
      process.on('disconnect', () => server.close())
    `
  writeFileSync(join(dist, 'server.js'), main)
  return { dir, sequence, version: `dev.${sequence}.abcdef123456`, changed: ['console/dist-personal/server.js'] }
}

function database(version?: number) {
  const db = new DatabaseSync(join(root, 'data', 'console.db'))
  try {
    if (version !== undefined) db.exec(`PRAGMA user_version=${version}`)
    return db.prepare('PRAGMA user_version').get()?.user_version
  } finally {
    db.close()
  }
}

it('isolates login paths, data, projects and package settings and never falls back to the regular port', async () => {
  vi.stubEnv('DFS_CONSOLE_TEST_CODEX_HOME', 'personal')
  vi.stubEnv('DFS_CONSOLE_SERVICE', '1')
  vi.stubEnv('OPENAI_API_KEY', 'not-a-key')
  const instance = await instanceOf(root, 'test')
  expect(await instanceOf(root)).toEqual(instance)
  expect(instance.port).not.toBe(9010)
  expect(instance.name).toBe('[DEV] test')
  const env: NodeJS.ProcessEnv = environment(instance, 'dev.1', false)
  for (const key of ['HOME', 'USERPROFILE', 'LOCALAPPDATA', 'APPDATA', 'DFS_CONSOLE_HOME', 'DFS_CONSOLE_PROJECTS_DIR'])
    expect(env[key]).toContain(root)
  expect(env.DFS_CONSOLE_TAILSCALE).toBe('off')
  for (const key of ['DFS_CONSOLE_SERVICE', 'OPENAI_API_KEY', 'DFS_CONSOLE_TEST_CODEX_HOME'])
    expect(env[key]).toBeUndefined()
  writeFileSync(join(root, 'instance.json'), JSON.stringify({ ...instance, port: 9010 }))
  await expect(instanceOf(root)).rejects.toThrow(/Invalid/)
})

it('leaves a single server running for UI changes, restores the database after a failed boot and accepts a retry', async () => {
  const instance = await instanceOf(root, 'test')
  const first = fixture(1)
  const ui = { ...fixture(2), changed: ['console/dist/assets/a.js', 'console/dist/index.html'] }
  const failed = fixture(3, true)
  const last = fixture(4)
  expect(onlyWeb(ui)).toBe(true)
  expect(onlyWeb({ ...ui, changed: ['plugins/editor/dist/index.html'] })).toBe(false)
  const server = await workbench(instance, first)
  try {
    database(1)
    const old = server.pid()
    await server.activate(ui, first)
    expect(server.pid()).toBe(old)
    await expect(server.activate(failed, ui)).rejects.toThrow(/exited/)
    expect(database()).toBe(1)
    expect(server.alive()).toBe(true)
    const undo = await server.activate(last, ui)
    database(3)
    await undo()
    expect(database()).toBe(1)
    await server.activate(last, ui)
    await server.commit()
    expect(server.dir()).toBe(last.dir)
    expect(existsSync(join(root, 'rollback'))).toBe(false)
    pruneBuilds(root, [last.dir, ui.dir])
    expect(existsSync(first.dir)).toBe(false)
    expect(existsSync(ui.dir)).toBe(true)
    expect(existsSync(last.dir)).toBe(true)
  } finally {
    await server.finish()
  }
}, 30000)

it.each([true, false])(
  'uses the committed pointer to recover an interrupted activation (committed %s)',
  async (committed) => {
    await instanceOf(root, 'test')
    const old = fixture(1)
    const next = fixture(2)
    database(1)
    await snapshotDatabases({ dataDir: join(root, 'data'), target: join(root, 'rollback') })
    writeFileSync(join(root, 'candidate'), next.version)
    database(2)
    recoverData(root, committed ? next : old)
    expect(database()).toBe(committed ? 2 : 1)
  },
)

it.runIf(process.platform !== 'win32')(
  'refuses linked runtime directories and linked database parents during recovery',
  async () => {
    symlinkSync(root, join(root, 'data'))
    await expect(instanceOf(root, 'test')).rejects.toThrow(/unlinked/)
    rmSync(join(root, 'data'))
    await instanceOf(root)
    const plugin = join(root, 'data/data/editor')
    mkdirSync(plugin)
    new DatabaseSync(join(plugin, 'test.db')).close()
    await snapshotDatabases({ dataDir: join(root, 'data'), target: join(root, 'rollback') })
    rmSync(plugin, { recursive: true })
    writeFileSync(join(root, 'test.db'), 'unrelated')
    symlinkSync(root, plugin)
    writeFileSync(join(root, 'candidate'), 'new')
    expect(() => recoverData(root, null)).toThrow(/unlinked/)
    expect(readFileSync(join(root, 'test.db'), 'utf8')).toBe('unrelated')
  },
)
