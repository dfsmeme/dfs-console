import {
  copyOf,
  EFFECTS_API,
  EffectId,
  EffectList,
  STORYBOARD_BRIEF_PATH,
  STORYBOARD_PLUGIN_ID,
  STYLES_PLUGIN_ID,
  StoryboardBrief,
} from '@dfs/contracts'
import { HostCaller, type HostClientOptions, imageThrough } from '@dfs/plugin-server/host-client'
import type { EffectsResponse } from '../shared/api.ts'
import { hostClientCopy } from './copy/host-client.ts'

export const STANDALONE_LIBRARY = (): string => copyOf(hostClientCopy).noAssets
export const STANDALONE_STYLES = (): string => copyOf(hostClientCopy).noStyles
export class StylesClient {
  readonly #host: HostCaller
  constructor(options: HostClientOptions) {
    this.#host = new HostCaller(options, STYLES_PLUGIN_ID)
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

export const STANDALONE_STORYBOARD = (): string => copyOf(hostClientCopy).noStoryboard

export type BriefResult = { ok: true; brief: StoryboardBrief } | { ok: false; error: string }

export class StoryboardClient {
  readonly #host: HostCaller

  readonly #projectId: string | null

  constructor(options: HostClientOptions, projectId: string | null) {
    this.#host = new HostCaller(options, STORYBOARD_PLUGIN_ID, projectId)
    this.#projectId = projectId
  }

  get available() {
    return this.#host.available && this.#projectId !== null
  }

  async brief(): Promise<BriefResult> {
    if (!this.available) return { ok: false, error: STANDALONE_STORYBOARD() }
    try {
      const parsed = StoryboardBrief.safeParse(
        await this.#host.json(STORYBOARD_BRIEF_PATH, { signal: AbortSignal.timeout(10_000) }),
      )
      if (!parsed.success) return { ok: false, error: copyOf(hostClientCopy).storyboardBad }
      return { ok: true, brief: parsed.data }
    } catch (error) {
      return { ok: false, error: copyOf(hostClientCopy).storyboardFailed((error as Error).message) }
    }
  }
}
