import { ASSET_SIZE_QUERY, ASSET_SMALL_SIZE } from '@dfs/contracts'
import type {
  EffectsResponse,
  FilesResponse,
  LibraryReadyResponse,
  SnapshotBox,
  SnapshotResponse,
  StoryboardState,
  StyleResponse,
  StylesResponse,
  VersionsResponse,
  WriteResponse,
} from '../../../shared/api'
import type { ClimbProposalsResponse, ClimbsResponse, ItemEdits } from '../../../shared/climb'
import { appUrl, ownedUrl } from './app-url'
import { replyMessage } from './failure'

async function readJson<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(replyMessage(res.status, text))
  }
  return (await res.json()) as T
}

function get<T>(path: string, signal?: AbortSignal) {
  return fetch(appUrl(path), { cache: 'no-store', signal }).then((res) => readJson<T>(res))
}

function post<T>(path: string, body: unknown = {}) {
  return fetch(ownedUrl(path), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }).then((res) => readJson<T>(res))
}

export function fetchState() {
  return fetch(ownedUrl('api/storyboard'), { cache: 'no-store' }).then((res) => readJson<StoryboardState>(res))
}

export const postOps = (ops: unknown[], label: string) => post<WriteResponse>('api/storyboard/ops', { ops, label })
export const postUndo = () => post<WriteResponse>('api/storyboard/undo')
export const postRevert = (id: string, version: number, expected: number) =>
  post<WriteResponse>('api/storyboard/revert', { id, version, expected })
export const postSent = (through: number) => post<{ ok: true }>('api/storyboard/sent', { through })
export const postRefresh = () => post<{ ok: true }>('api/storyboard/refresh')
export const postSnapshot = (shot: string, boxes: readonly SnapshotBox[]) =>
  post<SnapshotResponse>('api/snapshots', { shot, boxes })
export const postStyle = (name: string, look: string, coverShot: string | null) =>
  post<StyleResponse>('api/styles', { name, look, coverShot })

export const fetchVersions = (id: string, signal?: AbortSignal) =>
  get<VersionsResponse>(`api/versions/${encodeURIComponent(id)}`, signal)
export const fetchLibraryReady = (signal?: AbortSignal) => get<LibraryReadyResponse>('api/library', signal)
export const fetchFiles = (query: string, signal?: AbortSignal) =>
  get<FilesResponse>(`api/files?q=${encodeURIComponent(query)}`, signal)
export const fetchStyles = () => get<StylesResponse>('api/styles')
export const fetchEffects = () => get<EffectsResponse>('api/effects')

export type ClimbWriteResponse = WriteResponse | { ok: false; error: string }
const climbPath = (id: string, action = '') => `api/climbs/${encodeURIComponent(id)}${action ? `/${action}` : ''}`
export const fetchClimbs = (signal?: AbortSignal) => get<ClimbsResponse>('api/climbs', signal)
export const fetchClimb = (id: string, round: number | null, signal?: AbortSignal) =>
  get<ClimbProposalsResponse>(`${climbPath(id)}${round === null ? '' : `?round=${round}`}`, signal)
export const postAdopt = (id: string, round: number, items: readonly string[] | null, edits: ItemEdits = {}) =>
  post<ClimbWriteResponse>(
    climbPath(id, 'adopt'),
    items === null ? { round, all: true, edits } : { round, items, edits },
  )
export const postClimbDecision = (id: string, action: 'reject' | 'restore', round: number, items: readonly string[]) =>
  post<{ ok: true } | { ok: false; error: string }>(climbPath(id, action), { round, items })

export const frameUrl = (shot: string, frame: string, version?: number) =>
  appUrl(
    `api/frames/${encodeURIComponent(shot)}?k=${encodeURIComponent(frame)}${version === undefined ? '' : `&version=${version}`}`,
  )
export const frameThumbUrl = (shot: string, frame: string, width: number) =>
  appUrl(`api/frames/${encodeURIComponent(shot)}/thumb?k=${encodeURIComponent(frame)}&w=${width}`)
const SMALL = `${ASSET_SIZE_QUERY}=${ASSET_SMALL_SIZE}`
export const assetThumbnailUrl = (id: string, small = false) =>
  appUrl(`api/library/${encodeURIComponent(id)}/thumbnail${small ? `?${SMALL}` : ''}`)
export const effectCoverUrl = (id: string) => appUrl(`api/effects/${encodeURIComponent(id)}/cover`)
export const styleCoverUrl = (id: string, version: number) =>
  appUrl(`api/styles/${encodeURIComponent(id)}/cover?v=${version}`)
export const fileThumbnailUrl = (path: string) => appUrl(`api/media/file?p=${encodeURIComponent(path)}`)

export const EVENTS_PATH = () => appUrl('api/events')
export const HEALTH_PATH = () => appUrl('api/health')
export const assetFrameUrl = (id: string, at: number, small = false) =>
  appUrl(`api/library/${encodeURIComponent(id)}/frame?t=${encodeURIComponent(String(at))}${small ? `&${SMALL}` : ''}`)
export const assetMediaUrl = (id: string) => appUrl(`api/library/${encodeURIComponent(id)}/media`)
