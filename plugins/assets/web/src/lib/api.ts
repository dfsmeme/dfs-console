import {
  type AddProjectAssetResponse,
  ASSET_API,
  type AssetConflict,
  type AssetPlacesResponse,
  type RemoveProjectAssetResponse,
} from '@dfs/contracts'
import { appUrl } from '@dfs/ui/lib/app-url'
import { openEventSocket, shareWhileShown } from '@dfs/ui/lib/event-socket'
import { useEffect, useRef, useSyncExternalStore } from 'react'
import type {
  AssetDeleteResponse,
  AssetDetailResponse,
  AssetEditResponse,
  AssetItem,
  AssetKind,
  AssetList,
  AssetsDeleteResponse,
  AssetUsesResponse,
  AssignCollectionsBody,
  BrowseResponse,
  CollectionResponse,
  DeletePlan,
  ImportJob,
  ProjectRefName,
  ProjectRefs,
  ProjectUses,
  RemoteAssetsResponse,
  RemotePreviewStatus,
  ServerEvent,
  ServerEventType,
  SourceAction,
  SourceResponse,
  StartImportResponse,
  UnusedCount,
} from '../../../shared/api'
import type { OfflineReply, OfflineRequest } from '../../../shared/offline'
import { LibraryFeed } from './library-feed'
import { getJson, sendJson } from './request'

export async function offlineAction(body: OfflineRequest) {
  const result = await sendJson<OfflineReply>('POST', 'api/offline', body)
  if (!result.ok) throw new Error(result.error)
  return result
}
export function fetchAssets(query: string, signal?: AbortSignal) {
  return getJson<AssetList>(`api/assets${query ? `?${query}` : ''}`, signal)
}

export function fetchAssetDetail(id: string, signal?: AbortSignal) {
  return getJson<AssetDetailResponse>(`api/assets/${encodeURIComponent(id)}`, signal)
}

export function fetchAsset(id: string) {
  return fetchAssetDetail(id).then((body) => body.asset)
}

export function editAsset(id: string, patch: { name?: string; kind?: AssetKind }) {
  return sendJson<AssetEditResponse>('PATCH', `api/assets/${encodeURIComponent(id)}`, patch)
}

export function deleteAsset(id: string) {
  return sendJson<AssetDeleteResponse>('DELETE', `api/assets/${encodeURIComponent(id)}`)
}

export function fetchUnusedCount(query: string, signal?: AbortSignal) {
  return getJson<UnusedCount>(`api/unused-count${query ? `?${query}` : ''}`, signal)
}

export function fetchExisting(ids: readonly string[]) {
  return sendJson<{ ids: string[] }>('POST', 'api/assets/existing', { ids }).then((body) => body.ids)
}

export function favoriteAssets(ids: readonly string[], favorite: boolean) {
  return sendJson<{ ok: true }>('POST', 'api/assets/favorite', { ids, favorite })
}

export function fetchDeletePlan(ids: readonly string[]) {
  return sendJson<DeletePlan>('POST', 'api/assets/delete-plan', { ids })
}

export function deleteAssets(ids: readonly string[]) {
  return sendJson<AssetsDeleteResponse>('POST', 'api/assets/delete', { ids })
}

export function createCollection(name: string) {
  return sendJson<CollectionResponse>('POST', 'api/collections', { name })
}

export function renameCollection(id: string, name: string) {
  return sendJson<CollectionResponse>('PATCH', `api/collections/${encodeURIComponent(id)}`, { name })
}

export function deleteCollection(id: string) {
  return sendJson<{ ok: true }>('DELETE', `api/collections/${encodeURIComponent(id)}`)
}

export function assignCollections(body: AssignCollectionsBody) {
  return sendJson<CollectionResponse>('POST', 'api/collections/assign', body)
}

export function fetchAssetUses(ids: readonly string[]) {
  return sendJson<AssetUsesResponse>('POST', 'api/assets/uses', { ids })
}

export function fetchProjectRefs(projectId: string, signal?: AbortSignal) {
  return getJson<ProjectRefs>(`api/refs?project=${encodeURIComponent(projectId)}`, signal)
}

export type AssetPlaces = AssetPlacesResponse & { error: string | null; sameDisk: boolean | null }

export function fetchAssetPlaces(projectId: string, signal?: AbortSignal) {
  return getJson<AssetPlaces>(`api/asset-places?project=${encodeURIComponent(projectId)}`, signal)
}

export function addToProject(id: string, projectId: string, path: string, conflict?: AssetConflict) {
  return sendJson<AddProjectAssetResponse>('POST', `api/assets/${encodeURIComponent(id)}/add-to-project`, {
    projectId,
    path,
    ...(conflict ? { conflict } : {}),
  })
}

export function removeFromProject(id: string, projectId: string, path: string) {
  return sendJson<RemoveProjectAssetResponse>('POST', `api/assets/${encodeURIComponent(id)}/remove-from-project`, {
    projectId,
    path,
  })
}

export function fetchProjectUses(projectId: string, signal?: AbortSignal) {
  return getJson<ProjectUses>(`api/project-uses?project=${encodeURIComponent(projectId)}`, signal)
}

export function fetchFolderAssets(folder: string, source?: string, signal?: AbortSignal) {
  const params = new URLSearchParams({ folder })
  if (source) params.set('source', source)
  return getJson<{ assets: AssetItem[] }>(`api/folder-assets?${params}`, signal).then((body) => body.assets)
}

export function retryDerived(id: string) {
  return sendJson<{ ok: true }>('POST', `api/assets/${encodeURIComponent(id)}/retry`)
}

export function fetchWaveform(id: string, signal?: AbortSignal) {
  return getJson<{ peaks: number[] | null }>(`api/assets/${encodeURIComponent(id)}/waveform`, signal)
}

export function browse(path: string, signal?: AbortSignal) {
  return getJson<BrowseResponse>(`api/browse?path=${encodeURIComponent(path)}`, signal)
}

export function fetchDestinations(signal?: AbortSignal) {
  return getJson<ProjectRefName[]>('api/destinations', signal)
}

export function sourceAction(request: SourceAction) {
  return sendJson<SourceResponse>('POST', ASSET_API.sources, request).then((reply) => {
    if (!reply.ok) throw new Error(reply.error)
    return reply
  })
}
export function requestVisual(id: string) {
  return sendJson('POST', `api/assets/${encodeURIComponent(id)}/visual`, {})
}
export function associateAssets(ids: string[], projectId: string, follow?: { source: string; folder: string }) {
  return sendJson<{ ok: boolean }>('POST', ASSET_API.associate, { ids, projectId, ...follow })
}

export function startImport(dir: string, projectId: string | null, selected: string[]) {
  return sendJson<StartImportResponse>('POST', 'api/imports', { dir, projectId, confirmed: true, selected })
}

export function cancelImport() {
  return sendJson<{ ok: true }>('POST', 'api/imports/current/cancel')
}

export function markImportSeen(id: string) {
  return sendJson<{ ok: boolean }>('POST', 'api/imports/current/seen', { id })
}

export function assetFileUrl(id: string, what: 'file' | 'preview' | 'thumbnail', download = false) {
  return appUrl(`api/assets/${encodeURIComponent(id)}/${what}${download ? '?download=1' : ''}`)
}

export function smallThumbnailUrl(id: string) {
  return appUrl(ASSET_API.thumbnail(id, true))
}

type Listener = (event: ServerEvent) => void
type EventOf<T extends ServerEventType> = Extract<ServerEvent, { type: T }>

export const libraryFeed = new LibraryFeed()
const listeners = new Set<Listener>()
const latest = new Map<ServerEventType, ServerEvent>()

const serverEvents = shareWhileShown(() =>
  openEventSocket<ServerEvent>({
    path: appUrl('api/events'),
    healthPath: appUrl('api/health'),
    onDrop: () => libraryFeed.lost(),
    onMessage: (event) => {
      latest.set(event.type, event)
      libraryFeed.receive(event)
      for (const listener of listeners) listener(event)
    },
  }),
)

export function subscribeServerEvents(listener: Listener) {
  listeners.add(listener)
  const release = serverEvents.acquire()
  return () => {
    listeners.delete(listener)
    release()
  }
}

function latestOf<T extends ServerEventType>(type: T) {
  return (latest.get(type) as EventOf<T> | undefined) ?? null
}

export function useLatest<T extends ServerEventType>(type: T) {
  return useSyncExternalStore(subscribeServerEvents, () => latestOf(type))
}

export function useServerEvent<T extends ServerEventType>(type: T, handler: (event: EventOf<T>) => void) {
  const handlerRef = useRef(handler)
  handlerRef.current = handler
  useEffect(
    () =>
      subscribeServerEvents((event) => {
        if (event.type === type) handlerRef.current(event as EventOf<T>)
      }),
    [type],
  )
}

export function useImportJob(): ImportJob | null {
  return useLatest('import')?.job ?? null
}

export function useStorageMoving() {
  return useLatest('storage')?.moving ?? false
}

let home: string | null = null
let homeLoading = false
const homeListeners = new Set<() => void>()

function loadHome() {
  if (home !== null || homeLoading) return
  homeLoading = true
  getJson<{ home: string }>('api/home')
    .then((answer) => {
      home = answer.home
      for (const listener of homeListeners) listener()
    })
    .catch(() => {})
    .finally(() => {
      homeLoading = false
    })
}

function subscribeHome(listener: () => void) {
  homeListeners.add(listener)
  loadHome()
  return () => {
    homeListeners.delete(listener)
  }
}

export function useHome() {
  return useSyncExternalStore(subscribeHome, () => home)
}

export function fetchRemoteAssets(
  query: { project: string | null; q: string; kind: AssetKind | null },
  signal?: AbortSignal,
) {
  const params = new URLSearchParams()
  if (query.q.trim()) params.set('q', query.q.trim())
  if (query.project) params.set('project', query.project)
  if (query.kind) params.set('kind', query.kind)
  const text = params.toString()
  return getJson<RemoteAssetsResponse>(`api/remote-assets${text ? `?${text}` : ''}`, signal)
}

export function remoteThumbUrl(machine: string, id: string) {
  return appUrl(`api/remote-assets/${encodeURIComponent(machine)}/${encodeURIComponent(id)}/thumb`)
}

export function requestRemotePreview(machine: string, id: string, duration: number | null) {
  return sendJson<RemotePreviewStatus>(
    'POST',
    `api/remote-assets/${encodeURIComponent(machine)}/${encodeURIComponent(id)}/preview`,
    { duration },
  )
}

export function remotePreviewUrl(machine: string, id: string) {
  return appUrl(`api/remote-assets/${encodeURIComponent(machine)}/${encodeURIComponent(id)}/preview-file`)
}
