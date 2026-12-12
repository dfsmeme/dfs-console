import { appUrl } from '@dfs/ui/lib/app-url'
import { fetchOwned, getJson, postJson } from '@dfs/ui/lib/plugin-api'
import type { ShotListState, SnapshotBox, SnapshotResponse, VersionsResponse, WriteResponse } from '../../../shared/api'

export const fetchState = () => fetchOwned<ShotListState>('api/shotlist')
export const postOps = (ops: unknown[], label: string) => postJson<WriteResponse>('api/shotlist/ops', { ops, label })
export const postUndo = () => postJson<WriteResponse>('api/shotlist/undo')
export const postRevert = (id: string, version: number, expected: number) =>
  postJson<WriteResponse>('api/shotlist/revert', { id, version, expected })
export const postSeen = (ids: readonly string[] | null) =>
  postJson<WriteResponse>('api/shotlist/seen', ids === null ? { all: true } : { ids })
export const postSent = (through: number) => postJson<{ ok: true }>('api/shotlist/sent', { through })
export const postRefresh = () => postJson<{ ok: true }>('api/shotlist/refresh')
export const postSnapshot = (shot: string, boxes: readonly SnapshotBox[]) =>
  postJson<SnapshotResponse>('api/snapshots', { shot, boxes })

export const fetchVersions = (id: string, signal?: AbortSignal) =>
  getJson<VersionsResponse>(`api/versions/${encodeURIComponent(id)}`, signal)

export const frameUrl = (shot: string, frame: string, version?: number) =>
  appUrl(
    `api/frames/${encodeURIComponent(shot)}?k=${encodeURIComponent(frame)}${version === undefined ? '' : `&version=${version}`}`,
  )
export const frameThumbUrl = (shot: string, frame: string, width: number) =>
  appUrl(`api/frames/${encodeURIComponent(shot)}/thumb?k=${encodeURIComponent(frame)}&w=${width}`)
