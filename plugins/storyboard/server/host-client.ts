import {
  ASSET_API,
  ASSET_BRIEFS_LIMIT,
  ASSET_SIZE_QUERY,
  ASSET_SMALL_SIZE,
  ASSETS_PLUGIN_ID,
  type AssetBrief,
  AssetBriefsResponse,
  AssetContent,
  copyOf,
  EFFECTS_API,
  EffectId,
  EffectList,
  HOST_CLIMBS_PATH,
  HOST_PROJECTS_PATH,
  type HostClimb,
  type HostClimbsResponse,
  type HostProject,
  HostProjects,
  hostPluginPath,
  PLUGIN_TOKEN_HEADER,
  SHOTLIST_PLUGIN_ID,
  SHOTLIST_SHOTS_PATH,
  ShotListBrief,
  type ShotThumbQuery,
  STYLES_API,
  STYLES_PLUGIN_ID,
  type StyleBrief,
  type StyleCreate,
  StyleId,
  StyleList,
  StyleResponse,
  shotThumbPath,
} from '@dfs/contracts'
import type { EffectsResponse, LibraryReadyResponse, StylesResponse } from '../shared/api.ts'
import { hostClientCopy } from './copy/host-client.ts'

export const STANDALONE_LIBRARY = (): string => copyOf(hostClientCopy).noAssets
export const STANDALONE_STYLES = (): string => copyOf(hostClientCopy).noStyles
const CONTENT_KEPT_MS = 10_000

export interface HostClientOptions {
  hostUrl: string | null
  token: string | null
  fetch?: typeof fetch
  now?: () => number
}

class HostCaller {
  readonly #options: HostClientOptions
  readonly #plugin: string
  readonly #projectId: string | null
  constructor(options: HostClientOptions, plugin: string, projectId: string | null = null) {
    this.#options = options
    this.#plugin = plugin
    this.#projectId = projectId
  }

  get available() {
    return Boolean(this.#options.hostUrl && this.#options.token)
  }

  request(path: string, init: RequestInit = {}) {
    const { hostUrl, token } = this.#options
    if (!hostUrl || !token) throw new Error(copyOf(hostClientCopy).notHosted)
    return (this.#options.fetch ?? fetch)(`${hostUrl}${hostPluginPath(this.#projectId, this.#plugin, path)}`, {
      ...init,
      headers: { ...(init.headers as Record<string, string> | undefined), [PLUGIN_TOKEN_HEADER]: token },
      signal: init.signal ?? AbortSignal.timeout(15_000),
    })
  }

  async json(path: string, init?: RequestInit): Promise<unknown> {
    const res = await this.request(path, init)
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return res.json()
  }
}

export interface BriefsResult {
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

  constructor(options: HostClientOptions) {
    this.#host = new HostCaller(options, ASSETS_PLUGIN_ID)
    this.#now = options.now ?? Date.now
  }

  get available() {
    return this.#host.available
  }

  async ready(): Promise<LibraryReadyResponse> {
    if (!this.available) return { ok: false, error: STANDALONE_LIBRARY() }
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
    if (!this.available) return { ok: false, error: STANDALONE_LIBRARY(), assets: {} }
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
    return this.#image(ASSET_API.thumbnail(id, small))
  }

  frame(id: string, at: number, width: number, small = false): Promise<Response> {
    const query = new URLSearchParams({ t: String(at), w: String(width) })
    if (small) query.set(ASSET_SIZE_QUERY, ASSET_SMALL_SIZE)
    return this.#image(`${ASSET_API.frame(id)}?${query}`)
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

  #image(path: string): Promise<Response> {
    return imageThrough(this.#host, path)
  }
}

async function imageThrough(host: HostCaller, path: string): Promise<Response> {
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

export type StyleSaved = { ok: true; style: StyleBrief } | { ok: false; error: string; curating?: boolean }

export class StylesClient {
  readonly #host: HostCaller
  constructor(options: HostClientOptions) {
    this.#host = new HostCaller(options, STYLES_PLUGIN_ID)
  }

  async list(): Promise<StylesResponse> {
    if (!this.#host.available) return { ok: false, error: STANDALONE_STYLES(), styles: [] }
    try {
      const parsed = StyleList.safeParse(await this.#host.json(STYLES_API.list))
      if (!parsed.success) return { ok: false, error: copyOf(hostClientCopy).stylesBad, styles: [] }
      return { ok: true, error: null, styles: parsed.data.styles.filter((style) => !style.deleted) }
    } catch (error) {
      return { ok: false, error: copyOf(hostClientCopy).stylesFailed((error as Error).message), styles: [] }
    }
  }

  async get(id: string): Promise<StyleSaved> {
    if (!this.#host.available) return { ok: false, error: STANDALONE_STYLES() }
    try {
      const parsed = StyleResponse.safeParse(await this.#host.json(STYLES_API.item(id)))
      if (!parsed.success) return { ok: false, error: copyOf(hostClientCopy).stylesBad }
      return parsed.data.ok ? { ok: true, style: parsed.data.style } : parsed.data
    } catch (error) {
      return { ok: false, error: copyOf(hostClientCopy).stylesFailed((error as Error).message) }
    }
  }

  async lookup(ids: readonly string[]): Promise<Map<string, StyleSaved>> {
    const found = new Map<string, StyleSaved>()
    if (ids.length === 0) return found
    const listed = await this.list()
    for (const style of listed.styles) if (ids.includes(style.id)) found.set(style.id, { ok: true, style })
    await Promise.all(
      ids
        .filter((id) => !found.has(id))
        .map(async (id) => {
          found.set(
            id,
            listed.ok ? await this.get(id) : { ok: false, error: listed.error ?? copyOf(hostClientCopy).stylesDown },
          )
        }),
    )
    return found
  }

  cover(id: string): Promise<Response> {
    if (!StyleId.safeParse(id).success) return Promise.resolve(new Response(null, { status: 204 }))
    return imageThrough(this.#host, STYLES_API.shownCover(id))
  }

  async create(style: Pick<StyleCreate, 'name' | 'look' | 'coverPng'>): Promise<StyleSaved> {
    if (!this.#host.available) return { ok: false, error: STANDALONE_STYLES() }
    try {
      const raw = await this.#host.json(STYLES_API.list, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(style),
      })
      const parsed = StyleResponse.safeParse(raw)
      if (!parsed.success) return { ok: false, error: copyOf(hostClientCopy).stylesBad }
      return parsed.data.ok ? { ok: true, style: parsed.data.style } : parsed.data
    } catch (error) {
      return { ok: false, error: copyOf(hostClientCopy).stylesFailed((error as Error).message) }
    }
  }

  async effects(): Promise<EffectsResponse> {
    if (!this.#host.available) return { ok: false, error: STANDALONE_STYLES(), effects: [] }
    try {
      const parsed = EffectList.safeParse(await this.#host.json(EFFECTS_API.list))
      if (!parsed.success) return { ok: false, error: copyOf(hostClientCopy).effectsBad, effects: [] }
      return { ok: true, error: null, effects: parsed.data.effects }
    } catch (error) {
      return { ok: false, error: copyOf(hostClientCopy).effectsFailed((error as Error).message), effects: [] }
    }
  }

  effectCover(id: string): Promise<Response> {
    if (!EffectId.safeParse(id).success) return Promise.resolve(new Response(null, { status: 204 }))
    return imageThrough(this.#host, EFFECTS_API.cover(id))
  }
}

export const STANDALONE_CLIMBS = (): string => copyOf(hostClientCopy).noClimb

export class ClimbHostClient {
  readonly #options: HostClientOptions

  constructor(options: HostClientOptions) {
    this.#options = options
  }

  get available() {
    return Boolean(this.#options.hostUrl && this.#options.token)
  }

  async list(): Promise<HostClimb[]> {
    const { hostUrl, token } = this.#options
    if (!hostUrl || !token) throw new Error(STANDALONE_CLIMBS())
    const res = await (this.#options.fetch ?? fetch)(`${hostUrl}${HOST_CLIMBS_PATH}`, {
      headers: { [PLUGIN_TOKEN_HEADER]: token },
      signal: AbortSignal.timeout(10_000),
    })
    const body = (await res.json().catch(() => null)) as HostClimbsResponse | { error?: string } | null
    if (!res.ok || !body || !('climbs' in body))
      throw new Error(
        body && 'error' in body && body.error ? body.error : copyOf(hostClientCopy).consoleBad(res.status),
      )
    return body.climbs
  }
}

export class ProjectsClient {
  readonly #options: HostClientOptions

  constructor(options: HostClientOptions) {
    this.#options = options
  }

  async list(): Promise<HostProject[] | null> {
    const { hostUrl, token } = this.#options
    if (!hostUrl || !token) return null
    try {
      const res = await (this.#options.fetch ?? fetch)(`${hostUrl}${HOST_PROJECTS_PATH}`, {
        headers: { [PLUGIN_TOKEN_HEADER]: token },
        signal: AbortSignal.timeout(3000),
      })
      if (!res.ok) return null
      const parsed = HostProjects.safeParse(await res.json())
      return parsed.success ? parsed.data.projects : null
    } catch {
      return null
    }
  }
}

export const STANDALONE_SHOT_LIST = (): string => copyOf(hostClientCopy).noShotList

export type ShotsResult = { ok: true; shots: ShotListBrief['shots'] } | { ok: false; error: string }

export class ShotListClient {
  readonly #host: HostCaller
  readonly #projectId: string | null

  constructor(options: HostClientOptions, projectId: string | null) {
    this.#host = new HostCaller(options, SHOTLIST_PLUGIN_ID, projectId)
    this.#projectId = projectId
  }

  async shots(): Promise<ShotsResult> {
    if (!this.#host.available || this.#projectId === null) return { ok: false, error: STANDALONE_SHOT_LIST() }
    try {
      const parsed = ShotListBrief.safeParse(
        await this.#host.json(SHOTLIST_SHOTS_PATH, { signal: AbortSignal.timeout(10_000) }),
      )
      if (!parsed.success) return { ok: false, error: copyOf(hostClientCopy).shotListBad }
      return { ok: true, shots: parsed.data.shots }
    } catch (error) {
      return { ok: false, error: copyOf(hostClientCopy).shotListFailed((error as Error).message) }
    }
  }

  thumb(query: ShotThumbQuery): Promise<Response> {
    if (this.#projectId === null) return Promise.resolve(new Response(null, { status: 204 }))
    return imageThrough(this.#host, shotThumbPath(query))
  }
}
