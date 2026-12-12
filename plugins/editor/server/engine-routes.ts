import type { EngineProject } from '@dfs/contracts'
import { splitUrl } from '@dfs/plugin-server/routing'
import { NO_ENGINE_SLUG } from '../shared/engines.ts'
import { ENGINE_PREFIXES, enginePath } from './engines.ts'

const PAGES = ['', 'viewer', 'renders', 'climb', 'effect'] as const
export type EntryPage = (typeof PAGES)[number]

export type EngineRoute =
  | { kind: 'remotion'; slug: string; prefix: string; inner: string }
  | { kind: 'ui'; slug: string | null; prefix: string; inner: string }
  | { kind: 'entry'; page: EntryPage }
  | { kind: 'root' }

export function routeOf(inner: string): EngineRoute {
  const { pathname, query } = splitUrl(inner)
  const [, first = '', slug = ''] = pathname.split('/')
  const strip = (prefix: string) => `${pathname.slice(prefix.length - 1) || '/'}${query ? `?${query}` : ''}`
  if (first === ENGINE_PREFIXES.remotion && slug) {
    const prefix = `/${first}/${slug}/`
    return { kind: 'remotion', slug, prefix, inner: strip(prefix) }
  }
  if (first === ENGINE_PREFIXES.hyperframes) {
    const prefix = `/${first}/`
    return { kind: 'ui', slug: slug || null, prefix, inner: strip(prefix) }
  }
  const page = PAGES.find((name) => pathname === `/${name}` || pathname === `/${name}/`)
  return page === undefined ? { kind: 'root' } : { kind: 'entry', page }
}

export function entryLocation(inner: string, page: EntryPage, base: string, project: EngineProject | null) {
  const query = new URLSearchParams(splitUrl(inner).query)
  const target = project ? enginePath(project) : `${ENGINE_PREFIXES.hyperframes}/${NO_ENGINE_SLUG}/`
  const search = query.toString()
  return `${base}${target}${page}${search ? `?${search}` : ''}`
}
