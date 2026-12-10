import {
  deleteLocalCacheFiles,
  LOCAL_CACHE_CHUNK_BYTES,
  type LocalCacheFile,
  localCacheRangeStream,
  newLocalCacheFileId,
  parseByteRange,
  replaceLocalCacheFile,
  writeLocalCacheChunk,
} from '@dfs/contracts/local-cache'
import { keptHeaders, SERVED_FROM_LOCAL_HEADER } from '../../shared/local-cache.ts'

const NULL_BODY_STATUSES = new Set([101, 103, 204, 205, 304])

export function ownResponse(response: Response) {
  return new Response(NULL_BODY_STATUSES.has(response.status) ? null : response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  })
}

export function cachedResponse(
  db: IDBDatabase,
  file: LocalCacheFile,
  rangeHeader: string | null,
  onMissing: () => void = () => {},
) {
  const size = file.size ?? file.received
  const headers = new Headers(file.headers)
  headers.set('Content-Type', file.contentType)
  headers.set('Accept-Ranges', 'bytes')
  headers.set(SERVED_FROM_LOCAL_HEADER, '1')
  if (file.etag) headers.set('ETag', file.etag)
  const range = parseByteRange(rangeHeader, size)
  if (range.kind === 'unsatisfiable') {
    headers.set('Content-Range', `bytes */${size}`)
    return new Response(null, { status: 416, headers })
  }
  const start = range.kind === 'partial' ? range.start : 0
  const end = range.kind === 'partial' ? range.end : size - 1
  headers.set('Content-Length', String(end - start + 1))
  if (range.kind === 'partial') headers.set('Content-Range', `bytes ${start}-${end}/${size}`)
  const lost = () => {
    void deleteLocalCacheFiles(db, [file])
      .catch(() => {})
      .then(onMissing)
  }
  const body = end >= start ? localCacheRangeStream(db, file, start, end, lost) : null
  return new Response(body, { status: range.kind === 'partial' ? 206 : 200, headers })
}

export interface DerivedOwner {
  key: string
  version: string | null
  plugin: string
  project: string
  path: string
  now: number
}

export async function storeDerivedResponse(db: IDBDatabase, response: Response, owner: DerivedOwner) {
  const body = await response.blob()
  let file: LocalCacheFile | null = {
    key: owner.key,
    id: newLocalCacheFileId(),
    plugin: owner.plugin,
    project: owner.project,
    path: owner.path,
    kind: 'derived',
    version: owner.version,
    etag: response.headers.get('ETag'),
    contentType: response.headers.get('Content-Type') ?? 'application/octet-stream',
    headers: keptHeaders(response.headers),
    size: body.size,
    received: 0,
    complete: body.size === 0,
    lastUsed: owner.now,
    storedAt: owner.now,
  }
  await replaceLocalCacheFile(db, file)
  for (let index = 0; file && index * LOCAL_CACHE_CHUNK_BYTES < body.size; index++) {
    const from = index * LOCAL_CACHE_CHUNK_BYTES
    file = await writeLocalCacheChunk(db, file, index, body.slice(from, from + LOCAL_CACHE_CHUNK_BYTES))
  }
  return file
}
