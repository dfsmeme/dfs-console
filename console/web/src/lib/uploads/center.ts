import type { UploadSession } from '@dfs/contracts'
import { copyOf, parseRemoteRef, REMOTE_REF_PREFIX, UPLOAD_GRANT_HEADER } from '@dfs/contracts'
import { formatPageApi, PAGE_API_HEADER } from '@dfs/contracts/page-version'
import {
  isOpenUploads,
  parseViewUpload,
  UPLOAD_RESULT,
  type UploadReply,
  type UploadResultMessage,
} from '@dfs/contracts/uploads'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { registerUnsaved } from '@dfs/ui/lib/page-version'
import { batchTarget, UploadCenter, type UploadSnapshot } from '@dfs/ui/lib/upload-center'
import { useSyncExternalStore } from 'react'
import type { RemoteUploadRoute } from '../../../../shared/api'
import { CONSOLE_API_VERSION } from '../../../../shared/build'
import { libraryUploadCopy } from '../../copy/lib/uploads/library'
import { ensureLibraryRunning, libraryUrl } from './library'

export const uploadCenter = new UploadCenter({
  base: libraryUrl(''),
  ensure: ensureLibraryRunning,
  onCancelWarning: (title) => {
    if (!panelOpen) toastManager.add({ title, type: 'warning' })
  },
})
registerUnsaved(() => uploadCenter.hasLocalWork())

const PROBE_MS = 2500
const ROUTE_FRESH_MS = 10 * 60 * 1000

export function isRemoteProject(projectId: string | null): projectId is string {
  return projectId?.startsWith(REMOTE_REF_PREFIX) === true
}

async function reachable(base: string, fingerprint: string) {
  try {
    const res = await fetch(`${base}api/health`, { cache: 'no-store', signal: AbortSignal.timeout(PROBE_MS) })
    const body = (await res.json()) as { fingerprint?: unknown }
    return res.ok && body.fingerprint === fingerprint
  } catch {
    return false
  }
}

export interface RemoteCenter {
  center: UploadCenter
  machine: () => string
}

function remoteCenter(projectId: string): RemoteCenter {
  const id = encodeURIComponent(projectId)
  const relay = `/api/remote/projects/${id}/assets/`
  let machine = ''
  let direct: string | null = null
  let directGeneration: number | undefined
  let routed: Promise<void> | null = null
  let routedAt = 0
  const route = async () => {
    const res = await fetch(`/api/remote/projects/${id}/upload-route`, {
      headers: { [PAGE_API_HEADER]: formatPageApi({ console: CONSOLE_API_VERSION }) },
      cache: 'no-store',
      credentials: 'same-origin',
    })
    if (!res.ok) throw new Error(`${res.status}`)
    const found = (await res.json()) as RemoteUploadRoute
    machine = found.machine
    direct = null
    for (const base of found.direct?.bases ?? [])
      if (found.direct && (await reachable(base, found.direct.fingerprint))) {
        direct = base
        directGeneration = found.generation
        break
      }
  }
  const center = new UploadCenter({
    base: (generation) => (generation !== undefined && generation !== directGeneration ? relay : (direct ?? relay)),
    remote: {
      projectId,
      async check(generation) {
        const response = await fetch(`${relay}api/health`, {
          cache: 'no-store',
          credentials: 'same-origin',
          headers: { [UPLOAD_GRANT_HEADER]: String(generation) },
        })
        const status = (await response.json().catch(() => null)) as { ok?: boolean; unreachable?: boolean } | null
        if (!status || status.unreachable || response.status >= 500) return 'offline'
        return response.ok && status.ok === true ? 'current' : 'changed'
      },
    },
    events: false,
    hashFirst: true,
    holdOffline: true,
    desktop: null,
    offlineText: () => copyOf(libraryUploadCopy).remoteOffline(machine || '?'),
    onNetworkError: () => {
      if (direct) {
        direct = null
        routedAt = 0
      }
    },
    ensure: async () => {
      if (!routed || Date.now() - routedAt > ROUTE_FRESH_MS) {
        routedAt = Date.now()
        routed = route().catch((error: Error) => {
          routed = null
          throw error
        })
      }
      await routed
    },
  })
  registerUnsaved(() => center.hasLocalWork())
  return { center, machine: () => machine }
}

const remoteCenters = new Map<string, RemoteCenter>()

export function remoteCenterOf(projectId: string) {
  let found = remoteCenters.get(projectId)
  if (!found) {
    found = remoteCenter(projectId)
    remoteCenters.set(projectId, found)
  }
  return found
}

export function centerFor(projectId: string | null) {
  return isRemoteProject(projectId) ? remoteCenterOf(projectId).center : uploadCenter
}

let panelOpen = false
const panelListeners = new Set<() => void>()

function setPanel(open: boolean) {
  if (panelOpen === open) return
  panelOpen = open
  for (const listener of panelListeners) listener()
}

export const openUploadsPanel = () => setPanel(true)
export const closeUploadsPanel = () => setPanel(false)

export function useUploadsPanelOpen() {
  return useSyncExternalStore(
    (listener) => {
      panelListeners.add(listener)
      return () => panelListeners.delete(listener)
    },
    () => panelOpen,
  )
}

async function answerUpload(data: unknown, source: MessageEventSource) {
  const request = parseViewUpload(data)
  if (!request) return
  const { files, folderPaths, target, roots } = request.params
  let result: UploadReply
  try {
    const submitted = await uploadCenter.submit(
      files.map((file, index) => ({ file, folderPath: folderPaths[index] ?? null })),
      target,
      roots as FileSystemHandle[],
    )
    result = { ok: true, ...submitted }
  } catch (error) {
    result = { ok: false, error: (error as Error).message }
  }
  const reply: UploadResultMessage = { method: UPLOAD_RESULT, id: request.id, result }
  ;(source as Window).postMessage(reply, location.origin)
}

if (typeof window !== 'undefined') {
  uploadCenter.onOpenPanel(openUploadsPanel)
  window.addEventListener('message', (event) => {
    if (event.origin !== location.origin || !event.source || event.source === window) return
    if (isOpenUploads(event.data)) {
      openUploadsPanel()
      return
    }
    void answerUpload(event.data, event.source)
  })
}

export function newThreadKey(projectId: string | null, generation: string | null) {
  return `new:${projectId ?? ''}${generation ? `:${generation}` : ''}`
}

export function draftSnapshot(snapshot: UploadSnapshot, project: string | null, generation?: number) {
  const remote = isRemoteProject(project)
  const matches = (target: ReturnType<typeof batchTarget>) => {
    if (target?.kind !== 'thread') return false
    if (!remote) return target.projectId === project
    return (
      Number.isSafeInteger(generation) &&
      (generation ?? 0) > 0 &&
      target.grantGeneration === generation &&
      !!target.projectId &&
      (target.projectId === project || target.projectId === parseRemoteRef(project)?.id)
    )
  }
  const batches = snapshot.batches.filter(
    (batch) => snapshot.device && batch.deviceId === snapshot.device && matches(batchTarget(batch)),
  )
  return { ...snapshot, batches, held: snapshot.held.filter(({ target }) => matches(target)) }
}

export function threadSnapshot(snapshot: UploadSnapshot, project: string | null, generation?: number) {
  if (!isRemoteProject(project)) return snapshot
  const draft = draftSnapshot(snapshot, project, generation)
  const items = Object.fromEntries(
    draft.batches.map(({ id }) => [id, (snapshot.items[id] ?? []).filter((item) => item.batchId === id)]),
  )
  return { ...draft, items }
}

export function threadUploads(snapshot: UploadSnapshot, threadKeys: readonly string[]) {
  const batches = new Set<string>()
  const items: UploadSession[] = []
  const choices = new Map<string, string>()
  let listedTarget: UploadSnapshot['batches'][number]['target'] | undefined
  for (const { id, target } of snapshot.held) {
    if (target.kind !== 'thread' || !threadKeys.includes(target.threadKey)) continue
    batches.add(id)
    for (const item of snapshot.localByBatch.get(id) ?? [])
      if (item.selectionId) choices.set(`${id}:${item.id}`, item.selectionId)
  }
  for (const batch of snapshot.batches) {
    if (batch.deviceId !== snapshot.device) continue
    const target = batchTarget(batch)
    if (target?.kind !== 'thread' || !threadKeys.includes(target.threadKey)) continue
    batches.add(batch.id)
    listedTarget ??= batch.target
    for (const item of snapshot.items[batch.id] ?? []) {
      items.push(item)
      const selectionId = target.selectionIds?.[item.ordinal]
      if (selectionId && item.batchId === batch.id) choices.set(`${batch.id}:${item.id}`, selectionId)
    }
  }
  return { snapshot, batches, items, choices, listedTarget }
}

const DELIVERED_KEY = 'dfs-upload-delivered'
const DELIVERED_LIMIT = 500

function deliveredIds(): string[] {
  try {
    const value = JSON.parse(localStorage.getItem(DELIVERED_KEY) ?? '[]') as unknown
    return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : []
  } catch {
    return []
  }
}

export function wasDelivered(id: string) {
  return deliveredIds().includes(id)
}

export function markDelivered(id: string) {
  try {
    const next = [...deliveredIds().filter((entry) => entry !== id), id].slice(-DELIVERED_LIMIT)
    localStorage.setItem(DELIVERED_KEY, JSON.stringify(next))
  } catch {}
}
