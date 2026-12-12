import { withDetail } from '@dfs/contracts'
import {
  type DeleteResponse,
  type FileCardInfo,
  type FileEntry,
  type FileListResponse,
  type FileSearchResponse,
  filesApiPath,
  type RefsResponse,
  type RenameResponse,
  type RestoreResponse,
  type TrashListResponse,
} from '../../../../shared/project-files'
import { ApiError, api, BAD_RESPONSE, UNREACHABLE } from '../api'

const lists = new Map<string, { etag: string; list: FileListResponse }>()
const LIST_CACHE_LIMIT = 300

function listKey(projectId: string, dir: string) {
  return `${projectId}\n${dir}`
}

export async function fetchList(projectId: string, dir: string): Promise<FileListResponse> {
  const key = listKey(projectId, dir)
  const cached = lists.get(key)
  let res: Response
  try {
    res = await fetch(filesApiPath(projectId, `list?dir=${encodeURIComponent(dir)}`), {
      credentials: 'same-origin',
      headers: cached ? { 'if-none-match': cached.etag } : undefined,
    })
  } catch (error) {
    throw new ApiError(0, withDetail(UNREACHABLE(), (error as Error).message))
  }
  if (res.status === 304 && cached) return cached.list
  if (res.status === 401) location.reload()
  const body = (await res.json().catch(() => null)) as (FileListResponse & { error?: string }) | null
  if (!res.ok || !body) throw new ApiError(res.status, body?.error ?? BAD_RESPONSE())
  const etag = res.headers.get('etag')
  if (etag) {
    lists.delete(key)
    lists.set(key, { etag, list: body })
    if (lists.size > LIST_CACHE_LIMIT) lists.delete(lists.keys().next().value as string)
  }
  return body
}

export function searchFiles(projectId: string, query: string, type: string | null, marked = false) {
  const params = new URLSearchParams({ q: query })
  if (type) params.set('type', type)
  if (marked) params.set('marked', '1')
  return api<FileSearchResponse>(filesApiPath(projectId, `search?${params}`))
}

export function statFile(projectId: string, path: string) {
  return api<FileEntry>(filesApiPath(projectId, `stat?path=${encodeURIComponent(path)}`))
}

export function markSeen(projectId: string, paths: readonly string[]) {
  return api<{ ok: true; paths: string[] }>(filesApiPath(projectId, 'seen'), {
    method: 'POST',
    body: { paths },
  }).catch(() => null)
}

export function markAllSeen(projectId: string, dir = '') {
  return api<{ ok: true; paths: string[] }>(filesApiPath(projectId, 'seen'), {
    method: 'POST',
    body: { all: true, dir },
  })
}

export function rawUrl(projectId: string, path: string) {
  return filesApiPath(projectId, `raw?path=${encodeURIComponent(path)}`)
}

export function downloadUrl(projectId: string, path: string) {
  return `${rawUrl(projectId, path)}&download=1`
}

export function renameFile(projectId: string, path: string, name: string) {
  return api<RenameResponse>(filesApiPath(projectId, 'rename'), { method: 'POST', body: { path, name } })
}

export function deleteFiles(
  projectId: string,
  paths: readonly string[],
  options: { threadId?: string | null; permanent?: boolean } = {},
) {
  return api<DeleteResponse>(filesApiPath(projectId, 'delete'), { method: 'POST', body: { paths, ...options } })
}

export function fileRefs(projectId: string, paths: readonly string[]) {
  return api<RefsResponse>(filesApiPath(projectId, 'refs'), { method: 'POST', body: { paths } })
}

export function fileCards(projectId: string, paths: readonly string[]) {
  return api<{ cards: FileCardInfo[] }>(filesApiPath(projectId, 'cards'), { method: 'POST', body: { paths } })
}

export function fetchTrash(projectId: string) {
  return api<TrashListResponse>(filesApiPath(projectId, 'trash'))
}

export function restoreTrash(projectId: string, batch: string) {
  return api<RestoreResponse>(filesApiPath(projectId, 'trash/restore'), { method: 'POST', body: { batch } })
}

export function purgeTrash(projectId: string, batch: string) {
  return api<{ ok: true }>(filesApiPath(projectId, 'trash/purge'), { method: 'POST', body: { batch } })
}

export function emptyTrash(projectId: string) {
  return api<{ ok: true }>(filesApiPath(projectId, 'trash/empty'), { method: 'POST', body: {} })
}
