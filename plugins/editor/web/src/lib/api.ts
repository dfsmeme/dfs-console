import { type AssetBrief, type EditDoc, PROJECT_ENGINE_PATH } from '@dfs/contracts'
import { openEventSocket, shareWhileShown } from '@dfs/ui/lib/event-socket'
import { useEffect, useRef, useSyncExternalStore } from 'react'
import { encodePublicPath } from '@/remotion/static-files'
import type {
  EditorSettings,
  EditResponse,
  EditSaveResponse,
  ElementsRequest,
  ElementsResponse,
  HyperframesResponse,
  InstallStatus,
  LocateRequest,
  LocateResponse,
  MediaInfo,
  MediaRoot,
  MediaTagsResponse,
  ProjectAssetsState,
  ProjectResponse,
  RoughCutResponse,
  SandboxPassResponse,
  ServerEvent,
  ServerEventType,
} from '../../../shared/api'
import { stateForPublicDir } from '../../../shared/asset-manifest'
import type { ClimbPlayResponse, ClimbsResponse } from '../../../shared/climb'
import type { JianyingReply, JianyingRequest, JianyingState } from '../../../shared/jianying'
import { appUrl } from './app-url'
import { enterFrameSite, mediaApiUrl, mediaSite } from './media-site'

export async function fetchProject(): Promise<ProjectResponse> {
  const res = await fetch(appUrl('api/project'))
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`)
  return res.json()
}

let loadedSettings: EditorSettings | null = null

export async function fetchSettings(): Promise<EditorSettings> {
  const res = await fetch(appUrl('api/settings'))
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`)
  loadedSettings = (await res.json()) as EditorSettings
  return loadedSettings
}

export async function startInstall(target?: { base: string; version: string }): Promise<InstallStatus> {
  const res = target
    ? await fetch(target.base + PROJECT_ENGINE_PATH, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'restore-dependencies', version: target.version }),
      })
    : await fetch(appUrl('api/install'), { method: 'POST' })
  if (!res.ok) throw await errorOf(res)
  return res.json()
}

async function errorOf(res: Response) {
  const body = (await res.json().catch(() => null)) as { error?: string } | null
  return new Error(body?.error ?? `${res.status} ${res.statusText}`)
}

export async function fetchMediaInfo(
  path: string,
  signal?: AbortSignal,
  root: MediaRoot = 'public',
): Promise<MediaInfo | null> {
  const name = root === 'repo' ? 'repo' : 'path'
  const res = await fetch(mediaApiUrl(`media-info?${name}=${encodeURIComponent(encodePublicPath(path))}`), {
    signal,
    cache: 'no-store',
    priority: 'high',
  })
  if (!res.ok) throw await errorOf(res)
  if (res.status === 204) return null
  return res.json()
}

type Listener = (event: ServerEvent) => void
type EventOf<T extends ServerEventType> = Extract<ServerEvent, { type: T }>

type FrameEventType = 'frame-compression' | 'frame-public'

const listeners = new Set<Listener>()
const latest = new Map<ServerEventType, ServerEvent>()
const latestFrames = new Map<string, ServerEvent>()

function frameKey(type: FrameEventType, dir: string) {
  return `${type}\0${dir}`
}

function siteEventOf(event: ServerEvent): ServerEvent | null {
  const dir = mediaSite().frameDir
  if (dir === null) return null
  if (event.type === 'frame-public' && event.dir === dir)
    return { type: 'public', files: event.files, sourceChanged: event.sourceChanged }
  if (event.type === 'frame-compression' && event.dir === dir) return { type: 'compression', status: event.status }
  return null
}

const serverEvents = shareWhileShown(() =>
  openEventSocket<ServerEvent>({
    path: appUrl('api/events'),
    healthPath: appUrl('api/health'),
    onMessage: (event) => {
      latest.set(event.type, event)
      if (event.type === 'frame-compression' || event.type === 'frame-public')
        latestFrames.set(frameKey(event.type, event.dir), event)
      const own = siteEventOf(event)
      if (own) latest.set(own.type, own)
      for (const listener of listeners) {
        listener(event)
        if (own) listener(own)
      }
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

function useLatest<T extends ServerEventType>(type: T) {
  return useSyncExternalStore(subscribeServerEvents, () => latestOf(type))
}

export function useEnginesState() {
  return useLatest('engines')?.state ?? null
}

export function useEditorSettings() {
  return useLatest('settings')?.settings ?? loadedSettings
}

export function useRendersEvent() {
  return useLatest('renders')?.state ?? null
}

export function useCompressionStatus() {
  return useLatest('compression')?.status ?? null
}

export function useInstallStatus() {
  return useLatest('install')?.status ?? null
}

export function useTypecheckStatus() {
  return useLatest('typecheck')?.status ?? null
}

export function usePackageHash() {
  return useLatest('package')?.hash ?? null
}

export function serverEvent<T extends ServerEventType>(type: T, timeoutMs: number) {
  const known = latestOf(type)
  if (known) return Promise.resolve(known)
  return new Promise<EventOf<T> | null>((resolve) => {
    let release = () => {}
    const finish = (event: EventOf<T> | null) => {
      clearTimeout(timer)
      release()
      resolve(event)
    }
    const timer = setTimeout(() => finish(null), timeoutMs)
    release = subscribeServerEvents((event) => {
      if (event.type === type) finish(event as EventOf<T>)
    })
  })
}

function latestFrameOf<T extends FrameEventType>(type: T, dir: string) {
  return (latestFrames.get(frameKey(type, dir)) as EventOf<T> | undefined) ?? null
}

export function enterFrameEvents(slug: string, dir: string) {
  enterFrameSite(slug, dir)
  for (const type of ['frame-public', 'frame-compression'] as const) {
    const known = latestFrameOf(type, dir)
    const own = known ? siteEventOf(known) : null
    if (own) latest.set(own.type, own)
  }
}

export function frameEvent<T extends FrameEventType>(type: T, dir: string, timeoutMs: number) {
  const known = latestFrameOf(type, dir)
  if (known) return Promise.resolve(known)
  return new Promise<EventOf<T> | null>((resolve) => {
    let release = () => {}
    const finish = (event: EventOf<T> | null) => {
      clearTimeout(timer)
      release()
      resolve(event)
    }
    const timer = setTimeout(() => finish(null), timeoutMs)
    release = subscribeServerEvents((event) => {
      if (event.type === type && event.dir === dir) finish(event as EventOf<T>)
    })
  })
}

export function useFrameCompression(dir: string) {
  return useSyncExternalStore(subscribeServerEvents, () => latestFrameOf('frame-compression', dir))?.status ?? null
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

const framedAssets = new WeakMap<ProjectAssetsState, ProjectAssetsState>()

function siteAssets(state: ProjectAssetsState | null) {
  const dir = mediaSite().frameDir
  if (!state || dir === null) return state
  let framed = framedAssets.get(state)
  if (!framed) {
    framed = stateForPublicDir(state, dir)
    framedAssets.set(state, framed)
  }
  return framed
}

export function useProjectAssets() {
  return siteAssets(useLatest('assets')?.state ?? null)
}

export function refreshProjectAssets() {
  return fetch(appUrl('api/project-assets'), { cache: 'no-store' }).then(
    () => {},
    () => {},
  )
}

export async function fetchLibraryAsset(
  id: string,
  signal?: AbortSignal,
): Promise<{ asset: AssetBrief | null; error: string | null }> {
  const res = await fetch(appUrl(`api/library/${encodeURIComponent(id)}`), { signal, cache: 'no-store' })
  if (!res.ok) throw await errorOf(res)
  return res.json()
}

async function engineJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(appUrl(path), { cache: 'no-store', ...init })
  if (!res.ok) throw await errorOf(res)
  return res.json() as Promise<T>
}

function enginePost<T>(path: string, body: unknown) {
  return engineJson<T>(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

export async function fetchVideoVersions() {
  try {
    const response = await fetch(mediaApiUrl('video-previews'), { signal: AbortSignal.timeout(4000) })
    if (response.ok) return (await response.json()) as Record<string, string>
  } catch {}
  return {}
}

export function fetchHyperframes(slug: string) {
  return engineJson<HyperframesResponse>(`api/hyperframes/${slug}`)
}

export function fetchEdit(slug: string) {
  return engineJson<EditResponse>(`api/hyperframes/${slug}/edit`)
}

export function saveEdit(slug: string, request: { revision: string; doc: EditDoc; duration?: number | null }) {
  return engineJson<EditSaveResponse>(`api/hyperframes/${slug}/edit`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
  })
}

export function requestRoughCut(slug: string, captions: boolean) {
  return enginePost<RoughCutResponse>(`api/hyperframes/${slug}/edit/rough`, { captions })
}

export function fetchJianying() {
  return engineJson<JianyingState>('api/jianying')
}

export function startJianying(request: JianyingRequest) {
  return enginePost<JianyingReply>('api/jianying', request)
}

export function cancelJianying() {
  return enginePost<JianyingState>('api/jianying/cancel', {})
}

export function jianyingZipUrl(id: string) {
  return appUrl(`api/jianying/zip/${encodeURIComponent(id)}`)
}

export function fetchClimbs() {
  return engineJson<ClimbsResponse>('api/climbs')
}

export function climbMediaUrl(hash: string) {
  return appUrl(`api/climbs/media/${hash}`)
}

export function requestClimbPlay(climbId: string, n: number, pass: string | null) {
  return enginePost<ClimbPlayResponse>(`api/climbs/${encodeURIComponent(climbId)}/rounds/${n}/play`, { pass })
}

export function requestSandboxPass(slug: string, pass: string | null) {
  return enginePost<SandboxPassResponse>(`api/hyperframes/${slug}/pass`, { pass })
}

export function fetchMediaTags(slug: string, signal?: AbortSignal) {
  return engineJson<MediaTagsResponse>(`api/hyperframes/${slug}/media-tags`, { signal })
}

export function locateHyperframes(slug: string, request: LocateRequest) {
  return enginePost<LocateResponse>(`api/hyperframes/${slug}/locate`, request)
}

export function locateHyperframesElements(slug: string, request: ElementsRequest) {
  return enginePost<ElementsResponse>(`api/hyperframes/${slug}/elements`, request)
}

export function hyperframesStillUrl(slug: string, seconds: number) {
  return appUrl(`api/hyperframes/${slug}/still?seconds=${Math.round(seconds * 1000) / 1000}`)
}
