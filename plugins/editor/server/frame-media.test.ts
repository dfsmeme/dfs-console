import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { EngineProject } from '@dfs/contracts'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ServerEvent } from '../shared/api.ts'
import type { Encoder } from './compression/encoders.ts'
import { type FrameMedia, frameStaticPath, isFrameFilePath, openFrameMedia } from './frame-media.ts'
import { FRAME_MEDIA_GUARD } from './frame-media-guard.ts'
import { serveSandbox } from './hyperframes.ts'
import { GUARD_SCRIPT } from './hyperframes-page.ts'
import { SandboxPasses } from './sandbox.ts'
import { EditorSettingsStore, loadSettingDeclarations } from './settings.ts'

const PROJECT: EngineProject = { engine: 'hyperframes', dir: 'hf' }
const GRANT = 'grant-from-console-01'
const ORIGINAL = 'x'.repeat(1000)
let root: string
let media: FrameMedia | null
let server: Server | null
let events: ServerEvent[]

const encode: Encoder = async (job) => {
  writeFileSync(job.out, 'small')
  return { ok: true }
}

function write(rel: string, text = ORIGINAL) {
  const file = path.join(root, 'hf', rel)
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, text)
}

beforeEach(() => {
  root = realpathSync(mkdtempSync(path.join(tmpdir(), 'editor-frame-media-')))
  vi.stubEnv('DFS_PLUGIN_CACHE_DIR', path.join(root, 'cache'))
  events = []
  media = null
  server = null
})

afterEach(async () => {
  server?.closeAllConnections()
  server?.close()
  await media?.close()
  vi.unstubAllEnvs()
  rmSync(root, { recursive: true, force: true })
})

function open() {
  media = openFrameMedia({
    repoDir: root,
    project: PROJECT,
    settings: new EditorSettingsStore(loadSettingDeclarations(), null),
    loopback: { origin: 'http://127.0.0.1:1', base: '/h/hf/', headers: {} },
    publish: (event) => events.push(event),
    encode,
  })
  return media
}

async function published(rel: string) {
  for (let i = 0; i < 200; i++) {
    const found = events.find((event) => event.type === 'frame-public' && rel in event.files)
    if (found?.type === 'frame-public') return found.files[rel] as number
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  throw new Error(`没有推 ${rel}`)
}

async function listen(
  handler: (url: string, req: Parameters<FrameMedia['serve']>[0], res: Parameters<FrameMedia['serve']>[1]) => void,
) {
  server = createServer((req, res) => handler(req.url ?? '/', req, res))
  return new Promise<string>((resolve) =>
    server?.listen(0, '127.0.0.1', () => {
      const address = server?.address()
      if (address && typeof address === 'object') resolve(`http://127.0.0.1:${address.port}`)
    }),
  )
}

describe('HyperFrames 工程的压缩版', () => {
  it('只压工程里的素材，跳过依赖、输出和点开头的目录，压好了按目录推版本', async () => {
    write('assets/a.png')
    write('node_modules/x/b.png')
    write('out/c.png')
    write('.cache/d.png')
    const frame = open()
    const version = await published('assets/a.png')
    expect(version).toBeGreaterThan(0)
    const status = frame.snapshot().find((event) => event.type === 'frame-compression')
    expect(status).toMatchObject({ dir: 'hf', status: { total: 1, ready: 1 } })
    expect(frame.snapshot().find((event) => event.type === 'frame-public')).toEqual({
      type: 'frame-public',
      dir: 'hf',
      files: { 'assets/a.png': version },
    })
    frame.noteChanged(['index.html'])
    expect(events.at(-1)).toEqual({ type: 'frame-public', dir: 'hf', files: { 'index.html': version + 1 } })
  })

  it('外层页面取文件：带版本给压缩版，?orig 给原文件，点开头的和出目录的不给', async () => {
    write('assets/a.png')
    write('.env', 'SECRET')
    const frame = open()
    const version = await published('assets/a.png')
    const origin = await listen((url, req, res) => {
      const file = frameStaticPath(url, 'hf')
      if (file) void frame.serve(req, res, file.rawPath, file.query, {}, file.original)
      else res.writeHead(404).end()
    })
    const compressed = await fetch(`${origin}/hf/static/assets/a.png?v=${version}`)
    expect(compressed.headers.get('x-editor-compressed')).toBe('1')
    expect(await compressed.text()).toBe('small')
    const original = await fetch(`${origin}/hf/static/assets/a.png?orig`)
    expect(await original.text()).toBe(ORIGINAL)
    expect(await (await fetch(`${origin}/hf/static-orig/assets/a.png?v=${version}`)).text()).toBe(ORIGINAL)
    expect((await fetch(`${origin}/hf/static/assets/a.png`)).headers.get('x-editor-compressed')).toBe('pending')
    const remote = await fetch(`${origin}/hf/static/assets/a.png`, { headers: { 'x-forwarded-host': 'box.ts.net' } })
    expect(await remote.text()).toBe('small')
    expect((await fetch(`${origin}/hf/static/.env`)).status).toBe(204)
    for (const raw of ['a/../b', '%2e%2e/x', '..%2fx', 'a/.git/config', '']) expect(isFrameFilePath(raw)).toBe(false)
    expect(isFrameFilePath('assets/a%20b.png')).toBe(true)
    expect(frameStaticPath('/hf/static/a%20b.png?v=2', 'hf')).toEqual({
      rawPath: 'a%20b.png',
      query: 'v=2',
      original: false,
    })
    expect(frameStaticPath('/hf/static-orig/a.png', 'hf')).toEqual({ rawPath: 'a.png', query: '', original: true })
    expect(frameStaticPath('/other/static/a.png', 'hf')).toBeNull()
  })

  it('隔离框里的素材也走压缩版，隔离的头照旧，媒体的类型按给出的文件', async () => {
    write('index.html', '<head></head>')
    write('assets/a.png')
    write('a.js', 'one()')
    const frame = open()
    const version = await published('assets/a.png')
    const passes = new SandboxPasses()
    const pass = passes.issue(null, GRANT).pass
    const origin = await listen((url, req, res) => {
      void serveSandbox(req, res, url.slice(2), {
        base: '/b/',
        repoDir: root,
        passes,
        find: (slug) => (slug === 'hf' ? PROJECT : null),
        media: (slug) => (slug === 'hf' ? frame : null),
      })
    })
    const get = (rel: string, key = pass) => fetch(`${origin}/b/sandbox/${GRANT}/${key}/hf/${rel}`)
    const compressed = await get(`assets/a.png?v=${version}`)
    expect(compressed.headers.get('x-editor-compressed')).toBe('1')
    expect(compressed.headers.get('content-type')).toBe('image/webp')
    expect(compressed.headers.get('content-security-policy')).toContain('sandbox allow-scripts')
    expect(compressed.headers.get('access-control-allow-origin')).toBe('*')
    expect(await (await get('assets/a.png?orig')).text()).toBe(ORIGINAL)
    expect((await get('a.js')).headers.get('content-type')).toContain('text/javascript')
    expect((await get(`assets/a.png?v=${version}`, 'bad')).status).toBe(403)
  })

  it('素材接口：只认工程目录里、不在跳过的目录里的文件（按项目里的路径给时也一样）', async () => {
    write('assets/a.mp4')
    write('node_modules/x/b.mp4')
    const frame = open()
    expect(await frame.media.info('node_modules/x/b.mp4', 'public')).toMatchObject({ ok: false, status: 404 })
    expect(await frame.media.info('../escape.mp4', 'public')).toMatchObject({ ok: false, status: 404 })
    expect(await frame.media.info('assets/a.mp4', 'repo')).toMatchObject({ ok: false, status: 400 })
    expect(await frame.media.info('hf/node_modules/x/b.mp4', 'repo')).toMatchObject({ ok: false, status: 404 })
    expect(await frame.media.info('hf/assets/gone.mp4', 'repo')).toMatchObject({ ok: false, status: 404 })
  })
})

it('守卫里带着素材的桥，整段能解析', () => {
  expect(GUARD_SCRIPT).toContain(FRAME_MEDIA_GUARD)
  expect(() => new Function(GUARD_SCRIPT)).not.toThrow()
  expect(GUARD_SCRIPT).toContain("type: 'media-hello'")
})
