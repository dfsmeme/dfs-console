import path from 'node:path'
import {
  copyOf,
  EFFECT_DRAFT_SUFFIX,
  EFFECTS_API,
  EffectBench,
  type EngineProject,
  parseEffectDemoKey,
} from '@dfs/contracts'
import { effectSitesCopy } from './copy/effect-sites.ts'
import type { HostClient } from './host-client.ts'

export const EFFECT_SLUG_PREFIX = 'fx-'
export const EFFECT_PAGE = 'effect'
export const EFFECT_PARAM = 'effect'
export const STANDALONE_EFFECTS = (): string => copyOf(effectSitesCopy).needConsole
export const NOT_AN_EFFECT = (): string => copyOf(effectSitesCopy).badAddress
const STYLES = 'styles'
const DRAFT_SLUG = '-draft'
const KEEP = 16

export interface EffectSite {
  slug: string
  id: string
  draft: boolean
  name: string
  version: number | null
  root: string
  project: EngineProject
}

export function effectSlug(key: string) {
  const parsed = parseEffectDemoKey(key)
  if (!parsed) return null
  return `${EFFECT_SLUG_PREFIX}${parsed.id}${parsed.draft ? DRAFT_SLUG : ''}`
}

export function effectKeyOfSlug(slug: string) {
  if (!slug.startsWith(EFFECT_SLUG_PREFIX)) return null
  const rest = slug.slice(EFFECT_SLUG_PREFIX.length)
  const draft = rest.endsWith(DRAFT_SLUG)
  const key = draft ? `${rest.slice(0, -DRAFT_SLUG.length)}${EFFECT_DRAFT_SUFFIX}` : rest
  return parseEffectDemoKey(key) ? key : null
}

export function siteOfBench(slug: string, bench: Extract<EffectBench, { ok: true }>): EffectSite {
  const dir = path.resolve(bench.dir)
  const parent = path.dirname(dir)
  return {
    slug,
    id: bench.id,
    draft: bench.draft,
    name: bench.name,
    version: bench.version,
    root: path.dirname(parent),
    project: { engine: 'hyperframes', dir: `${path.basename(parent)}/${path.basename(dir)}` },
  }
}

export function effectSiteName(site: Pick<EffectSite, 'name' | 'draft' | 'version'>) {
  const which = site.draft
    ? copyOf(effectSitesCopy).curating
    : site.version
      ? copyOf(effectSitesCopy).version(site.version)
      : ''
  return copyOf(effectSitesCopy).siteName(site.name, which)
}

export class EffectSites {
  readonly #host: Pick<HostClient, 'call'> | null
  readonly #sites = new Map<string, EffectSite>()
  readonly #changed = new Set<(site: EffectSite) => void>()

  constructor(host: Pick<HostClient, 'call'> | null) {
    this.#host = host
  }

  site(slug: string): EffectSite | null {
    return this.#sites.get(slug) ?? null
  }

  onOpen(listener: (site: EffectSite) => void) {
    this.#changed.add(listener)
    return () => this.#changed.delete(listener)
  }

  async open(slug: string): Promise<EffectSite | string> {
    const key = effectKeyOfSlug(slug)
    const parsed = key ? parseEffectDemoKey(key) : null
    if (!parsed) return NOT_AN_EFFECT()
    if (!this.#host) return STANDALONE_EFFECTS()
    const res = await this.#host.call(null, STYLES, EFFECTS_API.bench(parsed.id, parsed.draft))
    const bench = EffectBench.safeParse(await res.json().catch(() => null))
    if (!bench.success) return copyOf(effectSitesCopy).stylesBad(res.status)
    if (!bench.data.ok) return bench.data.error
    const site = siteOfBench(slug, bench.data)
    this.#sites.delete(slug)
    this.#sites.set(slug, site)
    for (const old of this.#sites.keys()) {
      if (this.#sites.size <= KEEP) break
      this.#sites.delete(old)
    }
    for (const listener of this.#changed) listener(site)
    return site
  }
}

export function effectEntrySlug(query: URLSearchParams) {
  const key = query.get(EFFECT_PARAM)
  return key ? effectSlug(key) : null
}
