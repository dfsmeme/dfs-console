import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { sep } from 'node:path'
import {
  ASSET_API,
  AssetBriefsResponse,
  ComposeRef,
  copyOf,
  UPLOAD_GRANT_HEADER,
  UPLOAD_OFFSET_HEADER,
  UPLOAD_SENDER_HEADER,
} from '@dfs/contracts'
import { PAGE_API_HEADER, WRITE_ID_HEADER } from '@dfs/contracts/page-version'
import { WebSocket } from 'ws'
import { z } from 'zod'
import {
  PAGE_BODY_PART,
  PAGE_BODY_PARTS,
  PAGE_PLUGINS,
  PANEL_MEDIA_CHUNK,
  PANEL_MEDIA_LIMIT,
  type PageAnswer,
  type PageEvents,
  type PagePlugin,
  type PageRef,
  type PageSource,
} from '../../shared/codex-panel.ts'
import { codexPanelCopy } from '../copy/codex-panel.ts'
import { sha256 } from '../hash.ts'
import { PAGE_METHODS, pageMayCall } from './page-routes.ts'
import { jsonOf, type PluginLink } from './plugin-link.ts'

const ANSWER_LIMIT = 8 * 1024 * 1024
const EVENT_WAIT_MS = 15_000
const CHANNEL_IDLE_MS = 60_000
const CHANNEL_LIMIT = 24
const HELD_MESSAGES = 500
const HELD_BYTES = 8 * 1024 * 1024
const PARTS_IDLE_MS = 2 * 60_000
const PARTS_HELD = 4
const say = () => copyOf(codexPanelCopy)

const Project = z.string().max(100).nullable()
const Plugin = z.enum(PAGE_PLUGINS)
const Id = z.string().regex(/^[\w-]{8,64}$/)
const HEADERS_IN = [
  'content-type',
  'range',
  'if-none-match',
  PAGE_API_HEADER,
  WRITE_ID_HEADER,
  UPLOAD_GRANT_HEADER,
  UPLOAD_OFFSET_HEADER,
  UPLOAD_SENDER_HEADER,
]
const HEADERS_OUT = ['content-type', 'content-range', 'etag', 'retry-after']

export const PageBridgeRequest = z.discriminatedUnion('do', [
  z.object({
    do: z.literal('page'),
    project: Project,
    plugin: Plugin,
    stamp: z.string().max(64).nullable().default(null),
  }),
  z.object({
    do: z.literal('fetch'),
    project: Project,
    plugin: Plugin,
    method: z.enum(PAGE_METHODS),
    path: z.string().min(1).max(8000),
    headers: z.record(z.string().max(100), z.string().max(2000)).default({}),
    body: z
      .string()
      .max(Math.ceil(PAGE_BODY_PART / 3) * 4)
      .nullable()
      .default(null),
    parts: Id.nullable().default(null),
  }),
  z.object({
    do: z.literal('part'),
    parts: Id,
    index: z
      .int()
      .min(0)
      .max(PAGE_BODY_PARTS - 1),
    count: z.int().min(1).max(PAGE_BODY_PARTS),
    body: z.string().max(Math.ceil(PAGE_BODY_PART / 3) * 4),
  }),
  z.object({
    do: z.literal('events'),
    project: Project,
    plugin: Plugin,
    channel: Id.nullable().default(null),
    close: z.boolean().default(false),
  }),
  z.object({
    do: z.literal('refs'),
    project: Project,
    refs: z.array(ComposeRef).max(20),
  }),
])
export type PageBridgeRequest = z.infer<typeof PageBridgeRequest>
type Request<K extends PageBridgeRequest['do']> = Extract<PageBridgeRequest, { do: K }>

const Named = z.object({ id: z.string(), name: z.string(), version: z.number().optional() })
const Board = z.object({ panels: z.array(Named) })
const Shots = z.object({
  shots: z.array(z.object({ id: z.string(), number: z.number(), version: z.number() })),
  motions: z.array(z.object({ id: z.string(), version: z.number() })),
})
const Library = z.object({ styles: z.array(Named), effects: z.array(Named) })

interface Channel {
  key: string
  socket: WebSocket
  held: string[]
  bytes: number
  closed: number | null
  used: number
  wake: () => void
}

export function hideHome(value: unknown, home = homedir()): unknown {
  if (typeof value === 'string')
    return value === home || value.startsWith(home + sep) ? `~${value.slice(home.length)}` : value
  if (Array.isArray(value)) return value.map((item) => hideHome(item, home))
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, hideHome(item, home)]))
}

export function pageParts(html: string) {
  const script = /<script[^>]*\ssrc="\.\/(assets\/[\w.-]+\.js)"/.exec(html)?.[1]
  const style = /<link[^>]*\shref="\.\/(assets\/[\w.-]+\.css)"/.exec(html)?.[1]
  return script && style ? { script, style } : null
}

export class PageBridge {
  readonly #link: PluginLink
  readonly #channels = new Map<string, Channel>()
  readonly #parts = new Map<string, { count: number; pieces: Map<number, Buffer>; used: number }>()
  readonly #now: () => number

  constructor(link: PluginLink, now = Date.now) {
    this.#link = link
    this.#now = now
  }

  async handle(request: PageBridgeRequest, signal?: AbortSignal) {
    this.#sweep()
    if (request.do === 'part') return this.#keep(request)
    if (request.project !== null) this.#link.requireProject(request.project)
    if (request.do === 'page') return this.#page(request, signal)
    if (request.do === 'fetch') return this.#fetch(request, signal)
    if (request.do === 'events') return this.#events(request, signal)
    return this.#refs(request, signal)
  }

  async #page({ project, plugin, stamp }: Request<'page'>, signal?: AbortSignal): Promise<PageSource> {
    const read = async (path: string) => {
      const { response } = await this.#link.fetch(project, plugin, path, { headers: { accept: 'text/html' } }, signal)
      const text = await response.text()
      if (!response.ok) throw new Error(say().noPluginPage(text.slice(0, 200) || response.status))
      return text
    }
    const files = pageParts(await read(''))
    if (!files) throw new Error(say().noPluginPage(plugin))
    const next = sha256(`${files.script}\n${files.style}`).slice(0, 16)
    if (next === stamp) return { stamp, script: null, style: null }
    const [script, style] = await Promise.all([read(files.script), read(files.style)])
    return { stamp: next, script, style: style.replace(/@font-face\s*\{[^}]*\}/g, '') }
  }

  async #fetch(request: Request<'fetch'>, signal?: AbortSignal): Promise<PageAnswer> {
    const { project, plugin, method, path } = request
    const refused = (status: number, error: string): PageAnswer => ({
      status,
      headers: { 'content-type': 'application/json' },
      body: Buffer.from(JSON.stringify({ ok: false, error })).toString('base64'),
    })
    if (!pageMayCall(plugin, method, path)) return refused(403, say().onlyFull)
    const body = this.#bodyOf(request)
    if (path.split('?')[0] === 'api/effect-drafts' && (jsonOf(body?.toString() ?? '') as { folder?: unknown })?.folder)
      return refused(403, say().onlyFull)
    const sent = Object.entries(request.headers).filter(([name]) => HEADERS_IN.includes(name.toLowerCase()))
    const range = /^bytes=(\d+)-$/.exec(request.headers.range ?? '')
    if (range?.[1]) {
      const from = Number(range[1])
      sent.push(['range', `bytes=${from}-${from + PANEL_MEDIA_CHUNK - 1}`])
    }
    const { response } = await this.#link.fetch(
      project,
      plugin,
      path,
      { method, headers: Object.fromEntries(sent), ...(body ? { body: new Uint8Array(body) } : {}) },
      signal,
    )
    const whole = Number(/\/(\d+)$/.exec(response.headers.get('content-range') ?? '')?.[1] ?? 0)
    const length = Number(response.headers.get('content-length') ?? 0)
    if (whole > PANEL_MEDIA_LIMIT || length > ANSWER_LIMIT) {
      await response.body?.cancel()
      return refused(413, say().tooLarge)
    }
    let bytes: Buffer = Buffer.from(await response.arrayBuffer())
    if (bytes.length > ANSWER_LIMIT) return refused(413, say().tooLarge)
    if (response.headers.get('content-type')?.startsWith('application/json')) {
      const text = bytes.toString()
      if (text.includes(JSON.stringify(homedir()).slice(1, -1)))
        bytes = Buffer.from(JSON.stringify(hideHome(jsonOf(text))))
    }
    const headers = Object.fromEntries(
      HEADERS_OUT.flatMap((name) => {
        const value = response.headers.get(name)
        return value === null ? [] : [[name, value]]
      }),
    )
    return { status: response.status === 401 ? 502 : response.status, headers, body: bytes.toString('base64') }
  }

  #keep({ parts, index, count, body }: Request<'part'>) {
    let held = this.#parts.get(parts)
    if (!held) {
      if (this.#parts.size >= PARTS_HELD) throw new Error(say().busy)
      held = { count, pieces: new Map(), used: 0 }
      this.#parts.set(parts, held)
    }
    if (held.count !== count || index >= count) throw new Error(say().badBody)
    held.used = this.#now()
    held.pieces.set(index, Buffer.from(body, 'base64'))
    return { held: held.pieces.size }
  }

  #bodyOf({ body, parts }: Request<'fetch'>) {
    if (parts === null) return body === null ? null : Buffer.from(body, 'base64')
    const held = this.#parts.get(parts)
    this.#parts.delete(parts)
    if (!held || held.pieces.size !== held.count) throw new Error(say().badBody)
    return Buffer.concat([...held.pieces].sort(([a], [b]) => a - b).map(([, piece]) => piece))
  }

  async #events(request: Request<'events'>, signal?: AbortSignal): Promise<PageEvents> {
    const { project, plugin, close } = request
    const key = `${project ?? ''}/${plugin}`
    if (request.channel !== null) {
      const channel = this.#channels.get(request.channel)
      if (channel?.key !== key) return { channel: null, messages: [] }
      if (close) {
        this.#drop(request.channel)
        return { channel: null, messages: [] }
      }
      return this.#next(request.channel, channel, signal)
    }
    if (this.#channels.size >= CHANNEL_LIMIT) throw new Error(say().busy)
    const id = randomUUID()
    await this.#open(id, key, project, plugin)
    return { channel: id, messages: [] }
  }

  async #open(id: string, key: string, project: string | null, plugin: PagePlugin) {
    const { name, origin, base, headers } = await this.#link.target(project, plugin)
    const socket = new WebSocket(`ws://${origin}${base}api/events`, { headers, handshakeTimeout: 5000 })
    const channel: Channel = { key, socket, held: [], bytes: 0, closed: null, used: this.#now(), wake: () => {} }
    socket.on('message', (data, binary) => {
      if (binary) return
      const text = String(data)
      channel.held.push(text)
      channel.bytes += text.length
      if (channel.held.length > HELD_MESSAGES || channel.bytes > HELD_BYTES) socket.close()
      channel.wake()
    })
    await new Promise<void>((resolve, reject) => {
      socket.once('open', resolve)
      socket.on('error', () => reject(new Error(say().notRunning(name))))
    })
    socket.once('close', (code) => {
      channel.closed = code
      channel.wake()
    })
    this.#channels.set(id, channel)
  }

  async #next(id: string, channel: Channel, signal?: AbortSignal): Promise<PageEvents> {
    channel.wake()
    channel.used = this.#now() + EVENT_WAIT_MS
    if (!channel.held.length && channel.closed === null)
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, EVENT_WAIT_MS)
        const done = () => {
          clearTimeout(timer)
          resolve()
        }
        channel.wake = done
        signal?.addEventListener('abort', done, { once: true })
      })
    if (signal?.aborted) return { channel: id, messages: [] }
    channel.used = this.#now()
    const messages = channel.held
    channel.held = []
    channel.bytes = 0
    if (channel.closed === null) return { channel: id, messages }
    this.#drop(id)
    return { channel: null, messages }
  }

  #drop(id: string) {
    const channel = this.#channels.get(id)
    this.#channels.delete(id)
    channel?.wake()
    channel?.socket.close()
  }

  #sweep() {
    const now = this.#now()
    for (const [id, { used }] of this.#channels) if (now - used > CHANNEL_IDLE_MS) this.#drop(id)
    for (const [id, { used }] of this.#parts) if (now - used > PARTS_IDLE_MS) this.#parts.delete(id)
  }

  async #refs({ project, refs }: Request<'refs'>, signal?: AbortSignal): Promise<{ refs: PageRef[] }> {
    const wants = (...kinds: string[]) => refs.some(({ kind }) => kinds.includes(kind))
    const ids = refs.filter(({ kind }) => kind === 'asset').map(({ id }) => id)
    const [board, shots, library, assets] = await Promise.all([
      wants('panel') ? this.#link.json(Board, project, 'storyboard', 'api/storyboard', { signal }) : null,
      wants('shot', 'motion') ? this.#link.json(Shots, project, 'shotlist', 'api/shotlist', { signal }) : null,
      wants('style', 'effect') ? this.#link.json(Library, project, 'styles', 'api/library', { signal }) : null,
      ids.length
        ? this.#link.json(AssetBriefsResponse, project, 'assets', ASSET_API.briefs, {
            method: 'POST',
            body: { ids },
            signal,
          })
        : null,
    ])
    const found = refs.map(({ kind, id }): PageRef | null => {
      if (kind === 'asset') {
        const asset = assets?.assets[id]
        return asset ? { kind, id, name: asset.name } : null
      }
      if (kind === 'shot') {
        const shot = shots?.shots.find((item) => item.id === id)
        return shot ? { kind, id, name: '', number: shot.number, version: shot.version } : null
      }
      if (kind === 'motion') {
        const motion = shots?.motions.find((item) => item.id === id)
        return motion ? { kind, id, name: '', version: motion.version } : null
      }
      const list = kind === 'panel' ? board?.panels : kind === 'style' ? library?.styles : library?.effects
      const at = list?.findIndex((item) => item.id === id) ?? -1
      const item = list?.[at]
      return item
        ? { kind, id, name: item.name, version: item.version, ...(kind === 'panel' ? { number: at + 1 } : {}) }
        : null
    })
    return { refs: found.filter((ref) => ref !== null) }
  }
}
