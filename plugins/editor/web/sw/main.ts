import { getLocalCacheFile, localCacheKeyOf, openLocalCache, touchLocalCacheFile } from '@dfs/contracts/local-cache'
import {
  type CachedRoute,
  cachedPathOf,
  cachedRouteOf,
  isBorrowedVersion,
  isTransientMedia,
  LOCAL_CACHE_DOWNLOAD_HEADER,
  LOCAL_CACHE_WANT,
  SERVICE_WORKER_PLUGIN_PARAM,
  SERVICE_WORKER_PROJECT_PARAM,
  servesVersion,
  type WantMessage,
} from '../../shared/local-cache.ts'
import { cachedResponse, ownResponse, storeDerivedResponse } from './serve.ts'

declare const self: ServiceWorkerGlobalScope

const TOUCH_INTERVAL_MS = 60_000
const scopePath = new URL(self.registration.scope).pathname
const params = new URL(self.location.href).searchParams
const plugin = params.get(SERVICE_WORKER_PLUGIN_PARAM) ?? ''
const project = params.get(SERVICE_WORKER_PROJECT_PARAM) ?? ''
const touched = new Map<string, number>()
const wanted = new Map<string, Set<string>>()
let database: Promise<IDBDatabase | null> | null = null

function openDatabase() {
  database ??= openLocalCache()
  return database
}

function forgetDatabase() {
  database = null
}

self.addEventListener('install', () => {
  void self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim())
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET' || !plugin || !project || request.headers.has(LOCAL_CACHE_DOWNLOAD_HEADER)) return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin || !url.pathname.startsWith(scopePath)) return
  const rel = url.pathname.slice(scopePath.length)
  const route = cachedRouteOf(rel)
  const path = route && cachedPathOf(route, rel, url)
  if (!route || !path) return
  event.respondWith(respond(event, url, route, path))
})

async function respond(event: FetchEvent, url: URL, route: CachedRoute, path: string): Promise<Response> {
  if (route === 'static' && isBorrowedVersion(url.searchParams.get('v'))) return ownResponse(await fetch(event.request))
  const db = await openDatabase()
  if (!db) return route === 'static' ? ownResponse(await fetch(event.request)) : fetch(event.request)
  const { key, version } = localCacheKeyOf(url)
  const file = await getLocalCacheFile(db, key).catch(() => {
    forgetDatabase()
    return null
  })
  if (file && servesVersion(file, version)) {
    event.waitUntil(touch(db, key))
    const lost = () => {
      wanted.get(event.clientId)?.delete(key)
      void want(event.clientId, key, url)
    }
    return cachedResponse(db, file, event.request.headers.get('Range'), route === 'static' ? lost : undefined)
  }
  if (route === 'static') {
    event.waitUntil(want(event.clientId, key, url))
    return ownResponse(await fetch(event.request))
  }
  const response = await fetch(event.request)
  if (response.status === 200 && !isTransientMedia(response.headers)) {
    const owner = { key, version, plugin, project, path, now: Date.now() }
    event.waitUntil(storeDerivedResponse(db, response.clone(), owner).catch(() => null))
  }
  return response
}

async function touch(db: IDBDatabase, key: string) {
  const now = Date.now()
  if (now - (touched.get(key) ?? 0) < TOUCH_INTERVAL_MS) return
  touched.set(key, now)
  await touchLocalCacheFile(db, key, now).catch(() => {})
}

async function want(clientId: string, key: string, url: URL) {
  if (!clientId) return
  const keys = wanted.get(clientId) ?? new Set<string>()
  if (keys.has(key)) return
  keys.add(key)
  wanted.set(clientId, keys)
  const client = await self.clients.get(clientId)
  const message: WantMessage = { type: LOCAL_CACHE_WANT, url: url.href }
  client?.postMessage(message)
}
