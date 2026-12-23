import {
  ASSET_API,
  ASSETS_PLUGIN_ID,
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
  HostVideoPlatform,
  hostVideoPlatformPath,
  PLUGIN_TOKEN_HEADER,
  SHOTLIST_PLUGIN_ID,
  SHOTLIST_SHOTS_PATH,
  ShotListBrief,
  type ShotThumbQuery,
  STYLES_API,
  STYLES_PLUGIN_ID,
  type StoreMadeRequest,
  StoreRenderResponse,
  type StyleBrief,
  type StyleCreate,
  StyleId,
  StyleList,
  StyleResponse,
  shotThumbPath,
  TOPICS_PLUGIN_ID,
  type TopicBrief,
  TopicBriefResponse,
  topicBriefPath,
  type VideoPlatform,
} from '@dfs/contracts'
import { HostCaller, type HostClientOptions, imageThrough } from '@dfs/plugin-server/host-client'
import type { EffectsResponse, StylesResponse } from '../shared/api.ts'
import { hostClientCopy } from './copy/host-client.ts'

export const STANDALONE_LIBRARY = (): string => copyOf(hostClientCopy).noAssets
export const STANDALONE_STYLES = (): string => copyOf(hostClientCopy).noStyles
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

export class TopicsClient {
  readonly #host: HostCaller
  readonly #projectId: string | null

  constructor(options: HostClientOptions, projectId: string | null) {
    this.#host = new HostCaller(options, TOPICS_PLUGIN_ID)
    this.#projectId = projectId
  }

  async brief(): Promise<TopicBrief | null> {
    if (!this.#host.available || this.#projectId === null) return null
    try {
      const answer = await this.#host.json(topicBriefPath(this.#projectId), { signal: AbortSignal.timeout(3000) })
      const { brief } = TopicBriefResponse.parse(answer)
      return brief?.projectId === this.#projectId ? brief : null
    } catch {
      return null
    }
  }
}

export class VideoClient {
  readonly #options: HostClientOptions
  readonly #assets: HostCaller

  constructor(options: HostClientOptions) {
    this.#options = options
    this.#assets = new HostCaller(options, ASSETS_PLUGIN_ID)
  }

  async platform(asked: VideoPlatform | null): Promise<HostVideoPlatform> {
    const { hostUrl, token } = this.#options
    if (!hostUrl || !token) throw new Error(copyOf(hostClientCopy).noVideo)
    const res = await (this.#options.fetch ?? fetch)(hostUrl + hostVideoPlatformPath(asked), {
      headers: { [PLUGIN_TOKEN_HEADER]: token },
      signal: AbortSignal.timeout(10_000),
    })
    if (!res.ok) throw new Error(copyOf(hostClientCopy).consoleBad(res.status))
    return HostVideoPlatform.parse(await res.json())
  }

  async store(request: StoreMadeRequest): Promise<StoreRenderResponse> {
    const answer = await this.#assets.json(ASSET_API.made, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(request),
      signal: AbortSignal.timeout(5 * 60_000),
    })
    return StoreRenderResponse.parse(answer)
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
