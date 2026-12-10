import { ENGINE_NAMES, engineDirLabel, PLUGIN_OWNER_QUERY } from '@dfs/contracts'
import type { EngineChoices, EngineEntry, EnginesState } from '../../../shared/api'
import { NO_ENGINE_SLUG, PROJECT_ENGINE_PATH } from '../../../shared/engines'

export const UI_BASE_SEGMENT = 'h'

export function isUiBase(base: string) {
  const segments = base.split('/').filter(Boolean)
  return segments.at(-1) === UI_BASE_SEGMENT && segments.at(-2) !== 'r'
}

export function uiRouteOf(pathname: string, base: string): { slug: string | null; page: string } {
  const [slug = '', page = ''] = pathname.slice(base.length).split('/')
  return { slug: slug && slug !== NO_ENGINE_SLUG ? slug : null, page }
}

export function currentEngine(state: EnginesState | null, pathname: string): EngineEntry | null {
  const project = state?.project
  return project && pathname.startsWith(`${state.base}${project.path}`) ? project : null
}

export function engineLabel({ engine, dir }: Pick<EngineEntry, 'engine' | 'dir'>) {
  return { dir: engineDirLabel(dir), engine: ENGINE_NAMES[engine] }
}

export function entryUrl(state: Pick<EnginesState, 'base'>, search: string) {
  const params = new URLSearchParams(search)
  const kept = new URLSearchParams()
  for (const name of [PLUGIN_OWNER_QUERY, 'theme']) {
    const value = params.get(name)
    if (value) kept.set(name, value)
  }
  const query = kept.toString()
  return `${state.base}${query ? `?${query}` : ''}`
}

async function jsonOf<T>(res: Response): Promise<T> {
  const body = (await res.json().catch(() => null)) as (T & { error?: string }) | null
  if (!res.ok || !body) throw new Error(body?.error ?? `${res.status} ${res.statusText}`)
  return body
}

export async function fetchEngineChoices(base: string, signal?: AbortSignal) {
  return jsonOf<EngineChoices>(await fetch(`${base}${PROJECT_ENGINE_PATH}`, { signal }))
}

export async function chooseEngine(base: string, choice: Pick<EngineEntry, 'engine' | 'dir'>) {
  const res = await fetch(`${base}${PROJECT_ENGINE_PATH}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(choice),
  })
  return jsonOf<EnginesState>(res)
}
