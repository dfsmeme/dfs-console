import { ASSET_KINDS, type AssetKind, copyOf, PLUGIN_OWNER_QUERY, PLUGIN_PROJECT_QUERY } from '@dfs/contracts'
import { ASSET_SHOWS, type AssetShow } from '../../../shared/api'
import { type AssetOrder, DEFAULT_ORDER, sortParams } from '../../../shared/asset-sort'
import { viewStateCopy } from '../copy/lib/view-state'

export interface PlaySegment {
  start: number
  end: number
}

export interface ViewState {
  project: string | null
  scope: 'project' | 'all'
  filterProject: string | null
  source?: string | null
  folder?: string | null
  show: AssetShow | null
  collection: string | null
  kind: AssetKind | null
  query: string
  asset: string | null
  segment: PlaySegment | null
}

const SEGMENT_KEYS = ['from', 'to'] as const

export function segmentOf(params: { get(key: string): string | null | undefined }): PlaySegment | null {
  const [start, end] = SEGMENT_KEYS.map((key) => {
    const text = params.get(key)
    return text ? Number(text) : Number.NaN
  })
  if (start === undefined || end === undefined || !Number.isFinite(start) || !Number.isFinite(end)) return null
  return start >= 0 && end > start ? { start, end } : null
}

function isKind(value: string | null): value is AssetKind {
  return value !== null && (ASSET_KINDS as readonly string[]).includes(value)
}

export function asksUnused(state: Pick<ViewState, 'show' | 'collection'>) {
  return state.show === 'unused' && state.collection === null
}

export function readViewState(search: string): ViewState {
  const params = new URLSearchParams(search)
  const project = params.get(PLUGIN_PROJECT_QUERY)
  const kind = params.get('kind')
  return {
    project: project || null,
    scope: project && params.get('scope') !== 'all' ? 'project' : 'all',
    source: params.get('source') || null,
    folder: params.get('folder') || null,
    filterProject: params.get('in') || null,
    show: ASSET_SHOWS.find((show) => show === params.get('show')) ?? null,
    collection: params.get('collection') || null,
    kind: isKind(kind) ? kind : null,
    query: params.get('q') ?? '',
    asset: params.get('asset') || null,
    segment: params.get('asset') ? segmentOf(params) : null,
  }
}

export function writeViewState(state: ViewState, search = '') {
  const params = new URLSearchParams(search)
  const set = (key: string, value: string | null) => {
    if (value) params.set(key, value)
    else params.delete(key)
  }
  set(PLUGIN_PROJECT_QUERY, state.project)
  set('scope', state.project && state.scope === 'all' ? 'all' : null)
  set('in', state.scope === 'all' ? state.filterProject : null)
  set('show', state.collection ? null : state.show)
  set('collection', state.collection)
  set('source', state.source ?? null)
  set('folder', state.source ? (state.folder ?? null) : null)
  set('kind', state.kind)
  set('q', state.query.trim() || null)
  set('asset', state.asset)
  for (const key of SEGMENT_KEYS) params.delete(key)
  const text = params.toString()
  return text ? `?${text}` : ''
}

const SHOWN_KEYS = ['source', 'folder', 'in', 'show', 'collection', 'kind', 'q', 'asset'] as const

export function shownParams(state: ViewState) {
  const params = new URLSearchParams(writeViewState(state))
  return Object.fromEntries(SHOWN_KEYS.flatMap((key) => (params.has(key) ? [[key, params.get(key) ?? '']] : [])))
}

export function panelParams(state: ViewState) {
  return { ...shownParams(state), scope: state.scope }
}

export function listQuery(state: ViewState, order: AssetOrder = DEFAULT_ORDER) {
  const params = new URLSearchParams()
  const project = state.scope === 'project' ? state.project : state.filterProject
  if (project) params.set('project', project)
  if (state.collection) params.set('collection', state.collection)
  else if (state.show) params.set('show', state.show)
  if (state.source) {
    params.set('source', state.source)
    if (state.folder) params.set('folder', state.folder)
  }
  if (state.kind) params.set('kind', state.kind)
  if (state.query.trim()) params.set('q', state.query.trim())
  if (state.project) params.set('current', state.project)
  for (const [key, value] of sortParams(order)) params.set(key, value)
  return params.toString()
}

export function opensAsPage(embedded: boolean, search: string) {
  return !embedded || !new URLSearchParams(search).has(PLUGIN_OWNER_QUERY)
}

export function asLibrary(state: ViewState): ViewState {
  return state.project && state.scope === 'project' ? { ...state, scope: 'all', filterProject: state.project } : state
}

export function picksFromLibrary(search: string) {
  return new URLSearchParams(search).get('picking') === '1'
}

export function missingAssetLines(id: string | null) {
  return [id ? copyOf(viewStateCopy).mayBeDeleted(id) : copyOf(viewStateCopy).mayBeDeletedPlain]
}
