import {
  type AssignCollectionsBody,
  type CollectionResponse,
  type MainStyleChange,
  type MainStyleResult,
  STYLES_API,
  type StyleBrief,
  type StyleTier,
} from '@dfs/contracts'
import { appUrl } from '@dfs/ui/lib/app-url'
import { openEventSocket } from '@dfs/ui/lib/event-socket'
import { useEffect, useRef, useState } from 'react'
import type {
  CompareResponse,
  CurationResponse,
  CurationThreadResult,
  DeleteItem,
  DeleteItemsResponse,
  DraftResult,
  DraftThread,
  HistoryResponse,
  ImportChoice,
  ImportResult,
  LibraryResponse,
  MaterialFile,
  MaterialText,
  NewStyleBody,
  PackageResult,
  ProjectStyleResponse,
  ProposalResult,
  ProposalStatus,
  ProposalsResponse,
  RestoreBody,
  ServerEvent,
  StagesResponse,
  StyleResult,
  UpdateBody,
  UsesResponse,
} from '../../../shared/api'
import { useHostVisible, useShownInHost } from './host'
import { getJson, sendFile, sendJson, uploadFile } from './request'

const item = STYLES_API.item
const cover = STYLES_API.cover

export type MaterialsResult = { ok: true; files: MaterialFile[] } | { ok: false; error: string }
export type FileSide = 'materials' | 'originals'

function encodePath(path: string) {
  return path.split('/').map(encodeURIComponent).join('/')
}

const materialPath = (id: string, path: string, side: FileSide = 'materials') =>
  `${item(id)}/${side}/${encodePath(path)}`
const versionPath = (id: string, version: number) => `${item(id)}/versions/${version}`
const versionMaterialPath = (id: string, version: number, path: string, side: FileSide = 'materials') =>
  `${versionPath(id, version)}/${side}/${encodePath(path)}`
const draftPath = (id: string) => `api/drafts/${encodeURIComponent(id)}`
const draftFilePath = (id: string, side: FileSide, path: string) => `${draftPath(id)}/files/${side}/${encodePath(path)}`
const examplePath = (id: string, example: string) => `${item(id)}/examples/${encodeURIComponent(example)}`

export const fetchLibrary = (signal?: AbortSignal) => getJson<LibraryResponse>('api/library', signal)

export const fetchUses = (signal?: AbortSignal) => getJson<UsesResponse>('api/library/uses', signal)

export const fetchProjectStyle = (project: string, owner: string, signal?: AbortSignal) =>
  getJson<ProjectStyleResponse>(`api/project-style?${new URLSearchParams({ project, owner })}`, signal)

export const setProjectStyle = (project: string, owner: string, change: MainStyleChange) =>
  sendJson<MainStyleResult>('POST', `api/project-style?${new URLSearchParams({ project, owner })}`, change)

export const favoriteItems = (ids: readonly string[], favorite: boolean) =>
  sendJson<{ ok: true }>('POST', 'api/library/favorite', { ids, favorite })

export const deleteItems = (items: readonly DeleteItem[]) =>
  sendJson<DeleteItemsResponse>('POST', 'api/library/delete', { items })

export const createCollection = (name: string) => sendJson<CollectionResponse>('POST', 'api/collections', { name })

const collectionPath = (id: string) => `api/collections/${encodeURIComponent(id)}`

export const renameCollection = (id: string, name: string) =>
  sendJson<CollectionResponse>('PATCH', collectionPath(id), { name })

export const deleteCollection = (id: string) => sendJson<{ ok: true }>('DELETE', collectionPath(id))

export const assignCollections = (body: AssignCollectionsBody) =>
  sendJson<CollectionResponse>('POST', 'api/collections/assign', body)

export const fetchStyle = (id: string, signal?: AbortSignal) => getJson<StyleResult>(item(id), signal)

export const fetchStages = (signal?: AbortSignal) => getJson<StagesResponse>('api/stages', signal)

export const createStyle = (body: NewStyleBody) => sendJson<StyleResult>('POST', STYLES_API.list, body)

export const saveStyle = (id: string, body: UpdateBody) => sendJson<StyleResult>('PUT', item(id), body)

export const copyStyle = (id: string) => sendJson<StyleResult>('POST', `${item(id)}/copy`)

export const saveCover = (id: string, file: Blob, version: number) =>
  sendFile<StyleResult>('PUT', `${cover(id)}?version=${version}`, file)

export const dropCover = (id: string, version: number) =>
  sendJson<StyleResult>('DELETE', `${cover(id)}?version=${version}`)

export const fetchMaterials = (id: string, signal?: AbortSignal, side: FileSide = 'materials') =>
  getJson<MaterialsResult>(`${item(id)}/${side}`, signal)

export const fetchMaterialText = (id: string, path: string, signal?: AbortSignal, side: FileSide = 'materials') =>
  getJson<MaterialText>(`${materialPath(id, path, side)}?text`, signal)

export const materialUrl = (id: string, path: string, side: FileSide = 'materials') =>
  appUrl(materialPath(id, path, side))

export const fetchDraft = (id: string, signal?: AbortSignal) => getJson<DraftResult>(draftPath(id), signal)

export const fetchCurationThread = (id: string, signal?: AbortSignal) =>
  getJson<CurationThreadResult>(`${draftPath(id)}/thread`, signal)

export const abandonDraft = (id: string) => sendJson<{ ok: boolean }>('DELETE', draftPath(id))

export const setDraftThread = (id: string, thread: DraftThread) =>
  sendJson<DraftResult>('PUT', `${draftPath(id)}/thread`, {
    threadId: thread.id,
    title: thread.title,
    link: thread.link,
  })

export const draftCoverUrl = (id: string, stamp: number) => `${appUrl(`${draftPath(id)}/cover`)}?v=${stamp}`

export const fetchDraftFiles = (id: string, side: FileSide, signal?: AbortSignal) =>
  getJson<MaterialsResult>(`${draftPath(id)}/files/${side}`, signal)

export const fetchDraftText = (id: string, side: FileSide, path: string, signal?: AbortSignal) =>
  getJson<MaterialText>(`${draftFilePath(id, side, path)}?text`, signal)

export const draftFileUrl = (id: string, side: FileSide, path: string) => appUrl(draftFilePath(id, side, path))

export const fetchCuration = (id: string, signal?: AbortSignal) =>
  getJson<CurationResponse>(`${item(id)}/curation`, signal)

export const revertEntry = (id: string, entry: string, version: number) =>
  sendJson<StyleResult>('POST', `${item(id)}/curation/${encodeURIComponent(entry)}/revert?version=${version}`)

export const exampleUrl = (id: string, example: string) => appUrl(examplePath(id, example))

export const exampleThumbUrl = (id: string, example: string, width: number) =>
  appUrl(`${examplePath(id, example)}/thumb?w=${width}`)

export const addExample = (id: string, file: File, version: number, onProgress: (share: number) => void) =>
  uploadFile<StyleResult>(
    `${item(id)}/examples?version=${version}&name=${encodeURIComponent(file.name)}`,
    file,
    onProgress,
  )

export const dropExample = (id: string, example: string, version: number) =>
  sendJson<StyleResult>('DELETE', `${examplePath(id, example)}?version=${version}`)

export const importPackage = (file: File, name: string, onProgress: (share: number) => void) =>
  uploadFile<ImportResult>(
    `api/imports?name=${encodeURIComponent(name)}&file=${encodeURIComponent(file.name)}`,
    file,
    onProgress,
  )

export const importFolder = (path: string, name: string) =>
  sendJson<ImportResult>('POST', 'api/imports/folder', { path, name })

export const fetchHistory = (id: string, signal?: AbortSignal) =>
  getJson<HistoryResponse>(`${item(id)}/versions`, signal)

export const fetchCompare = (id: string, from: number, to: number, signal?: AbortSignal) =>
  getJson<CompareResponse>(`${item(id)}/compare?from=${from}&to=${to}`, signal)

export const fetchVersionText = (
  id: string,
  version: number,
  path: string,
  signal?: AbortSignal,
  side: FileSide = 'materials',
) => getJson<MaterialText>(`${versionMaterialPath(id, version, path, side)}?text`, signal)

export const versionMaterialUrl = (id: string, version: number, path: string, side: FileSide = 'materials') =>
  appUrl(versionMaterialPath(id, version, path, side))

export const versionCoverUrl = (id: string, version: number) => appUrl(`${versionPath(id, version)}/cover`)

export const restoreVersion = (id: string, body: RestoreBody) =>
  sendJson<StyleResult>('POST', `${item(id)}/restore`, body)

export const importNewVersion = (id: string, file: File, onProgress: (share: number) => void) =>
  uploadFile<PackageResult>(`${item(id)}/package?file=${encodeURIComponent(file.name)}`, file, onProgress)

export const importNewVersionFolder = (id: string, path: string) =>
  sendJson<PackageResult>('POST', `${item(id)}/package/folder`, { path })

export const exportUrl = (id: string) => appUrl(`${item(id)}/export`)

export const resolveImport = (token: string, choice: ImportChoice, version: number) =>
  sendJson<ImportResult>('POST', `api/imports/${encodeURIComponent(token)}?as=${choice}&version=${version}`)

export const cancelImport = (token: string) =>
  sendJson<{ ok: boolean }>('DELETE', `api/imports/${encodeURIComponent(token)}`)

export const fetchProposals = (
  filter: { style?: string; batch?: string; status?: ProposalStatus },
  signal?: AbortSignal,
) => {
  const query = new URLSearchParams(Object.entries(filter).filter((entry): entry is [string, string] => !!entry[1]))
  return getJson<ProposalsResponse>(`api/proposals?${query}`, signal)
}

export const adoptProposal = (id: string, text?: string, tier?: StyleTier) =>
  sendJson<ProposalResult>('POST', `api/proposals/${encodeURIComponent(id)}/adopt`, {
    ...(text === undefined ? {} : { text }),
    ...(tier === undefined ? {} : { tier }),
  })

export const rejectProposal = (id: string) =>
  sendJson<ProposalResult>('POST', `api/proposals/${encodeURIComponent(id)}/reject`)

export const proposalFileUrl = (id: string) => appUrl(`api/proposals/${encodeURIComponent(id)}/file`)

export const coverUrl = (style: Pick<StyleBrief, 'id' | 'version'>) => `${appUrl(cover(style.id))}?v=${style.version}`
export const shownCoverUrl = (style: Pick<StyleBrief, 'id' | 'version'>) =>
  `${appUrl(STYLES_API.shownCover(style.id))}?v=${style.version}`

export function useRevision() {
  const [latest, setLatest] = useState(0)
  const visible = useHostVisible()
  const [shown, setShown] = useState(latest)
  if (visible && shown !== latest) setShown(latest)
  const inHost = useShownInHost()
  const wasInHost = useRef(inHost)
  useEffect(() => {
    if (inHost && !wasInHost.current) setLatest((current) => current + 1)
    wasInHost.current = inHost
  }, [inHost])
  useEffect(() => {
    const socket = openEventSocket<ServerEvent>({
      path: appUrl('api/events'),
      healthPath: appUrl('api/health'),
      onMessage: () => setLatest((current) => current + 1),
    })
    return () => socket.close()
  }, [])
  return shown
}
