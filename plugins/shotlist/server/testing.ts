import { writeFileSync } from 'node:fs'
import type { EffectBrief, StoryboardBrief } from '@dfs/contracts'
import type { AdoptAssets } from '@dfs/plugin-server/adopt'
import { LibraryClient } from '@dfs/plugin-server/host-client'
import { type FrameGrabber, Media } from '@dfs/plugin-server/media'
import type { Op } from '@dfs/plugin-server/ops'
import { FakeLibrary, fakeShrinker, PNG, PROJECT_ID, tempDir } from '@dfs/plugin-server/testing'
import { createApp } from './app.ts'
import { type Database, openDatabase } from './db.ts'
import { FrameBlocks } from './frame-blocks.ts'
import { FrameThumbs, type ThumbTimings } from './frame-thumbs.ts'
import { STANDALONE_LIBRARY, StoryboardClient, StylesClient } from './host-client.ts'
import { Service } from './service.ts'
import { MediaNotReady, type Snapshot, type SnapshotRequest, type SnapshotTaker } from './snapshots.ts'

export const EFFECT_A = 'eff_01ARYZ6S41TSV4RRFFQ69G5FAA'

export class FakeHost {
  readonly library = new FakeLibrary()
  readonly effects = new Map<string, EffectBrief>()
  readonly requests: string[] = []
  stylesDown = false
  storyboardDown = false
  storyboardRevision = 1
  storyboard: Omit<StoryboardBrief, 'revision'> = defaultStoryboard()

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
    if (styles && this.stylesDown) return new Response('没有这个接口', { status: 404 })
    if (styles) {
      if (url.pathname.endsWith('/cover')) return new Response(PNG, { headers: { 'content-type': 'image/png' } })
      return Response.json({ effects: [...this.effects.values()] })
    }
    return this.library.respond(url, this.requests, init)
  }

  options() {
    return { hostUrl: 'http://127.0.0.1:1', token: 'token', fetch: this.fetch }
  }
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
    grab?: FrameGrabber
    projectId?: string | null
    db?: Database
    host?: FakeHost
    dir?: string
    cacheDir?: string
    timings?: ThumbTimings
    adopt?: AdoptAssets
    now?: () => number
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
  const library = new LibraryClient({ ...host.options(), now: () => clock }, STANDALONE_LIBRARY)
  const { shrinker, shrinks } = fakeShrinker()
  const media = new Media({
    forSnapshots: true,
    projectDir: dir,
    cacheDir,
    library,
    grab: options.grab ?? grab,
    shrinker,
    side: () => Math.max(service.board.width, service.board.height),
  })
  const projectId = options.projectId === undefined ? PROJECT_ID : options.projectId
  const service = new Service({
    projectDir: dir,
    projectId,
    db,
    library,
    styles: new StylesClient(host.options()),
    storyboard: new StoryboardClient(host.options(), projectId),
    snapshots,
    blocks: new FrameBlocks(cacheDir),
    ...(options.adopt ? { adopt: options.adopt } : {}),
    now: options.now ?? (() => ++clock),
  })
  const thumbs = new FrameThumbs({
    source: service,
    cacheDir,
    timings: { settleMs: 5, retryMs: [], ...options.timings },
  })
  const app = createApp({ service, library, media, thumbs })
  await service.refreshStoryboard()
  return { dir, db, host, shrinks, snapshots, library, media, thumbs, service, app, cacheDir }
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
