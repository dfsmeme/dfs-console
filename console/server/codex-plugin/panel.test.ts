import type { IncomingMessage, ServerResponse } from 'node:http'
import { PLUGIN_PROJECT_HEADER, PLUGIN_TOKEN_HEADER } from '@dfs/contracts'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { PANEL_MEDIA_CHUNK, PANEL_MEDIA_LIMIT } from '../../shared/codex-panel.ts'
import { startHttpServer } from '../testing.ts'
import { CodexPanel, type PanelSource } from './panel.ts'

const ONE = 'prj_01ARYZ6S41TSV4RRFFQ69G5FAV'
const ASSET = 'ast_01ARYZ6S41TSV4RRFFQ69G5FA1'
const OTHER = 'ast_01ARYZ6S41TSV4RRFFQ69G5FA2'
const TOKEN = 'plugin-secret'

interface Seen {
  method: string
  path: string
  project: unknown
  token: unknown
  body: unknown
}
type Reply = { status?: number; json?: unknown; bytes?: Buffer; headers?: Record<string, string> }

let seen: Seen[]
let replies: Record<string, (body: unknown) => Reply>
let web: Awaited<ReturnType<typeof startHttpServer>>
let stopped: Set<string>
let panel: CodexPanel

const layer = (id: string, start: number) => ({
  id,
  kind: 'text',
  name: id,
  start,
  duration: 1,
  hidden: false,
  box: null,
  opacity: 1,
  fadeIn: 0,
  fadeOut: 0,
  text: id,
  size: 64,
  color: '#ffffff',
  bold: true,
  align: 'center',
  outline: null,
  background: null,
})
const video = { width: 1080, height: 1920, fps: 30, duration: 9 }
const asset = (id: string, media: string, preview = 'ready') => ({
  id,
  name: `${id}.mp4`,
  path: '/home/someone/secret.mp4',
  media,
  duration: 8,
  width: 100,
  height: 100,
  size: 5,
  originalPlayable: false,
  derived: { thumbnail: 'ready', preview },
})
const ENGINES = 'GET api/engines'
const EDIT = 'h/api/hyperframes/web/edit'

async function answer(request: IncomingMessage, response: ServerResponse) {
  const chunks: Buffer[] = []
  for await (const chunk of request) chunks.push(chunk as Buffer)
  const text = Buffer.concat(chunks).toString()
  const path = (request.url ?? '').replace(/^.*?\/(storyboard|assets|editor)\//, '')
  const body = text ? JSON.parse(text) : undefined
  seen.push({
    method: request.method ?? '',
    path,
    project: request.headers[PLUGIN_PROJECT_HEADER],
    token: request.headers[PLUGIN_TOKEN_HEADER],
    body,
  })
  const reply = replies[`${request.method} ${path.split('?')[0]}`]?.(body) ?? { status: 404, json: { error: 'none' } }
  response.writeHead(reply.status ?? 200, {
    'content-type': reply.bytes ? 'video/mp4' : 'application/json',
    ...reply.headers,
  })
  response.end(reply.bytes ?? JSON.stringify(reply.json))
}

const paths = (method: string) => seen.filter((entry) => entry.method === method).map(({ path }) => path)
const view = (name: string, extra = {}) => panel.handle({ do: 'view', project: ONE, view: name, ...extra })
const change = (body: unknown) => panel.handle({ do: 'change', project: ONE, change: body })

beforeEach(async () => {
  seen = []
  stopped = new Set()
  replies = {
    [ENGINES]: () => ({ json: { project: { engine: 'web', dir: 'web' }, problem: null } }),
    [`GET ${EDIT}`]: () => ({
      json: { ok: true, doc: { version: 1, layers: [layer('a', 0), layer('b', 1)] }, revision: 'r1', video },
    }),
  }
  web = await startHttpServer((request, response) => void answer(request, response))
  const plugins = ['storyboard', 'assets', 'editor'].map((id) => ({
    manifest: { id, name: { zh: id, en: id }, scope: id === 'assets' ? 'global' : 'project' },
  })) as unknown as PanelSource['host']['plugins']
  panel = new CodexPanel({
    host: {
      plugins,
      ensureStarted: async (_, id) => ({ state: stopped.has(id) ? 'failed' : 'running' }) as never,
      acquire: () => ({ port: Number(new URL(web.origin).port), token: TOKEN }) as never,
    },
    projects: () => [{ id: ONE }],
  })
})
afterEach(() => web.close())

describe('Codex 面板读写项目', () => {
  it('不认识的项目、动作和素材 ID 不会发到插件', async () => {
    await expect(panel.handle({ do: 'view', project: 'prj_other', view: 'storyboard' })).rejects.toThrow('没有这个项目')
    await expect(view('settings')).rejects.toThrow()
    await expect(change({ action: 'storyboard', label: '', ops: [{ op: 'import_script' }] })).rejects.toThrow()
    await expect(
      panel.handle({ do: 'image', project: ONE, source: 'asset', id: '../../api/settings' }),
    ).rejects.toThrow()
    await expect(
      panel.handle({ do: 'media', project: ONE, source: 'render', id: 'rnd_a/../../x', offset: 0 }),
    ).rejects.toThrow()
    expect(seen).toEqual([])
  })

  it('带项目和内部令牌去读，内容没变时不重发，令牌和本机路径不回给页面', async () => {
    replies['GET api/assets'] = () => ({ json: { assets: [asset(ASSET, 'video'), asset(OTHER, 'video', 'none')] } })
    replies['GET api/project-uses'] = () => ({ json: { ids: [] } })
    replies['GET api/refs'] = () => ({ json: { refs: [{ assetId: OTHER }] } })
    const first = (await view('assets')) as unknown as { stamp: string; data: { assets: Record<string, unknown>[] } }
    expect(first.data.assets.map(({ id, playable, used }) => [id, playable, used])).toEqual([
      [ASSET, true, false],
      [OTHER, false, true],
    ])
    expect(JSON.stringify(first)).not.toMatch(/secret|127\.0\.0\.1/)
    for (const entry of seen) expect(entry).toMatchObject({ project: ONE, token: TOKEN })
    expect(await view('assets', { stamp: first.stamp })).toEqual({ stamp: first.stamp, data: null })
    expect(await view('assets', { mine: true })).toMatchObject({ data: { total: 1 } })
  })

  it('改一个图层时其余原样留着，时间线变过就不写', async () => {
    replies[`PUT ${EDIT}`] = () => ({ json: { ok: true, revision: 'r2' } })
    const put = [{ layer: { ...layer('b', 2), hidden: true } }]
    expect(await change({ action: 'timeline', revision: 'r1', put, remove: [] })).toEqual({ ok: true, revision: 'r2' })
    expect(seen.at(-1)?.body).toEqual({
      revision: 'r1',
      doc: { version: 1, layers: [layer('a', 0), { ...layer('b', 2), hidden: true }] },
    })
    seen = []
    expect(await change({ action: 'timeline', revision: 'r0', put, remove: ['a'] })).toMatchObject({
      ok: false,
      conflict: true,
    })
    expect(paths('PUT')).toEqual([])
  })

  it('撤掉删除时片段放回原来的位置', async () => {
    replies[`PUT ${EDIT}`] = () => ({ json: { ok: true, revision: 'r2' } })
    await change({ action: 'timeline', revision: 'r1', put: [{ layer: layer('c', 0), index: 1 }], remove: [] })
    expect(seen.at(-1)?.body).toMatchObject({ doc: { layers: [{ id: 'a' }, { id: 'c' }, { id: 'b' }] } })
  })

  it('分镜保存冲突时带回原因', async () => {
    replies['POST api/storyboard/ops'] = () => ({ json: { ok: false, conflict: true, error: '这一条已经改过' } })
    const ops = [{ op: 'update_panel', panel: 'p1', version: 1, visual: 'x' }]
    expect(await change({ action: 'storyboard', ops, label: '改画面' })).toEqual({
      ok: false,
      conflict: true,
      error: '这一条已经改过',
    })
    expect(seen[0].body).toEqual({ ops, label: '改画面' })
  })

  it('插件没启动、读取失败时说明是哪一个', async () => {
    stopped.add('storyboard')
    await expect(view('storyboard')).rejects.toThrow('「storyboard」没有启动')
    replies[ENGINES] = () => ({ status: 500, json: { error: '磁盘已满' } })
    await expect(view('timeline')).rejects.toThrow('「editor」读取失败：磁盘已满')
  })

  it('不是网页引擎的工程没有可编辑的时间线', async () => {
    replies[ENGINES] = () => ({ json: { project: { engine: 'remotion', dir: 'video' }, problem: null } })
    expect(await view('timeline')).toMatchObject({ data: { engine: 'remotion', layers: [], revision: null } })
    await expect(change({ action: 'timeline', revision: 'r1', put: [], remove: ['a'] })).rejects.toThrow(
      '没有可编辑的时间线',
    )
  })

  it('视频分段读，预览没有时读原片，太大的不读', async () => {
    const part = Buffer.from('video')
    const range = (size: number) => ({ status: 206, bytes: part, headers: { 'content-range': `bytes 0-4/${size}` } })
    const media = { do: 'media', project: ONE, source: 'asset', id: ASSET, offset: 0 }
    replies[`GET api/assets/${ASSET}/file`] = () => range(5)
    expect(await panel.handle(media)).toEqual({ size: 5, mimeType: 'video/mp4', data: part.toString('base64') })
    expect(paths('GET')).toEqual([`api/assets/${ASSET}/preview`, `api/assets/${ASSET}/file`])
    expect(PANEL_MEDIA_CHUNK).toBeLessThan(PANEL_MEDIA_LIMIT)
    replies[`GET api/assets/${ASSET}/preview`] = () => range(PANEL_MEDIA_LIMIT + 1)
    await expect(panel.handle(media)).rejects.toThrow('文件较大')
  })

  it('图片接口回了别的内容时不当图片交出去', async () => {
    const image = { do: 'image', project: ONE, source: 'still', at: 1 }
    replies['GET h/api/hyperframes/web/still'] = () => ({ json: { error: '浏览器没有装好' } })
    await expect(panel.handle(image)).rejects.toThrow('浏览器没有装好')
    replies['GET h/api/hyperframes/web/still'] = () => ({ bytes: Buffer.from('<html>') })
    await expect(panel.handle(image)).rejects.toThrow('没有画面')
  })
})
