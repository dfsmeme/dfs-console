import { copyOf, parsePluginBase } from '@dfs/contracts'
import {
  deleteLocalCacheFiles,
  listLocalCacheFiles,
  localCacheKeyOf,
  openLocalCache,
  readLocalCacheBlobs,
  requestLocalCachePersistence,
  subscribeLocalCacheChanges,
  touchLocalCacheFile,
} from '@dfs/contracts/local-cache'
import { useEffect, useSyncExternalStore } from 'react'
import { appUrl } from '@/lib/app-url'
import { encodePublicPath, publicVersion } from '@/remotion/static-files'
import { decodePublicPath, publicMediaOf } from '@/timeline/media'
import type { ObservedElement } from '@/timeline/observed'
import type { EditorSettings, ProjectInfo } from '../../../shared/api'
import {
  isWantMessage,
  LOCAL_CACHE_CHECK_LIMIT,
  LOCAL_CACHE_CHECK_PATH,
  type LocalCacheCheckResponse,
  SERVICE_WORKER_PATH,
  SERVICE_WORKER_PLUGIN_PARAM,
  SERVICE_WORKER_PROJECT_PARAM,
  servesVersion,
} from '../../../shared/local-cache'
import { localCacheCopy } from '../copy/local-cache/local-cache'
import { spanSeconds } from './admission'
import {
  type CacheLimits,
  type CacheOwner,
  type CacheTarget,
  type DownloadSnapshot,
  type Exclusive,
  type FrameSpan,
  type LengthOf,
  LocalCacheDownloader,
} from './downloader'

export const PLUGIN_ID = 'editor'
const DEFAULT_MAX_MB = 2048
const DEFAULT_MAX_DAYS = 30
const MB = 1024 * 1024
const DAY_MS = 24 * 60 * 60 * 1000
const PREPARE_WAIT_MS = 5000
const DOWNLOAD_LOCK = 'dfs-local-cache:download'
const CONTROL_WAIT_MS = 3000
const TOUCH_INTERVAL_MS = 60_000

export const NO_SERVICE_WORKER = (): string => copyOf(localCacheCopy).noWorker
export const NO_INDEXED_DB = (): string => copyOf(localCacheCopy).noStorage

export type LocalCacheState =
  | { kind: 'starting' }
  | { kind: 'off'; reason: string }
  | { kind: 'on'; snapshot: DownloadSnapshot }

export interface LocalCacheSite {
  projectId: string
  scope: string
  prefix: string
  checkUrl: string
  versionOf: (path: string) => number | string | null
  serviceWorker: boolean
}

let state: LocalCacheState = { kind: 'starting' }
let downloadsPaused = false
let downloader: LocalCacheDownloader | null = null
let opened: { db: IDBDatabase; owner: CacheOwner; site: LocalCacheSite } | null = null
const touched = new Map<string, number>()
const assembled = new Map<string, { id: string; blob: Blob }>()
let targets: { list: CacheTarget[]; playhead: () => number; settled: boolean } | null = null
let lengths: LengthOf | null = null
let limits: CacheLimits = localCacheLimitsOf(null)
const listeners = new Set<() => void>()

export function localCacheLimitsOf(settings: EditorSettings | null): CacheLimits {
  const values = (settings ?? {}) as Partial<Record<string, unknown>>
  const maxMB = typeof values.localCacheMaxMB === 'number' ? values.localCacheMaxMB : DEFAULT_MAX_MB
  const maxDays = typeof values.localCacheMaxDays === 'number' ? values.localCacheMaxDays : DEFAULT_MAX_DAYS
  return { maxBytes: maxMB * MB, maxAgeMs: maxDays * DAY_MS }
}

function setState(next: LocalCacheState) {
  state = next
  for (const listener of listeners) listener()
}

function describe(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

function pathnameOf(href: string) {
  return new URL(href, window.location.origin).pathname
}

export function remotionSite(project: ProjectInfo): LocalCacheSite {
  return {
    projectId: project.id,
    scope: pathnameOf(appUrl('')),
    prefix: pathnameOf(appUrl(`${project.staticPath}/`)),
    checkUrl: appUrl(LOCAL_CACHE_CHECK_PATH),
    versionOf: (path) => publicVersion(decodePublicPath(path)),
    serviceWorker: true,
  }
}

function staticUrlOf(site: LocalCacheSite, path: string) {
  const version = site.versionOf(path)
  const url = new URL(`${site.prefix}${path}`, window.location.origin)
  if (version !== null) url.searchParams.set('v', String(version))
  return url.href
}

function wantedPath(site: LocalCacheSite, href: string) {
  const url = new URL(href)
  if (url.origin !== window.location.origin || !url.pathname.startsWith(site.prefix)) return null
  return url.pathname.slice(site.prefix.length) || null
}

async function checkVersions(site: LocalCacheSite, paths: string[]) {
  const etags: Record<string, string | null> = {}
  for (let from = 0; from < paths.length; from += LOCAL_CACHE_CHECK_LIMIT) {
    const res = await fetch(site.checkUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ paths: paths.slice(from, from + LOCAL_CACHE_CHECK_LIMIT) }),
    })
    if (!res.ok) throw new Error(copyOf(localCacheCopy).verifyFailed(res.status))
    Object.assign(etags, ((await res.json()) as LocalCacheCheckResponse).etags)
  }
  return etags
}

const exclusive: Exclusive = (signal, task) =>
  navigator.locks ? navigator.locks.request(DOWNLOAD_LOCK, { signal }, task) : task()

async function register(container: ServiceWorkerContainer, owner: CacheOwner) {
  const script = new URL(appUrl(SERVICE_WORKER_PATH), window.location.origin)
  script.searchParams.set(SERVICE_WORKER_PLUGIN_PARAM, owner.plugin)
  script.searchParams.set(SERVICE_WORKER_PROJECT_PARAM, owner.project)
  const registration = await container.register(`${script.pathname}${script.search}`, {
    scope: appUrl(''),
    updateViaCache: 'none',
  })
  if (container.controller || registration.active?.state === 'activated') return
  await new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, CONTROL_WAIT_MS)
    container.addEventListener(
      'controllerchange',
      () => {
        clearTimeout(timer)
        resolve()
      },
      { once: true },
    )
  })
}

async function start(site: LocalCacheSite) {
  const container = 'serviceWorker' in navigator ? navigator.serviceWorker : null
  if (site.serviceWorker && !container) return setState({ kind: 'off', reason: NO_SERVICE_WORKER() })
  const db = await openLocalCache()
  if (!db) return setState({ kind: 'off', reason: NO_INDEXED_DB() })
  const hosted = parsePluginBase(appUrl(''))
  const owner = { plugin: hosted?.pluginId ?? PLUGIN_ID, project: hosted?.projectId ?? site.projectId }
  if (site.serviceWorker && container) {
    try {
      await register(container, owner)
    } catch (error) {
      return setState({ kind: 'off', reason: copyOf(localCacheCopy).registerFailed(describe(error)) })
    }
  }
  const instance = new LocalCacheDownloader({
    db,
    owner,
    scope: site.scope,
    urlOf: (path) => staticUrlOf(site, path),
    check: (paths) => checkVersions(site, paths),
    limits,
    exclusive,
  })
  try {
    await instance.prepare()
  } catch (error) {
    instance.dispose()
    return setState({ kind: 'off', reason: copyOf(localCacheCopy).readFailed(describe(error)) })
  }
  downloader = instance
  instance.setPaused(downloadsPaused)
  opened = { db, owner, site }
  instance.subscribe(() => setState({ kind: 'on', snapshot: instance.getSnapshot() }))
  setState({ kind: 'on', snapshot: instance.getSnapshot() })
  if (site.serviceWorker && container) {
    container.addEventListener('message', (event) => {
      const path = isWantMessage(event.data) ? wantedPath(site, event.data.url) : null
      if (path) void instance.want(path)
    })
    container.startMessages()
  }
  subscribeLocalCacheChanges((change) => {
    if (change.plugin === owner.plugin && (change.project === null || change.project === owner.project)) {
      void instance.cleared()
    }
  })
  instance.setLimits(limits)
  if (targets) instance.setTargets(targets.list, targets.playhead, targets.settled)
  if (lengths) instance.setLengths(lengths)
  void requestLocalCachePersistence().then((persistence) => instance.setPersistence(persistence))
}

export async function startLocalCache(site: LocalCacheSite, settings: EditorSettings | null) {
  limits = localCacheLimitsOf(settings)
  const started = start(site).catch((error: unknown) =>
    setState({ kind: 'off', reason: copyOf(localCacheCopy).failed(describe(error)) }),
  )
  await Promise.race([started, new Promise((resolve) => setTimeout(resolve, PREPARE_WAIT_MS))])
}

export function setLocalCacheLimits(settings: EditorSettings | null) {
  limits = localCacheLimitsOf(settings)
  downloader?.setLimits(limits)
}

export function recheckLocalCacheFiles(files: readonly string[]) {
  if (files.length === 0) return
  void downloader?.recheckPaths(files.map((file) => encodePublicPath(file.replace(/^\/+/, ''))))
}

export function pauseLocalCacheDownloads(paused: boolean) {
  downloadsPaused = paused
  downloader?.setPaused(paused)
}

export function wantLocalCacheFiles(paths: readonly string[]) {
  for (const path of paths) void downloader?.want(path)
}

let reading: Promise<Map<string, Blob>> | null = null

async function readFiles(): Promise<Map<string, Blob>> {
  const found = new Map<string, Blob>()
  if (!opened) return found
  const { db, owner, site } = opened
  const files = await listLocalCacheFiles(db, owner).catch(() => [])
  const usable = files.filter((file) => {
    if (file.kind !== 'static' || !file.key.startsWith(site.prefix)) return false
    const version = site.versionOf(file.path)
    return servesVersion(file, version === null ? null : String(version))
  })
  const missing = usable.filter((file) => assembled.get(file.key)?.id !== file.id)
  const read = await readLocalCacheBlobs(db, missing).catch(() => new Map<string, Blob | null>())
  for (const file of usable) {
    const blob = assembled.get(file.key)?.id === file.id ? assembled.get(file.key)?.blob : read.get(file.key)
    if (blob) {
      assembled.set(file.key, { id: file.id, blob })
      found.set(file.path, blob)
      continue
    }
    assembled.delete(file.key)
    await deleteLocalCacheFiles(db, [file]).catch(() => {})
    void downloader?.want(file.path)
  }
  return found
}

export function readLocalCacheFiles() {
  reading ??= readFiles().finally(() => {
    reading = null
  })
  return reading
}

export function touchLocalCacheFiles(paths: readonly string[]) {
  if (!opened) return
  const { db, site } = opened
  const now = Date.now()
  for (const path of paths) {
    const { key } = localCacheKeyOf(new URL(staticUrlOf(site, path)))
    if (now - (touched.get(key) ?? 0) < TOUCH_INTERVAL_MS) continue
    touched.set(key, now)
    void touchLocalCacheFile(db, key, now).catch(() => {})
  }
}

export function setLocalCacheTargets(list: CacheTarget[], playhead: () => number, settled: boolean) {
  targets = { list, playhead, settled }
  downloader?.setTargets(list, playhead, settled)
}

export function setLocalCacheLengths(lengthOf: LengthOf) {
  lengths = lengthOf
  downloader?.setLengths(lengthOf)
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useLocalCacheState() {
  return useSyncExternalStore(subscribe, () => state)
}

export function cacheTargetsOf(
  elements: readonly ObservedElement[],
  bases: readonly string[],
  origin: string,
  fps: number,
) {
  const spans = new Map<string, FrameSpan[]>()
  for (const { element, spans: observed } of elements) {
    const media = publicMediaOf(element.src, bases, origin)
    if (!media) continue
    const list = spans.get(media.path) ?? []
    list.push(...observed)
    spans.set(media.path, list)
  }
  return [...spans].map(([path, list]): CacheTarget => ({ path, spans: list, seconds: spanSeconds(list, fps) }))
}

export function useLocalCacheTargets(
  elements: readonly ObservedElement[],
  scanning: boolean,
  project: ProjectInfo,
  playhead: () => number,
  fps: number,
  lengthOf: LengthOf,
) {
  useEffect(() => {
    const bases = [appUrl(project.staticPath), appUrl(project.originalStaticPath)]
    setLocalCacheTargets(cacheTargetsOf(elements, bases, window.location.origin, fps), playhead, !scanning)
  }, [elements, scanning, project, playhead, fps])
  useEffect(() => setLocalCacheLengths(lengthOf), [lengthOf])
}
