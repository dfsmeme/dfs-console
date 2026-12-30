import {
  ASSET_API,
  ASSET_BRIEFS_LIMIT,
  ASSET_SIZE_QUERY,
  ASSET_SMALL_SIZE,
  ASSETS_PLUGIN_ID,
  type AssetBrief,
  AssetBriefsResponse,
  AssetContent,
  AssetWords,
  copyOf,
  HOST_PROJECTS_PATH,
  type HostProject,
  HostProjects,
  hostPluginPath,
  PLUGIN_TOKEN_HEADER,
} from '@dfs/contracts'
import { hostClientCopy } from './copy/host-client.ts'

const CONTENT_KEPT_MS = 10_000

export interface HostClientOptions {
  hostUrl: string | null
  token: string | null
  fetch?: typeof fetch
  now?: () => number
}

export class HostApi {
  readonly #options: HostClientOptions
  readonly #notHosted: () => string

  constructor(options: HostClientOptions, notHosted = (): string => copyOf(hostClientCopy).notHosted) {
    this.#options = options
    this.#notHosted = notHosted
  }

  get available() {
    return Boolean(this.#options.hostUrl && this.#options.token)
  }

  async get(path: string, init: RequestInit = {}) {
    const { hostUrl, token } = this.#options
    if (!hostUrl || !token) throw new Error(this.#notHosted())
    const headers = new Headers(init.headers)
    headers.set(PLUGIN_TOKEN_HEADER, token)
    return (this.#options.fetch ?? fetch)(`${hostUrl.replace(/\/+$/, '')}${path}`, { ...init, headers })
  }

  post(path: string, body: unknown, signal?: AbortSignal) {
    const headers = { 'content-type': 'application/json' }
    return this.get(path, { method: 'POST', headers, body: JSON.stringify(body), signal })
  }

  callPlugin(projectId: string | null, pluginId: string, path: string, init?: RequestInit) {
    return this.get(hostPluginPath(projectId, pluginId, path), init)
  }

  async projects(timeoutMs: number): Promise<HostProject[]> {
    const res = await this.get(HOST_PROJECTS_PATH, { signal: AbortSignal.timeout(timeoutMs) })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return HostProjects.parse(await res.json()).projects
  }
}

export class HostCaller {
  readonly #host: HostApi
  readonly #plugin: string
  readonly #projectId: string | null
  constructor(options: HostClientOptions, plugin: string, projectId: string | null = null) {
    this.#host = new HostApi(options)
    this.#plugin = plugin
    this.#projectId = projectId
  }

  get available() {
    return this.#host.available
  }

  request(path: string, init: RequestInit = {}) {
    const signal = init.signal ?? AbortSignal.timeout(15_000)
    return this.#host.callPlugin(this.#projectId, this.#plugin, path, { ...init, signal })
  }

  async json(path: string, init?: RequestInit): Promise<unknown> {
    const res = await this.request(path, init)
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return res.json()
  }
}

interface BriefsResult {
  ok: boolean
  error: string | null
  assets: Record<string, AssetBrief | null>
}

const MEDIA_REQUEST_HEADERS = ['range', 'if-range', 'if-none-match'] as const
const MEDIA_RESPONSE_HEADERS = [
  'content-type',
  'content-length',
  'content-range',
  'accept-ranges',
  'etag',
  'last-modified',
] as const

export class LibraryClient {
  readonly #host: HostCaller
  readonly #now: () => number
  readonly #contents = new Map<string, { at: number; content: AssetContent }>()
  readonly #unavailable: () => string

  constructor(options: HostClientOptions, unavailable: () => string) {
    this.#unavailable = unavailable
    this.#host = new HostCaller(options, ASSETS_PLUGIN_ID)
    this.#now = options.now ?? Date.now
  }

  get available() {
    return this.#host.available
  }

  async ready() {
    if (!this.available) return { ok: false, error: this.#unavailable() }
    try {
      await this.#host.json(ASSET_API.health)
      return { ok: true, error: null }
    } catch (error) {
      return { ok: false, error: copyOf(hostClientCopy).assetsFailed((error as Error).message) }
    }
  }

  async briefs(ids: readonly string[]): Promise<BriefsResult> {
    const wanted = [...new Set(ids)]
    if (wanted.length === 0) return { ok: true, error: null, assets: {} }
    if (!this.available) return { ok: false, error: this.#unavailable(), assets: {} }
    try {
      const assets: Record<string, AssetBrief | null> = {}
      for (let at = 0; at < wanted.length; at += ASSET_BRIEFS_LIMIT) {
        const raw = await this.#host.json(ASSET_API.briefs, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ ids: wanted.slice(at, at + ASSET_BRIEFS_LIMIT) }),
        })
        const parsed = AssetBriefsResponse.safeParse(raw)
        if (!parsed.success) return { ok: false, error: copyOf(hostClientCopy).assetsBad, assets: {} }
        Object.assign(assets, parsed.data.assets)
      }
      return { ok: true, error: null, assets }
    } catch (error) {
      return { ok: false, error: copyOf(hostClientCopy).assetsFailed((error as Error).message), assets: {} }
    }
  }

  async words(id: string): Promise<AssetWords> {
    if (!this.available) return []
    try {
      return AssetWords.parse(await this.#host.json(ASSET_API.words(id)))
    } catch {
      return []
    }
  }

  async content(id: string): Promise<AssetContent | null> {
    const kept = this.#contents.get(id)
    if (kept && this.#now() - kept.at < CONTENT_KEPT_MS) return kept.content
    if (!this.available) return null
    try {
      const parsed = AssetContent.safeParse(await this.#host.json(ASSET_API.content(id)))
      if (!parsed.success) return null
      this.#contents.set(id, { at: this.#now(), content: parsed.data })
      return parsed.data
    } catch {
      return null
    }
  }

  thumbnail(id: string, small = false): Promise<Response> {
    return imageThrough(this.#host, ASSET_API.thumbnail(id, small))
  }

  frame(id: string, at: number, width: number, small = false): Promise<Response> {
    const query = new URLSearchParams({ t: String(at), w: String(width) })
    if (small) query.set(ASSET_SIZE_QUERY, ASSET_SMALL_SIZE)
    return imageThrough(this.#host, `${ASSET_API.frame(id)}?${query}`)
  }

  async media(id: string, request: Request): Promise<Response> {
    if (!this.available) return new Response(null, { status: 204 })
    const headers = Object.fromEntries(
      MEDIA_REQUEST_HEADERS.flatMap((name) => {
        const value = request.headers.get(name)
        return value === null ? [] : [[name, value]]
      }),
    )
    try {
      for (const path of [ASSET_API.preview(id), ASSET_API.file(id)]) {
        const res = await this.#host.request(path, { headers, signal: request.signal })
        if (res.status === 204) continue
        const kept = new Headers({
          'Cache-Control': 'private, max-age=300',
          'Content-Security-Policy': 'sandbox',
          'X-Content-Type-Options': 'nosniff',
        })
        for (const name of MEDIA_RESPONSE_HEADERS) {
          const value = res.headers.get(name)
          if (value !== null) kept.set(name, value)
        }
        return new Response(res.body, { status: res.status, headers: kept })
      }
      return new Response(null, { status: 204 })
    } catch {
      return new Response(null, { status: 204 })
    }
  }
}

export async function imageThrough(host: HostCaller, path: string): Promise<Response> {
  if (!host.available) return new Response(null, { status: 204 })
  try {
    const res = await host.request(path)
    if (res.status !== 200 || !res.body) return new Response(null, { status: 204 })
    const headers = new Headers({
      'Cache-Control': 'private, max-age=300',
      'Content-Security-Policy': 'sandbox',
      'X-Content-Type-Options': 'nosniff',
    })
    const type = res.headers.get('content-type')
    if (type) headers.set('content-type', type)
    return new Response(res.body, { status: 200, headers })
  } catch {
    return new Response(null, { status: 204 })
  }
}
