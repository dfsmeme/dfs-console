import { existsSync } from 'node:fs'
import path from 'node:path'
import {
  ASSET_API,
  ASSET_ITEM_KEY,
  ASSETS_PLUGIN_ID,
  AssetCardResponse,
  type CitationSource,
  copyOf,
  type Language,
  localized,
  PLUGIN_TOKEN_HEADER,
  pluginBase,
} from '@dfs/contracts'
import { assetCardsAgentText } from '../agent-text/threads/asset-cards.ts'
import { assetCardsCopy } from '../copy/threads/asset-cards.ts'
import type { PluginHost } from '../plugins/host.ts'

export type FreshCard = { ok: true; title: string; text: string } | { ok: false; error: string; gone: boolean }

export interface FreshCards {
  fresh(projectId: string, source: CitationSource, language: Language): Promise<FreshCard>
}

export interface AssetCardsOptions {
  host: Pick<PluginHost, 'plugins' | 'ensureStarted' | 'acquire'>
  projectDir: (projectId: string) => string | null
  timeoutMs?: number
}

interface DetailUse {
  projectId?: unknown
  path?: unknown
}

export class AssetCards implements FreshCards {
  readonly #options: AssetCardsOptions

  constructor(options: AssetCardsOptions) {
    this.#options = options
  }

  async #get(url: string, token: string) {
    const res = await fetch(url, {
      headers: { [PLUGIN_TOKEN_HEADER]: token },
      signal: AbortSignal.timeout(this.#options.timeoutMs ?? 10_000),
    })
    if (!res.ok) {
      await res.body?.cancel()
      throw new Error(`HTTP ${res.status}`)
    }
    return res.json() as Promise<unknown>
  }

  async fresh(projectId: string, source: CitationSource, language: Language): Promise<FreshCard> {
    const copy = copyOf(assetCardsCopy)
    const id = source.params[ASSET_ITEM_KEY]
    const plugin = this.#options.host.plugins.find((candidate) => candidate.manifest.id === ASSETS_PLUGIN_ID)
    if (source.window !== ASSETS_PLUGIN_ID || !id) return { ok: false, error: copy.notAsset, gone: false }
    if (!plugin) return { ok: false, error: copy.noLibrary, gone: false }
    const name = localized(plugin.manifest.name)
    let reason = ''
    try {
      const status = await this.#options.host.ensureStarted(null, ASSETS_PLUGIN_ID)
      reason = status?.reason ?? ''
    } catch (error) {
      reason = (error as Error).message
    }
    const target = this.#options.host.acquire(null, ASSETS_PLUGIN_ID)
    if (!target) return { ok: false, error: copy.notRunning(name, reason), gone: false }
    const base = `http://127.0.0.1:${target.port}${pluginBase(null, ASSETS_PLUGIN_ID)}`
    try {
      const parsed = AssetCardResponse.safeParse(
        await this.#get(`${base}${ASSET_API.card(id, projectId, language)}`, target.token),
      )
      if (!parsed.success) return { ok: false, error: copy.badAnswer(name), gone: false }
      const card = parsed.data.card
      if (!card) return { ok: false, error: copy.gone, gone: true }
      const missing = await this.#missing(base, target.token, id, projectId).catch(() => [])
      const say = assetCardsAgentText[language]
      const text = missing.length ? [card.text, say.notPulled(missing.join(say.separator))].join('\n') : card.text
      return { ok: true, title: card.title, text }
    } catch (error) {
      return { ok: false, error: copy.unreachable(name, (error as Error).message), gone: false }
    }
  }

  async #missing(base: string, token: string, id: string, projectId: string) {
    const dir = this.#options.projectDir(projectId)
    if (!dir) return []
    const body = (await this.#get(`${base}${ASSET_API.asset(id)}`, token)) as {
      asset?: { usedBy?: DetailUse[] } | null
    }
    return (body.asset?.usedBy ?? [])
      .filter((use) => use.projectId === projectId && typeof use.path === 'string')
      .map((use) => use.path as string)
      .filter((relative) => !existsSync(path.join(dir, ...relative.split('/'))))
  }
}
