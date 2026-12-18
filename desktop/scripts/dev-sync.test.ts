import { randomBytes } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { setImmediate } from 'node:timers/promises'
import * as sharedFolder from '@dfs/updater/file-fetch'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import * as devFiles from './dev-files.ts'
import { CLIENT_FILES, parseIndex, sha256, validPath } from './dev-files.ts'
import { publishDevelopment } from './dev-source.ts'
import { openDevelopment } from './dev-sync.ts'

let base: string
let root: string
let state: string
let source: string
let dir: string
let sync: ReturnType<typeof openDevelopment>
const target = 'client'
const asset = 'ui/app.js'

function publish(paths = CLIENT_FILES) {
  return publishDevelopment({ dir, state, source, target, platform: 'client', paths })
}

function open() {
  const { publicKey } = publish()
  sync = openDevelopment({ root, target, source, publicKey })
  return publicKey
}

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'dev-sync-'))
  root = join(base, 'instance')
  state = join(base, 'private')
  source = join(base, 'share')
  dir = join(base, 'shell')
  mkdirSync(join(dir, 'ui'), { recursive: true })
  for (const path of CLIENT_FILES) writeFileSync(join(dir, path), path)
})

afterEach(() => {
  vi.restoreAllMocks()
  sync?.stop()
  rmSync(base, { recursive: true, force: true })
})

it('requires explicit enrollment outside existing directories, pins source, target and canonical key', () => {
  expect(() => openDevelopment({ root, target })).toThrow()
  expect(() => openDevelopment({ root: dir, target, source, publicKey: randomBytes(32).toString('base64') })).toThrow()
  expect(() => openDevelopment({ root, target, source, publicKey: 'abc' })).toThrow()
  expect(existsSync(root)).toBe(false)
  const publicKey = open()
  expect(() => openDevelopment({ root, target })).toThrow(/in use/)
  sync.stop()
  expect(() => openDevelopment({ root, target: 'server' })).toThrow(/changed/)
  expect(() => openDevelopment({ root, target, source: dir })).toThrow(/changed/)
  expect(() => openDevelopment({ root, target, publicKey: publicKey.slice(0, -1) })).toThrow(/changed/)
  expect(() => openDevelopment({ root: join(source, 'instance'), target, source, publicKey })).toThrow(/Separate/)
})

it('uses only the three UI files and revalidates the complete committed tree offline', async () => {
  writeFileSync(join(dir, 'main.cjs'), 'unpublished')
  open()
  expect(sync.current()).toBeNull()
  const activate = vi.fn(async () => {})
  const build = await sync.sync(activate)
  expect(build.changed).toEqual([...CLIENT_FILES].sort())
  expect(readdirSync(build.dir)).toEqual(['ui'])
  expect(existsSync(join(source, sha256('unpublished')))).toBe(false)
  expect(() => publish(['main.cjs'])).toThrow(/Unexpected/)
  expect(publish().sequence).toBe(1)
  expect(await sync.sync(activate)).toEqual({ ...build, changed: [] })
  expect(activate).toHaveBeenCalledTimes(1)
  sync.stop()
  renameSync(source, join(base, 'offline'))
  sync = openDevelopment({ root, target })
  expect(sync.current()?.version).toBe(build.version)
  writeFileSync(join(build.dir, asset), 'modified')
  expect(() => sync.current()).toThrow(/damaged/)
  writeFileSync(join(build.dir, asset), asset)
  writeFileSync(join(build.dir, 'extra'), 'extra')
  expect(() => sync.current()).toThrow(/Unexpected/)
})

it('copies unchanged files locally and leaves the original tree intact on load failure', async () => {
  open()
  const old = await sync.sync(async () => {})
  writeFileSync(join(dir, asset), 'new')
  publish()
  rmSync(join(source, sha256(CLIENT_FILES[0])))
  await expect(
    sync.sync(async (next, previous) => {
      expect(previous?.version).toBe(old.version)
      expect(next.changed).toEqual([asset])
      expect(readFileSync(join(next.dir, asset), 'utf8')).toBe('new')
      throw new Error('load failed')
    }),
  ).rejects.toThrow('load failed')
  expect(sync.current()?.version).toBe(old.version)
  expect(readFileSync(join(old.dir, asset), 'utf8')).toBe(asset)
  expect((await sync.sync(async () => {})).sequence).toBe(2)
})

it('undoes successful activation if the atomic pointer switch fails, including after reopening', async () => {
  open()
  const old = await sync.sync(async () => {})
  writeFileSync(join(dir, asset), 'next')
  publish()
  const undo = vi.fn(async () => {})
  await expect(
    sync.sync(async () => {
      vi.spyOn(devFiles, 'atomicWrite').mockImplementationOnce(() => {
        throw new Error('disk full')
      })
      return undo
    }),
  ).rejects.toThrow('disk full')
  expect(undo).toHaveBeenCalledOnce()
  sync.stop()
  sync = openDevelopment({ root, target })
  expect(sync.current()?.version).toBe(old.version)
  expect((await sync.sync(async () => {})).sequence).toBe(2)
})

it('defers stop during activation, rejects re-entry, and allows restart after settling', async () => {
  open()
  await sync.sync(async () => {
    await expect(sync.sync(async () => {})).rejects.toThrow(/in progress/)
    sync.stop()
    expect(() => openDevelopment({ root, target })).toThrow(/in use/)
  })
  await expect(sync.sync(async () => {})).rejects.toThrow()
  sync = openDevelopment({ root, target })
  expect(sync.current()?.sequence).toBe(1)
})

it('refuses other signers, content tampering, replay after failure, and same sequence substitution', async () => {
  open()
  const feed = join(source, 'client.json')
  const v1 = readFileSync(feed)
  await sync.sync(async () => {})
  writeFileSync(join(dir, asset), 'next')
  publish()
  const v2 = readFileSync(feed)
  const dest = join(source, sha256('next'))
  writeFileSync(dest, 'evil')
  const activate = vi.fn(async () => {})
  await expect(sync.sync(activate)).rejects.toThrow()
  sync.stop()
  sync = openDevelopment({ root, target })
  writeFileSync(feed, v1)
  await expect(sync.sync(activate)).rejects.toMatchObject({ kind: 'rollback' })
  writeFileSync(join(state, 'sequence'), '1')
  writeFileSync(join(dir, asset), 'different')
  publish()
  await expect(sync.sync(activate)).rejects.toMatchObject({ kind: 'rollback' })
  const other = publishDevelopment({
    dir,
    state: join(base, 'other-key'),
    source: join(base, 'other'),
    target,
    platform: 'client',
    paths: CLIENT_FILES,
  })
  writeFileSync(feed, readFileSync(join(other.source, 'client.json')))
  await expect(sync.sync(activate)).rejects.toMatchObject({ kind: 'bad-signature' })
  expect(sync.current()?.sequence).toBe(1)
  expect(activate).not.toHaveBeenCalled()
  writeFileSync(feed, v2)
  writeFileSync(dest, 'next')
  expect((await sync.sync(activate)).sequence).toBe(2)
})

it('resumes a stopped file after reopening and never invokes activation after cancellation', async () => {
  open()
  await sync.sync(async () => {})
  const bytes = randomBytes(8 * 1024 * 1024)
  writeFileSync(join(dir, asset), bytes)
  publish()
  const file = join(root, 'download', `${sha256(bytes)}.part`)
  const activate = vi.fn(async () => {})
  const pending = sync.sync(activate)
  const deadline = Date.now() + 4000
  while ((!existsSync(file) || !readFileSync(file).length) && Date.now() < deadline) await setImmediate()
  sync.stop()
  await expect(pending).rejects.toThrow()
  expect(activate).not.toHaveBeenCalled()
  const offset = readFileSync(file).length
  expect(offset).toBeGreaterThan(0)
  expect(offset).toBeLessThan(bytes.length)
  const fetch = vi.spyOn(sharedFolder, 'fileFetch')
  sync = openDevelopment({ root, target })
  const result = await sync.sync(activate)
  expect(fetch.mock.calls.at(-1)?.[1].headers.Range).toBe(`bytes=${offset}-`)
  expect(sha256(readFileSync(join(result.dir, asset)))).toBe(sha256(bytes))
})

it('rejects dangerous names, aliases, extra client entries and incomplete builds', () => {
  for (const bad of [
    '/etc/file',
    '../file',
    '\\\\host\\file',
    'C:/file',
    'file:stream',
    'd//a',
    'com1.txt',
    'LPT²',
    'folder./a',
    'old /x',
    'a/./z',
    'a\\b',
    'a\0b',
  ])
    expect(validPath(bad)).toBe(false)
  const list = CLIENT_FILES.map((path) => ({ path, size: 1, executable: false, sha256: sha256('ok') }))
  const parse = (paths: typeof list) => parseIndex(Buffer.from(JSON.stringify(paths)), target)
  expect(() => parse(list.slice(1))).toThrow(/Missing/)
  expect(() => parse([...list, { ...list[0], path: 'main.cjs' }])).toThrow()
  expect(() => parse([...list, list[0]])).toThrow(/Unexpected/)
  const aliases = ['console/dist/app.js', 'console/dist/App.js'].map((path) => ({ ...list[0], path }))
  expect(() => parseIndex(Buffer.from(JSON.stringify(aliases)), 'server')).toThrow(/Unexpected/)
  for (const path of [
    'console/server/main.ts',
    'projects/movie.mp4',
    'console/dist/.env',
    'plugins/editor/agent/key.pem',
    'node_modules/test/secrets/key',
  ]) {
    expect(devFiles.allowedDevelopmentFile('server', path)).toBe(false)
  }
})

it.runIf(process.platform !== 'win32')('rejects links at either end of a transfer', async () => {
  open()
  const file = join(source, sha256(asset))
  rmSync(file)
  symlinkSync(join(dir, asset), file)
  await expect(sync.sync(async () => {})).rejects.toThrow(/unlinked/)
  rmSync(file)
  writeFileSync(file, asset)
  const stage = join(root, readdirSync(root).find((f) => f.length === 64) as string, 'app', 'ui')
  rmSync(stage, { recursive: true, force: true })
  mkdirSync(dirname(stage), { recursive: true })
  symlinkSync(base, stage)
  await expect(sync.sync(async () => {})).rejects.toThrow(/unlinked/)
  expect(existsSync(join(base, 'app.js'))).toBe(false)
})

it('checks the server platform and only fetches changed dependencies, reporting deletions too', async () => {
  const dependency = 'node_modules/example/index.js'
  const paths = [
    'console/dist-personal/server.js',
    'console/dist/index.html',
    'console/web/index.html',
    'node_modules/@dfs/ui/theme.css',
    'console/package.json',
    'package.json',
    dependency,
    'console/dist/old.js',
  ]
  for (const path of paths) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), path)
  }
  const publishServer = (platform: string) =>
    publishDevelopment({ dir, state, source, target: 'server', paths, platform })
  const platform = devFiles.platformOf('server')
  if (!['server-linux-x64', 'server-win32-x64'].includes(platform)) return
  const other = platform === 'server-win32-x64' ? 'server-linux-x64' : 'server-win32-x64'
  const { publicKey } = publishServer(other)
  sync = openDevelopment({ root, target: 'server', source, publicKey })
  renameSync(join(source, `${other}.json`), join(source, `${platform}.json`))
  await expect(sync.sync(async () => {})).rejects.toThrow(/platform/)
  publishServer(platform)
  await sync.sync(async () => {})
  const removed = paths.pop() as string
  writeFileSync(join(dir, dependency), 'v2')
  publishServer(platform)
  rmSync(join(source, sha256('console/dist-personal/server.js')))
  const next = await sync.sync(async () => {})
  expect(next.changed).toEqual([removed, dependency])
  expect(readFileSync(join(next.dir, dependency), 'utf8')).toBe('v2')
  expect(existsSync(join(next.dir, removed))).toBe(false)
})
