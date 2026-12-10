import { z } from 'zod'
import { CONTRACTS_COPY } from './copy.ts'
import { copyOf } from './i18n.ts'

export const LOCAL_CACHE_DB = 'dfs-local-cache'
export const LOCAL_CACHE_CHUNK_BYTES = 1024 * 1024
export const LOCAL_CACHE_CHANNEL = 'dfs-local-cache'
export const LOCAL_CACHE_VERSION_PARAM = 'v'
export const LOCAL_CACHE_SETTINGS_GROUP = {
  zh: CONTRACTS_COPY.zh.localCacheGroup,
  en: CONTRACTS_COPY.en.localCacheGroup,
}

const FILES = 'files'
const CHUNKS = 'chunks'
const BY_SCOPE = 'scope'
const BY_PATH = 'path'

export const LocalCacheKind = z.enum(['static', 'derived'])
export type LocalCacheKind = z.infer<typeof LocalCacheKind>

export const LocalCacheFile = z.object({
  key: z.string().min(1),
  id: z.string().min(1),
  plugin: z.string().min(1),
  project: z.string().min(1),
  path: z.string(),
  kind: LocalCacheKind,
  version: z.string().nullable(),
  etag: z.string().nullable(),
  contentType: z.string(),
  headers: z.record(z.string(), z.string()),
  size: z.number().int().nonnegative().nullable(),
  received: z.number().int().nonnegative(),
  complete: z.boolean(),
  lastUsed: z.number(),
  storedAt: z.number(),
})
export type LocalCacheFile = z.infer<typeof LocalCacheFile>

export interface LocalCacheScope {
  plugin: string
  project?: string
}

export interface ProjectUsage {
  project: string
  bytes: number
  files: number
}

export type LocalCachePersistence = 'persisted' | 'transient' | 'unknown'

export type ByteRange = { kind: 'full' } | { kind: 'partial'; start: number; end: number } | { kind: 'unsatisfiable' }

export interface ChunkSlice {
  index: number
  from: number
  to: number
}

export interface EvictionLimits {
  now: number
  maxBytes: number
  maxAgeMs: number
  pinned: (file: LocalCacheFile) => boolean
}

export type LocalCacheChange = { type: 'cleared'; plugin: string; project: string | null }

export function localCacheKeyOf(url: URL) {
  const params = [...url.searchParams].filter(([name]) => name !== LOCAL_CACHE_VERSION_PARAM)
  params.sort(([a, aValue], [b, bValue]) => (a === b ? compare(aValue, bValue) : compare(a, b)))
  const query = new URLSearchParams(params).toString()
  return {
    key: query ? `${url.pathname}?${query}` : url.pathname,
    version: url.searchParams.get(LOCAL_CACHE_VERSION_PARAM),
  }
}

function compare(a: string, b: string) {
  return a < b ? -1 : a > b ? 1 : 0
}

export function newLocalCacheFileId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

export function parseByteRange(header: string | null | undefined, size: number): ByteRange {
  if (!header) return { kind: 'full' }
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim())
  if (!match) return { kind: 'full' }
  const [, first = '', last = ''] = match
  if (first === '' && last === '') return { kind: 'full' }
  if (first === '') {
    const suffix = Number(last)
    if (suffix === 0 || size === 0) return { kind: 'unsatisfiable' }
    return { kind: 'partial', start: Math.max(0, size - suffix), end: size - 1 }
  }
  const start = Number(first)
  const end = last === '' ? size - 1 : Math.min(Number(last), size - 1)
  if (start >= size || start > end) return { kind: 'unsatisfiable' }
  return { kind: 'partial', start, end }
}

export function chunkSlices(start: number, end: number, chunkBytes = LOCAL_CACHE_CHUNK_BYTES): ChunkSlice[] {
  const slices: ChunkSlice[] = []
  if (end < start) return slices
  for (let index = Math.floor(start / chunkBytes); index * chunkBytes <= end; index++) {
    const chunkStart = index * chunkBytes
    slices.push({
      index,
      from: Math.max(start, chunkStart) - chunkStart,
      to: Math.min(end + 1, chunkStart + chunkBytes) - chunkStart,
    })
  }
  return slices
}

export function nextChunkRange(
  file: Pick<LocalCacheFile, 'received' | 'size' | 'complete'>,
  chunkBytes = LOCAL_CACHE_CHUNK_BYTES,
) {
  if (file.complete) return null
  const start = file.received - (file.received % chunkBytes)
  const end = start + chunkBytes - 1
  return { index: start / chunkBytes, start, end: file.size === null ? end : Math.min(end, file.size - 1) }
}

export function evictionPlan(files: readonly LocalCacheFile[], limits: EvictionLimits): LocalCacheFile[] {
  const oldest = limits.now - limits.maxAgeMs
  const evicted: LocalCacheFile[] = []
  const kept: LocalCacheFile[] = []
  for (const file of files) {
    if (file.lastUsed < oldest && !limits.pinned(file)) evicted.push(file)
    else kept.push(file)
  }
  let total = kept.reduce((sum, file) => sum + file.received, 0)
  if (total <= limits.maxBytes) return evicted
  const candidates = kept
    .filter((file) => !limits.pinned(file))
    .sort((a, b) => a.lastUsed - b.lastUsed || compare(a.key, b.key))
  for (const file of candidates) {
    if (total <= limits.maxBytes) break
    evicted.push(file)
    total -= file.received
  }
  return evicted
}

export function usageByProject(files: readonly LocalCacheFile[], plugin: string): ProjectUsage[] {
  const usage = new Map<string, ProjectUsage>()
  for (const file of files) {
    if (file.plugin !== plugin) continue
    const entry = usage.get(file.project) ?? { project: file.project, bytes: 0, files: 0 }
    entry.bytes += file.received
    entry.files += 1
    usage.set(file.project, entry)
  }
  return [...usage.values()].sort((a, b) => b.bytes - a.bytes || compare(a.project, b.project))
}

function requestResult<T>(request: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

function transactionDone(transaction: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve()
    transaction.onerror = () => reject(transaction.error)
    transaction.onabort = () => reject(transaction.error ?? new DOMException('aborted', 'AbortError'))
  })
}

function upgrade(db: IDBDatabase) {
  if (!db.objectStoreNames.contains(FILES)) {
    const files = db.createObjectStore(FILES, { keyPath: 'key' })
    files.createIndex(BY_SCOPE, ['plugin', 'project'])
    files.createIndex(BY_PATH, ['plugin', 'project', 'path'])
  }
  if (!db.objectStoreNames.contains(CHUNKS)) db.createObjectStore(CHUNKS, { keyPath: ['file', 'index'] })
}

function hasStores(db: IDBDatabase) {
  return db.objectStoreNames.contains(FILES) && db.objectStoreNames.contains(CHUNKS)
}

function openAt(factory: IDBFactory, version?: number) {
  return new Promise<IDBDatabase | null>((resolve) => {
    let request: IDBOpenDBRequest
    try {
      request = version === undefined ? factory.open(LOCAL_CACHE_DB) : factory.open(LOCAL_CACHE_DB, version)
    } catch {
      resolve(null)
      return
    }
    request.onupgradeneeded = () => upgrade(request.result)
    request.onsuccess = () => {
      const db = request.result
      db.onversionchange = () => db.close()
      resolve(db)
    }
    request.onerror = () => resolve(null)
  })
}

export async function openLocalCache(factory: IDBFactory | undefined = globalThis.indexedDB) {
  if (!factory) return null
  const db = await openAt(factory)
  if (!db || hasStores(db)) return db
  const repairVersion = db.version + 1
  db.close()
  const repaired = await openAt(factory, repairVersion)
  return repaired && hasStores(repaired) ? repaired : null
}

function parseFiles(values: unknown[]) {
  const files: LocalCacheFile[] = []
  for (const value of values) {
    const parsed = LocalCacheFile.safeParse(value)
    if (parsed.success) files.push(parsed.data)
  }
  return files
}

export async function listLocalCacheFiles(db: IDBDatabase, scope?: LocalCacheScope): Promise<LocalCacheFile[]> {
  const store = db.transaction(FILES).objectStore(FILES)
  if (!scope) return parseFiles(await requestResult(store.getAll()))
  const index = store.index(BY_SCOPE)
  const range =
    scope.project === undefined
      ? IDBKeyRange.bound([scope.plugin], [scope.plugin, []])
      : IDBKeyRange.only([scope.plugin, scope.project])
  return parseFiles(await requestResult(index.getAll(range)))
}

export async function listLocalCachePath(db: IDBDatabase, plugin: string, project: string, path: string) {
  const index = db.transaction(FILES).objectStore(FILES).index(BY_PATH)
  return parseFiles(await requestResult(index.getAll(IDBKeyRange.only([plugin, project, path]))))
}

export async function getLocalCacheFile(db: IDBDatabase, key: string): Promise<LocalCacheFile | null> {
  const value = await requestResult(db.transaction(FILES).objectStore(FILES).get(key))
  const parsed = LocalCacheFile.safeParse(value)
  return parsed.success ? parsed.data : null
}

export async function putLocalCacheFile(db: IDBDatabase, file: LocalCacheFile) {
  const transaction = db.transaction(FILES, 'readwrite')
  transaction.objectStore(FILES).put(file)
  await transactionDone(transaction)
}

function chunkRange(id: string) {
  return IDBKeyRange.bound([id, 0], [id, Number.POSITIVE_INFINITY])
}

export async function deleteLocalCacheFiles(db: IDBDatabase, files: readonly Pick<LocalCacheFile, 'key' | 'id'>[]) {
  if (files.length === 0) return
  const transaction = db.transaction([FILES, CHUNKS], 'readwrite')
  const store = transaction.objectStore(FILES)
  const chunks = transaction.objectStore(CHUNKS)
  for (const file of files) {
    chunks.delete(chunkRange(file.id))
    const current = store.get(file.key)
    current.onsuccess = () => {
      if ((current.result as LocalCacheFile | undefined)?.id === file.id) store.delete(file.key)
    }
  }
  await transactionDone(transaction)
}

export async function replaceLocalCacheFile(db: IDBDatabase, file: LocalCacheFile) {
  const transaction = db.transaction([FILES, CHUNKS], 'readwrite')
  const store = transaction.objectStore(FILES)
  const chunks = transaction.objectStore(CHUNKS)
  const current = store.get(file.key)
  current.onsuccess = () => {
    const previous = current.result as LocalCacheFile | undefined
    if (previous && previous.id !== file.id) chunks.delete(chunkRange(previous.id))
    store.put(file)
  }
  await transactionDone(transaction)
}

export async function writeLocalCacheChunk(
  db: IDBDatabase,
  file: LocalCacheFile,
  index: number,
  data: Blob,
): Promise<LocalCacheFile | null> {
  const transaction = db.transaction([FILES, CHUNKS], 'readwrite')
  const store = transaction.objectStore(FILES)
  const chunks = transaction.objectStore(CHUNKS)
  let written: LocalCacheFile | null = null
  const current = store.get(file.key)
  current.onsuccess = () => {
    const stored = current.result as LocalCacheFile | undefined
    if (stored?.id !== file.id) return
    const received = index * LOCAL_CACHE_CHUNK_BYTES + data.size
    const next: LocalCacheFile = {
      ...stored,
      ...file,
      lastUsed: Math.max(stored.lastUsed, file.lastUsed),
      received,
      complete: file.size !== null && received >= file.size,
    }
    chunks.put({ file: file.id, index, data })
    store.put(next)
    written = next
  }
  await transactionDone(transaction)
  return written
}

export async function readLocalCacheChunk(db: IDBDatabase, id: string, index: number): Promise<Blob | null> {
  const value = (await requestResult(db.transaction(CHUNKS).objectStore(CHUNKS).get([id, index]))) as
    | { data?: unknown }
    | undefined
  return value?.data instanceof Blob ? value.data : null
}

export async function readLocalCacheBlobs(
  db: IDBDatabase,
  files: readonly Pick<LocalCacheFile, 'key' | 'id' | 'size' | 'contentType'>[],
): Promise<Map<string, Blob | null>> {
  const found = new Map<string, Blob | null>()
  if (files.length === 0) return found
  const store = db.transaction(CHUNKS).objectStore(CHUNKS)
  const values = await Promise.all(files.map((file) => requestResult(store.getAll(chunkRange(file.id)))))
  files.forEach((file, at) => {
    const parts = (values[at] as { index?: unknown; data?: unknown }[]).filter(
      (value, index) => value.index === index && value.data instanceof Blob,
    )
    const blob = new Blob(
      parts.map((value) => value.data as Blob),
      { type: file.contentType },
    )
    found.set(file.key, blob.size === (file.size ?? 0) ? blob : null)
  })
  return found
}

export function localCacheRangeStream(
  db: IDBDatabase,
  file: Pick<LocalCacheFile, 'id'>,
  start: number,
  end: number,
  onMissing?: () => void,
) {
  const slices = chunkSlices(start, end)
  let next = 0
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const slice = slices[next++]
      if (!slice) {
        controller.close()
        return
      }
      const chunk = await readLocalCacheChunk(db, file.id, slice.index)
      if (!chunk || chunk.size < slice.to) {
        onMissing?.()
        controller.error(new Error(copyOf(CONTRACTS_COPY).localCacheChunkMissing))
        return
      }
      controller.enqueue(new Uint8Array(await chunk.slice(slice.from, slice.to).arrayBuffer()))
    },
  })
}

export async function touchLocalCacheFile(db: IDBDatabase, key: string, now: number) {
  const transaction = db.transaction(FILES, 'readwrite')
  const store = transaction.objectStore(FILES)
  const current = store.get(key)
  current.onsuccess = () => {
    const stored = current.result as LocalCacheFile | undefined
    if (stored && stored.lastUsed < now) store.put({ ...stored, lastUsed: now })
  }
  await transactionDone(transaction)
}

export async function clearLocalCache(db: IDBDatabase, scope: LocalCacheScope) {
  const files = await listLocalCacheFiles(db, scope)
  await deleteLocalCacheFiles(db, files)
  announceLocalCacheChange({ type: 'cleared', plugin: scope.plugin, project: scope.project ?? null })
  return files.length
}

export function announceLocalCacheChange(change: LocalCacheChange) {
  if (typeof BroadcastChannel === 'undefined') return
  const channel = new BroadcastChannel(LOCAL_CACHE_CHANNEL)
  channel.postMessage(change)
  channel.close()
}

export function subscribeLocalCacheChanges(listener: (change: LocalCacheChange) => void) {
  if (typeof BroadcastChannel === 'undefined') return () => {}
  const channel = new BroadcastChannel(LOCAL_CACHE_CHANNEL)
  channel.onmessage = (event: MessageEvent) => {
    const change = event.data as Partial<LocalCacheChange> | null
    if (change?.type === 'cleared' && typeof change.plugin === 'string') {
      listener({ type: 'cleared', plugin: change.plugin, project: change.project ?? null })
    }
  }
  return () => channel.close()
}

interface PersistentStorage {
  persist?: () => Promise<boolean>
  persisted?: () => Promise<boolean>
}

function storageManager() {
  return (globalThis as { navigator?: { storage?: PersistentStorage } }).navigator?.storage
}

export async function localCachePersistence(): Promise<LocalCachePersistence> {
  const storage = storageManager()
  if (!storage?.persisted) return 'unknown'
  try {
    return (await storage.persisted()) ? 'persisted' : 'transient'
  } catch {
    return 'unknown'
  }
}

export async function requestLocalCachePersistence(): Promise<LocalCachePersistence> {
  const storage = storageManager()
  if (!storage?.persist) return 'unknown'
  try {
    return (await storage.persist()) ? 'persisted' : 'transient'
  } catch {
    return 'unknown'
  }
}
