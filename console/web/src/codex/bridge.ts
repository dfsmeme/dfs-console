import { splitPluginPath } from '@dfs/contracts'
import {
  PAGE_BODY_PART,
  PAGE_PLUGINS,
  PANEL_MEDIA_CHUNK,
  PANEL_TOOLS,
  type PageAnswer,
  type PageEvents,
  type PagePlugin,
  type PageSource,
} from '../../../shared/codex-panel'
import { base64Of, bytesOf, type PanelClient } from './data'

const PARTS_AT_ONCE = 3
const MEDIA_AT_ONCE = 3

export interface Address {
  project: string | null
  plugin: PagePlugin
  path: string
}

export interface Sending {
  method?: string
  headers?: Record<string, string>
  body?: Uint8Array<ArrayBuffer> | null
  onSent?: (bytes: number) => void
}

export function addressOf(url: URL, origin: string): Address | null {
  if (url.origin !== origin) return null
  const found = splitPluginPath(url.pathname)
  const plugin = PAGE_PLUGINS.find((id) => id === found?.pluginId)
  return found && plugin
    ? { project: found.projectId, plugin, path: found.suffix.replace(/^\//, '') + url.search }
    : null
}

async function inTurns(count: number, atOnce: number, run: (index: number) => Promise<void>) {
  let next = 0
  const work = async () => {
    while (next < count) {
      const index = next
      next += 1
      await run(index)
    }
  }
  await Promise.all(Array.from({ length: Math.min(count, atOnce) }, work))
}

export class PluginBridge {
  readonly #client: PanelClient
  readonly #sources = new Map<PagePlugin, { script: string; style: string; stamp: string }>()

  constructor(client: PanelClient) {
    this.#client = client
  }

  async source(project: string | null, plugin: PagePlugin) {
    const known = this.#sources.get(plugin)
    const reply = await this.#client.call<PageSource>(PANEL_TOOLS.page, {
      project,
      plugin,
      stamp: known?.stamp ?? null,
    })
    if (known && reply.stamp === known.stamp) return known
    const next = { stamp: reply.stamp, script: reply.script ?? '', style: reply.style ?? '' }
    this.#sources.set(plugin, next)
    return next
  }

  async send({ project, plugin, path }: Address, { method = 'GET', headers = {}, body = null, onSent }: Sending = {}) {
    let parts: string | null = null
    if (body && body.length > PAGE_BODY_PART) {
      parts = crypto.randomUUID()
      const count = Math.ceil(body.length / PAGE_BODY_PART)
      let sent = 0
      await inTurns(count, PARTS_AT_ONCE, async (index) => {
        const piece = body.subarray(index * PAGE_BODY_PART, (index + 1) * PAGE_BODY_PART)
        await this.#client.call(PANEL_TOOLS.part, { parts, index, count, body: base64Of(piece) })
        sent += piece.length
        onSent?.(sent)
      })
    }
    const answer = await this.#client.call<PageAnswer>(PANEL_TOOLS.fetch, {
      project,
      plugin,
      method,
      path,
      headers,
      ...(parts ? { parts } : body ? { body: base64Of(body) } : {}),
    })
    if (body) onSent?.(body.length)
    return { status: answer.status, headers: answer.headers, bytes: bytesOf(answer.body) }
  }

  async file(address: Address, onShare: (share: number) => void = () => {}, signal?: AbortSignal): Promise<Blob> {
    const read = async (from: number) => {
      const answer = await this.send(address, { headers: { range: `bytes=${from}-` } })
      signal?.throwIfAborted()
      if (answer.status >= 300 || !answer.bytes.length) throw new Error(new TextDecoder().decode(answer.bytes))
      return answer
    }
    const first = await read(0)
    const type = first.headers['content-type'] ?? ''
    const size = Number(/\/(\d+)$/.exec(first.headers['content-range'] ?? '')?.[1] ?? 0)
    if (first.status !== 206 || size <= first.bytes.length) return new Blob([first.bytes], { type })
    const pieces: Uint8Array<ArrayBuffer>[] = [first.bytes]
    let got = first.bytes.length
    onShare(got / size)
    await inTurns(Math.ceil(size / PANEL_MEDIA_CHUNK) - 1, MEDIA_AT_ONCE, async (index) => {
      const piece = await read((index + 1) * PANEL_MEDIA_CHUNK)
      pieces[index + 1] = piece.bytes
      got += piece.bytes.length
      onShare(got / size)
    })
    if (got !== size) throw new Error('incomplete')
    return new Blob(pieces, { type })
  }

  events({ project, plugin }: Address, channel: string | null, close = false) {
    return this.#client.call<PageEvents>(PANEL_TOOLS.events, { project, plugin, channel, close })
  }
}

function onceVisible() {
  return new Promise<void>((resolve) => {
    if (document.visibilityState !== 'hidden') return resolve()
    const check = () => {
      if (document.visibilityState === 'hidden') return
      document.removeEventListener('visibilitychange', check)
      resolve()
    }
    document.addEventListener('visibilitychange', check)
  })
}

export class BridgeSocket {
  readyState = 0
  onopen: (() => void) | null = null
  onmessage: ((message: { data: unknown }) => void) | null = null
  onclose: ((event: { code: number }) => void) | null = null
  readonly #bridge: Pick<PluginBridge, 'events'>
  readonly #address: Address
  #channel: string | null = null

  constructor(bridge: Pick<PluginBridge, 'events'>, address: Address) {
    this.#bridge = bridge
    this.#address = address
    void this.#run()
  }

  close() {
    if (this.readyState === 3) return
    this.readyState = 3
    if (this.#channel) void this.#bridge.events(this.#address, this.#channel, true).catch(() => {})
  }

  async #run() {
    let code = 1006
    try {
      const opened = await this.#bridge.events(this.#address, null)
      this.#channel = opened.channel
      if (this.#closed()) {
        if (opened.channel) await this.#bridge.events(this.#address, opened.channel, true)
        return
      }
      this.readyState = 1
      this.onopen?.()
      while (this.#channel && !this.#closed()) {
        await onceVisible()
        if (this.#closed()) return
        const { channel, messages } = await this.#bridge.events(this.#address, this.#channel)
        if (this.#closed()) return
        this.onmessage?.({ data: null })
        for (const data of messages) this.onmessage?.({ data })
        this.#channel = channel
      }
      code = 1001
    } catch {}
    if (this.#closed()) return
    this.readyState = 3
    this.onclose?.({ code })
  }

  #closed() {
    return this.readyState === 3
  }
}
