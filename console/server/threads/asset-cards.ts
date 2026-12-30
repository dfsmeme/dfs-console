import { realpathSync, statSync } from 'node:fs'
import {
  ASSET_API,
  ASSET_ITEM_KEY,
  ASSETS_PLUGIN_ID,
  AssetCardResponse,
  type CitationSource,
  copyOf,
  isAssetPath,
  type Language,
  localized,
  PLUGIN_TOKEN_HEADER,
  pluginBase,
} from '@dfs/contracts'
import { z } from 'zod'
import { assetCardsAgentText } from '../agent-text/threads/asset-cards.ts'
import { assetCardsCopy } from '../copy/threads/asset-cards.ts'
import { hostPathOf, readableSegments, realRoot } from '../file-listing.ts'
import type { PluginHost } from '../plugins/host.ts'
import { isInside } from '../projects.ts'

export type FreshCard = { ok: true; title: string; text: string } | { ok: false; error: string; gone: boolean }

export interface FreshCards {
  fresh(projectId: string, source: CitationSource, language: Language): Promise<FreshCard>
}

export interface AssetCardsOptions {
  host: Pick<PluginHost, 'plugins' | 'ensureStarted' | 'acquire'>
  projectDir: (projectId: string) => string | null
  timeoutMs?: number
}

const AssetUses = z.object({
  asset: z.object({ usedBy: z.array(z.object({ projectId: z.string(), path: z.string() })) }),
})

function placement(dir: string, relative: string): 'here' | 'missing' | 'unknown' {
  const segments = isAssetPath(relative) ? readableSegments(relative) : null
  if (!segments) return 'unknown'
  const root = realRoot(dir)
  try {
    const file = realpathSync(hostPathOf(root, segments))
    return isInside(file, root) && statSync(file).isFile() ? 'here' : 'unknown'
  } catch (error) {
    return ['ENOENT', 'ENOTDIR'].includes((error as NodeJS.ErrnoException).code ?? '') ? 'missing' : 'unknown'
  }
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
      const dir = this.#options.projectDir(projectId)
      const paths = dir && (parsed.data.paths ?? (await this.#listedPaths(base, target.token, id, projectId)))
      const say = assetCardsAgentText[language]
      const found = dir && paths ? paths.map((relative) => ({ relative, state: placement(dir, relative) })) : null
      const missing = found?.filter(({ state }) => state === 'missing').map(({ relative }) => relative) ?? []
      const text = [
        card.text,
        ...(missing.length ? [say.notPulled(missing.join(say.separator))] : []),
        ...(!found || found.some(({ state }) => state === 'unknown') ? [say.placementUnknown] : []),
      ].join('\n')
      return { ok: true, title: card.title, text }
    } catch (error) {
      return { ok: false, error: copy.unreachable(name, (error as Error).message), gone: false }
    }
  }

  async #listedPaths(base: string, token: string, id: string, projectId: string) {
    const body = AssetUses.safeParse(await this.#get(`${base}${ASSET_API.asset(id)}`, token).catch(() => null))
    return body.success
      ? body.data.asset.usedBy.filter((use) => use.projectId === projectId).map((use) => use.path)
      : null
  }
}
