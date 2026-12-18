import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { AssetBrief, AssetKind, EffectBrief, StoryboardBrief } from '@dfs/contracts'
import type { AdoptAssets } from '@dfs/plugin-server/adopt'
import { createApp } from './app.ts'
import { type Database, openDatabase } from './db.ts'
import { FrameBlocks } from './frame-blocks.ts'
import { FrameThumbs, type ThumbTimings } from './frame-thumbs.ts'
import { LibraryClient, StoryboardClient, StylesClient } from './host-client.ts'
import { type FrameGrabber, Media, type Shrinker } from './media.ts'
import type { Op } from './ops.ts'
import { Service } from './service.ts'
import { MediaNotReady, type Snapshot, type SnapshotRequest, type SnapshotTaker } from './snapshots.ts'

export const PROJECT_ID = 'prj_01JBQ7Z8J3X6V2M4N5P6Q7R8S9'
export const ASSET_A = 'ast_01ARYZ6S41TSV4RRFFQ69G5FAA'
export const ASSET_B = 'ast_01ARYZ6S41TSV4RRFFQ69G5FAB'
export const EFFECT_A = 'eff_01ARYZ6S41TSV4RRFFQ69G5FAA'
export const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)

const made: string[] = []

export function tempDir(prefix = 'sl-') {
  const dir = mkdtempSync(path.join(tmpdir(), prefix))
  made.push(dir)
  return dir
}

export function cleanTempDirs() {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
}

export function writeFile(root: string, rel: string, content: string | Buffer) {
  const file = path.join(root, rel)
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, content)
  return file
}

export class FakeHost {
  readonly assets = new Map<string, { brief: AssetBrief; localPath: string | null }>()
  readonly effects = new Map<string, EffectBrief>()
  readonly requests: string[] = []
  stylesDown = false
  libraryDown = false
  storyboardDown = false
  storyboardRevision = 1
  storyboard: Omit<StoryboardBrief, 'revision'> = defaultStoryboard()
  readonly previews = new Set<string>()

  addAsset(
    id: string,
    name: string,
    localPath: string | null = null,
    kind: AssetKind = 'image',
    duration: number | null = null,
  ) {
    const ext = localPath ? path.extname(localPath) : '.png'
    const brief = {
      id: id as AssetBrief['id'],
      name,
      kind,
      mimeType: ext === '.mp4' ? 'video/mp4' : 'image/png',
      size: 100,
      duration,
      width: 10,
      height: 10,
      projectId: null,
      uploadedAt: 1,
      hash: 'a'.repeat(64),
      ext,
      projectName: null,
      originalPlayable: true,
    }
    this.assets.set(id, { brief, localPath })
    return this
  }

  addEffect(id: string, name: string) {
    this.effects.set(id, { id: id as EffectBrief['id'], name, summary: `${name}的描述`, cover: false })
    return this
  }

  setStoryboard(change: (brief: Omit<StoryboardBrief, 'revision'>) => void) {
    change(this.storyboard)
    this.storyboardRevision += 1
    return this
  }

  readonly fetch: typeof fetch = async (input, init) => {
    const url = new URL(String(input))
    this.requests.push(`${init?.method ?? 'GET'} ${url.pathname}`)
    if (url.pathname.includes('/plugins/storyboard/')) {
      if (this.storyboardDown) return new Response('连不上', { status: 502 })
      return Response.json({ revision: this.storyboardRevision, ...structuredClone(this.storyboard), problem: null })
    }
    const styles = url.pathname.startsWith('/host/plugins/styles/')
    if (styles ? this.stylesDown : this.libraryDown) return new Response('没有这个接口', { status: 404 })
    if (styles) {
      if (url.pathname.endsWith('/cover')) return new Response(PNG, { headers: { 'content-type': 'image/png' } })
      return Response.json({ effects: [...this.effects.values()] })
    }
    return this.#asset(url, init)
  }

  #asset(url: URL, init?: RequestInit) {
    const parts = url.pathname.split('/')
    if (url.pathname.endsWith('/api/assets/briefs')) {
      const { ids } = JSON.parse(String(init?.body)) as { ids: string[] }
      return Response.json({
        assets: Object.fromEntries(ids.map((id) => [id, this.assets.get(id)?.brief ?? null])),
      })
    }
    if (parts.at(-1) === 'frame') {
      this.requests.push(`${url.pathname}${url.search}`)
      if (!this.assets.has(parts.at(-2) as string)) return new Response(null, { status: 204 })
      return new Response(PNG, { headers: { 'content-type': 'image/jpeg' } })
    }
    if (parts.at(-1) === 'preview' || parts.at(-1) === 'file') {
      const id = parts.at(-2) as string
      const range = new Headers(init?.headers).get('range')
      this.requests.push(`${url.pathname} ${range ?? ''}`)
      if (!this.assets.has(id) || (parts.at(-1) === 'preview' && !this.previews.has(id)))
        return new Response(null, { status: 204 })
      return new Response('vid', {
        status: range ? 206 : 200,
        headers: { 'content-type': 'video/mp4', ...(range ? { 'content-range': 'bytes 0-2/3' } : {}) },
      })
    }
    if (parts.at(-1) === 'content') {
      const found = this.assets.get(parts.at(-2) as string)
      return Response.json({ asset: found?.brief ?? null, localPath: found?.localPath ?? null })
    }
    if (url.pathname.endsWith('/api/health')) return Response.json({ ok: true, name: 'assets' })
    return new Response('not found', { status: 404 })
  }

  options() {
    return { hostUrl: 'http://127.0.0.1:1', token: 'token', fetch: this.fetch }
  }
}

export const SHRUNK = Buffer.from('RIFF0000WEBPshrunk')

export function pngOfSize(width: number, height: number) {
  const head = Buffer.from(PNG)
  head.writeUInt32BE(width, 16)
  head.writeUInt32BE(height, 20)
  return head
}

export const shrinks: { file: string; side: number }[] = []

export const fakeShrinker: Shrinker = {
  async size(file) {
    const bytes = readFileSync(file)
    if (bytes.subarray(12, 16).toString('latin1') !== 'IHDR') return null
    return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) }
  },
  async shrink(file, side, out) {
    shrinks.push({ file, side })
    writeFileSync(out, SHRUNK)
    return true
  },
}

export class FakeSnapshots implements SnapshotTaker {
  available = true
  readonly requests: SnapshotRequest[] = []
  asked = 0
  late: string[] = []
  absent: string[] = []
  gather: (request: SnapshotRequest) => Promise<void> = async () => {}
  async take(request: SnapshotRequest): Promise<Snapshot> {
    this.asked += 1
    await this.gather(request)
    if (request.refuse && this.late.length) throw new MediaNotReady(this.late, true)
    if (request.refuse === 'incomplete' && this.absent.length) throw new MediaNotReady([], false)
    await request.beforeRender?.()
    this.requests.push(request)
    const blocks = request.measure
      ? [...request.html.matchAll(/data-name="([^"]+)"/g)].map((match) => ({
          name: match[1] as string,
          caption: false,
          x: 100,
          y: 100,
          width: 200,
          height: 200,
        }))
      : undefined
    return {
      data: PNG.toString('base64'),
      mimeType: `image/${request.format}`,
      ...(blocks ? { blocks } : {}),
      rendered: true,
      late: [...this.late],
      absent: [...this.absent],
    }
  }
  async close() {}
}

export async function setup(
  options: {
    projectId?: string | null
    db?: Database
    host?: FakeHost
    dir?: string
    cacheDir?: string
    timings?: ThumbTimings
    adopt?: AdoptAssets
  } = {},
) {
  const dir = options.dir ?? tempDir()
  const cacheDir = options.cacheDir ?? tempDir('sl-cache-')
  const db = options.db ?? openDatabase(':memory:')
  const host = options.host ?? new FakeHost()
  const snapshots = new FakeSnapshots()
  let clock = 1000
  const grab: FrameGrabber = async (_file, _at, out) => {
    writeFileSync(out, PNG)
    return 'ok'
  }
  const library = new LibraryClient({ ...host.options(), now: () => clock })
  let service: Service | null = null
  const media = new Media({
    projectDir: dir,
    cacheDir,
    library,
    grab,
    shrinker: fakeShrinker,
    side: () => Math.max(service?.board.width ?? 0, service?.board.height ?? 0),
  })
  const projectId = options.projectId === undefined ? PROJECT_ID : options.projectId
  service = new Service({
    projectDir: dir,
    projectId,
    db,
    library,
    styles: new StylesClient(host.options()),
    storyboard: new StoryboardClient(host.options(), projectId),
    snapshots,
    blocks: new FrameBlocks(cacheDir),
    ...(options.adopt ? { adopt: options.adopt } : {}),
    now: () => ++clock,
  })
  const thumbs = new FrameThumbs({
    source: service,
    cacheDir,
    timings: { settleMs: 5, retryMs: [], ...options.timings },
  })
  const app = createApp({ service, library, media, thumbs })
  await service.refreshStoryboard()
  return { dir, db, host, snapshots, library, media, thumbs, service, app, cacheDir }
}

export type Setup = Awaited<ReturnType<typeof setup>>

export async function agent(setup: Setup, ops: Op[], turn: { threadId: string; turnId: string } | null = null) {
  const result = await setup.service.agentWrite(ops, turn)
  if (!result.ok) throw new Error(result.error)
  return result
}

export async function owner(setup: Setup, ops: Op[], label = '改一下') {
  const result = await setup.service.write('', ops, label)
  if (!result.ok) throw new Error(result.error)
  return result
}

export function shotOf(setup: Setup, id: string) {
  const found = setup.service.findShot(id)
  if (!found) throw new Error(`没有镜头 ${id}`)
  return found
}

export function defaultStoryboard(): Omit<StoryboardBrief, 'revision'> {
  return {
    width: 1080,
    height: 1920,
    problem: null,
    panels: [
      {
        id: 'hub1',
        name: '神经中枢',
        lines: [{ id: 'l1', text: '这个对话框已经变成了一个神经中枢' }],
        visual: '深底点阵',
        materials: [{ id: 'shot1', what: '飞书截图', ref: null, segment: null, doubt: '' }],
        notes: '',
      },
      {
        id: 'hub2',
        name: '连接',
        lines: [
          { id: 'l2', text: '一边连接飞书云文档' },
          { id: 'l3', text: '多维表格' },
        ],
        visual: '深底点阵',
        materials: [],
        notes: '',
      },
    ],
  }
}

export const HUB: Op = {
  op: 'add_shots',
  shots: [
    { id: 's1', lines: ['l1'], html: '<p>中枢</p>' },
    { id: 's2', lines: ['l2', 'l3'], html: '<p>数据</p>' },
  ],
}
