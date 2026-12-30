import { writeFileSync } from 'node:fs'
import { STYLE_LOOK, type StyleBrief } from '@dfs/contracts'
import type { AdoptAssets } from '@dfs/plugin-server/adopt'
import { LibraryClient } from '@dfs/plugin-server/host-client'
import { type FrameGrabber, Media } from '@dfs/plugin-server/media'
import type { Op } from '@dfs/plugin-server/ops'
import { FakeLibrary, fakeShrinker, PNG, PROJECT_ID, tempDir } from '@dfs/plugin-server/testing'
import { createApp } from './app.ts'
import { type Database, openDatabase } from './db.ts'
import { STANDALONE_LIBRARY, StylesClient } from './host-client.ts'
import { Service } from './service.ts'

export const STYLE_A = 'sty_01ARYZ6S41TSV4RRFFQ69G5FAA'
export const STYLE_B = 'sty_01ARYZ6S41TSV4RRFFQ69G5FAB'
export const STYLE_C = 'sty_01ARYZ6S41TSV4RRFFQ69G5FAC'
export const STYLE_D = 'sty_01ARYZ6S41TSV4RRFFQ69G5FAD'

export class FakeHost {
  readonly library = new FakeLibrary()
  readonly styles = new Map<string, StyleBrief>()
  readonly curating = new Map<string, string>()
  readonly requests: string[] = []
  stylesDown = false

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
    if (styles && this.stylesDown) return new Response('没有这个接口', { status: 404 })
    return styles ? this.#style(url, init) : this.library.respond(url, this.requests, init)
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
        error: `「${curating}」整理中，完成后可设为主风格或单独关联`,
      })
    return Response.json(style ? { ok: true, style } : { ok: false, error: '风格库里没有这一条' })
  }

  options() {
    return { hostUrl: 'http://127.0.0.1:1', token: 'token', fetch: this.fetch }
  }
}

export function setup(
  options: {
    grab?: FrameGrabber
    projectId?: string | null
    db?: Database
    host?: FakeHost
    dir?: string
    adopt?: AdoptAssets
  } = {},
) {
  const dir = options.dir ?? tempDir()
  const cacheDir = tempDir('sb-cache-')
  const db = options.db ?? openDatabase(':memory:')
  const host = options.host ?? new FakeHost()
  let clock = 1000
  const grab: FrameGrabber = async (_file, _at, out) => {
    writeFileSync(out, PNG)
    return 'ok'
  }
  const library = new LibraryClient({ ...host.options(), now: () => clock }, STANDALONE_LIBRARY)
  const { shrinker, shrinks } = fakeShrinker()
  const media = new Media({
    forSnapshots: false,
    projectDir: dir,
    cacheDir,
    library,
    grab: options.grab ?? grab,
    shrinker,
    side: () => Math.max(service.board.width, service.board.height),
  })
  const service = new Service({
    projectDir: dir,
    projectId: options.projectId === undefined ? PROJECT_ID : options.projectId,
    db,
    library,
    styles: new StylesClient(host.options()),
    ...(options.adopt ? { adopt: options.adopt } : {}),
    now: () => ++clock,
  })
  const app = createApp({ service, library, media })
  return { dir, db, host, shrinks, library, media, service, app, cacheDir }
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

export const HUB: Op = {
  op: 'add_panels',
  panels: [
    {
      id: 'hub1',
      name: '神经中枢',
      lines: ['这个对话框已经变成了一个神经中枢'],
      visual: '深底点阵',
    },
    {
      id: 'hub2',
      name: '神经中枢',
      lines: ['一边连接飞书云文档', '多维表格'],
      visual: '深底点阵',
    },
  ],
}
