import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { type AssetBrief, type AssetKind, STYLE_LOOK, type StyleBrief } from '@dfs/contracts'
import { createApp } from './app.ts'
import { type Database, openDatabase } from './db.ts'
import { FrameThumbs } from './frame-thumbs.ts'
import { LibraryClient, StylesClient } from './host-client.ts'
import { type FrameGrabber, Media, type Shrinker } from './media.ts'
import type { Op } from './ops.ts'
import { Service } from './service.ts'
import type { Snapshot, SnapshotRequest, SnapshotTaker } from './snapshots.ts'

export const PROJECT_ID = 'prj_01JBQ7Z8J3X6V2M4N5P6Q7R8S9'
export const ASSET_A = 'ast_01ARYZ6S41TSV4RRFFQ69G5FAA'
export const ASSET_B = 'ast_01ARYZ6S41TSV4RRFFQ69G5FAB'
export const STYLE_A = 'sty_01ARYZ6S41TSV4RRFFQ69G5FAA'
export const STYLE_B = 'sty_01ARYZ6S41TSV4RRFFQ69G5FAB'
export const STYLE_C = 'sty_01ARYZ6S41TSV4RRFFQ69G5FAC'
export const STYLE_D = 'sty_01ARYZ6S41TSV4RRFFQ69G5FAD'
export const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)

const made: string[] = []

export function tempDir(prefix = 'sb-') {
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
  readonly styles = new Map<string, StyleBrief>()
  readonly curating = new Map<string, string>()
  readonly requests: string[] = []
  stylesDown = false
  libraryDown = false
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

  addStyle(id: string, name: string, look: string, brand = false, lookExamples = 0, cover = false) {
    this.styles.set(id, {
      id: id as StyleBrief['id'],
      name,
      look,
      brand,
      cover,
      shownCover: cover ? 'cover' : null,
      sectionExamples: lookExamples ? { [STYLE_LOOK]: lookExamples } : {},
      version: 1,
      updatedAt: 1,
      deleted: false,
    })
    return this
  }

  readonly fetch: typeof fetch = async (input, init) => {
    const url = new URL(String(input))
    this.requests.push(`${init?.method ?? 'GET'} ${url.pathname}`)
    const styles = url.pathname.startsWith('/host/plugins/styles/')
    if (styles ? this.stylesDown : this.libraryDown) return new Response('没有这个接口', { status: 404 })
    return styles ? this.#style(url, init) : this.#asset(url, init)
  }

  #style(url: URL, init?: RequestInit) {
    const parts = url.pathname.split('/')
    if (parts.at(-1) === 'shown-cover') {
      const found = this.styles.get(parts.at(-2) as string)
      if (!found?.cover) return new Response(null, { status: 404 })
      return new Response(PNG, { headers: { 'content-type': 'image/png' } })
    }
    const id = parts.at(-1) as string
    if (init?.method === 'POST') {
      const body = JSON.parse(String(init.body)) as { name: string; look: string; coverPng: string | null }
      const style: StyleBrief = {
        id: STYLE_B as StyleBrief['id'],
        name: body.name,
        look: body.look,
        brand: false,
        cover: body.coverPng !== null,
        shownCover: body.coverPng !== null ? 'cover' : null,
        sectionExamples: {},
        version: 1,
        updatedAt: 2,
        deleted: false,
      }
      this.styles.set(style.id, style)
      return Response.json({ ok: true, style })
    }
    if (id === 'styles') return Response.json({ styles: [...this.styles.values()].filter((style) => !style.deleted) })
    const style = this.styles.get(id)
    const curating = this.curating.get(id)
    if (!style && curating)
      return Response.json({
        ok: false,
        curating: true,
        error: `「${curating}」还在整理中：整理完才能挑成主风格、另挂`,
      })
    return Response.json(style ? { ok: true, style } : { ok: false, error: '风格库里没有这一条' })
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
  async take(request: SnapshotRequest): Promise<Snapshot> {
    this.requests.push(request)
    return { data: PNG.toString('base64'), mimeType: `image/${request.format}` }
  }
  async close() {}
}

export function setup(options: { projectId?: string | null; db?: Database; host?: FakeHost; dir?: string } = {}) {
  const dir = options.dir ?? tempDir()
  const cacheDir = tempDir('sb-cache-')
  const db = options.db ?? openDatabase(':memory:')
  const host = options.host ?? new FakeHost()
  const snapshots = new FakeSnapshots()
  let clock = 1000
  const grab: FrameGrabber = async (_file, _at, out) => {
    writeFileSync(out, PNG)
    return true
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
  service = new Service({
    projectDir: dir,
    projectId: options.projectId === undefined ? PROJECT_ID : options.projectId,
    db,
    library,
    styles: new StylesClient(host.options()),
    snapshots,
    now: () => ++clock,
  })
  const thumbs = new FrameThumbs({ source: service, cacheDir, settleMs: 5 })
  const app = createApp({ service, library, media, thumbs })
  return { dir, db, host, snapshots, library, media, thumbs, service, app, cacheDir }
}

export type Setup = ReturnType<typeof setup>

export function agent(setup: Setup, ops: Op[], turn: { threadId: string; turnId: string } | null = null) {
  const result = setup.service.agentWrite(ops, turn)
  if (!result.ok) throw new Error(result.error)
  return result
}

export function owner(setup: Setup, ops: Op[], label = '改一下') {
  const result = setup.service.write('', ops, label)
  if (!result.ok) throw new Error(result.error)
  return result
}

export function panelOf(setup: Setup, id: string) {
  const panel = setup.service.findPanel(id)
  if (!panel) throw new Error(`没有分镜 ${id}`)
  return panel
}

export function shotOf(setup: Setup, id: string) {
  const found = setup.service.findShot(id)
  if (!found) throw new Error(`没有镜头 ${id}`)
  return found.shot
}

export const HUB: Op = {
  op: 'add_panels',
  panels: [
    {
      id: 'hub1',
      name: '神经中枢',
      lines: ['这个对话框已经变成了一个神经中枢'],
      visual: '深底点阵',
      shots: [
        { id: 'hub1_s1', lines: ['这个对话框已经变成了一个神经中枢'], motion: '缩成对话框', html: '<p>中枢</p>' },
      ],
    },
    {
      id: 'hub2',
      name: '神经中枢',
      lines: ['一边连接飞书云文档', '多维表格'],
      visual: '深底点阵',
      shots: [{ id: 'hub2_s1', lines: ['一边连接飞书云文档', '多维表格'], html: '<p>数据</p>' }],
    },
  ],
}
