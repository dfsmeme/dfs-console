import { ASSET_SIZE_QUERY, ASSET_SMALL_SIZE } from '@dfs/contracts'
import { appUrl } from '@dfs/ui/lib/app-url'
import { fetchOwned, getJson, postJson } from '@dfs/ui/lib/plugin-api'
import type {
  PanelShotsResponse,
  StoryboardState,
  StyleResponse,
  StylesResponse,
  VersionsResponse,
  WriteResponse,
} from '../../../shared/api'
import type { ClimbProposalsResponse, ClimbsResponse, ItemEdits } from '../../../shared/climb'
import type { VisualAction, VisualsResponse } from '../../../shared/visuals'

const post = postJson

export const fetchState = () => fetchOwned<StoryboardState>('api/storyboard')

export const postOps = (ops: unknown[], label: string) => post<WriteResponse>('api/storyboard/ops', { ops, label })
export const postUndo = () => post<WriteResponse>('api/storyboard/undo')
export const postRevert = (id: string, version: number, expected: number) =>
  post<WriteResponse>('api/storyboard/revert', { id, version, expected })
export const postSeen = (ids: readonly string[] | null) =>
  post<WriteResponse>('api/storyboard/seen', ids === null ? { all: true } : { ids })
export const postSent = (through: number) => post<{ ok: true }>('api/storyboard/sent', { through })
export const postRefresh = () => post<{ ok: true }>('api/storyboard/refresh')
export const postStyle = (name: string, look: string) => post<StyleResponse>('api/styles', { name, look })

export const fetchVisuals = () => getJson<VisualsResponse>('api/visuals')
export const postVisual = (id: string, action: VisualAction) =>
  post<VisualsResponse>(`api/visuals/${encodeURIComponent(id)}`, { action })

export const fetchVersions = (id: string, signal?: AbortSignal) =>
  getJson<VersionsResponse>(`api/versions/${encodeURIComponent(id)}`, signal)
export const fetchStyles = () => getJson<StylesResponse>('api/styles')
export const shotThumbUrl = (id: string, query: string, tries: number) =>
  appUrl(`api/shots/${encodeURIComponent(id)}/thumb?${query}${tries ? `&r=${tries}` : ''}`)
export const fetchShots = (signal?: AbortSignal) => getJson<PanelShotsResponse>('api/shots', signal)

export type ClimbWriteResponse = WriteResponse | { ok: false; error: string }
const climbPath = (id: string, action = '') => `api/climbs/${encodeURIComponent(id)}${action ? `/${action}` : ''}`
export const fetchClimbs = (signal?: AbortSignal) => getJson<ClimbsResponse>('api/climbs', signal)
export const fetchClimb = (id: string, round: number | null, signal?: AbortSignal) =>
  getJson<ClimbProposalsResponse>(`${climbPath(id)}${round === null ? '' : `?round=${round}`}`, signal)
export const postAdopt = (id: string, round: number, items: readonly string[] | null, edits: ItemEdits = {}) =>
  post<ClimbWriteResponse>(
    climbPath(id, 'adopt'),
    items === null ? { round, all: true, edits } : { round, items, edits },
  )
export const postClimbDecision = (id: string, action: 'reject' | 'restore', round: number, items: readonly string[]) =>
  post<{ ok: true } | { ok: false; error: string }>(climbPath(id, action), { round, items })

const SMALL = `${ASSET_SIZE_QUERY}=${ASSET_SMALL_SIZE}`
export const assetThumbnailUrl = (id: string, small = false) =>
  appUrl(`api/library/${encodeURIComponent(id)}/thumbnail${small ? `?${SMALL}` : ''}`)
export const styleCoverUrl = (id: string, version: number) =>
  appUrl(`api/styles/${encodeURIComponent(id)}/cover?v=${version}`)

export const assetFrameUrl = (id: string, at: number, small = false) =>
  appUrl(`api/library/${encodeURIComponent(id)}/frame?t=${encodeURIComponent(String(at))}${small ? `&${SMALL}` : ''}`)
export const assetMediaUrl = (id: string) => appUrl(`api/library/${encodeURIComponent(id)}/media`)
