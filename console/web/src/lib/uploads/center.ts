import type { UploadSession } from '@dfs/contracts'
import {
  isOpenUploads,
  parseViewUpload,
  UPLOAD_RESULT,
  type UploadReply,
  type UploadResultMessage,
} from '@dfs/contracts/uploads'
import { registerUnsaved } from '@dfs/ui/lib/page-version'
import { batchTarget, UploadCenter, type UploadSnapshot } from '@dfs/ui/lib/upload-center'
import { useSyncExternalStore } from 'react'
import { ensureLibraryRunning, libraryUrl } from './library'

export const uploadCenter = new UploadCenter({ base: libraryUrl(''), ensure: ensureLibraryRunning })
registerUnsaved(() => uploadCenter.hasLocalWork())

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

export function threadBatchIds(snapshot: UploadSnapshot, threadKeys: readonly string[]) {
  return snapshot.batches
    .filter((batch) => {
      const target = batchTarget(batch)
      return target?.kind === 'thread' && threadKeys.includes(target.threadKey) && batch.deviceId === snapshot.device
    })
    .map((batch) => batch.id)
}

export function threadItems(snapshot: UploadSnapshot, threadKeys: readonly string[]): UploadSession[] {
  return threadBatchIds(snapshot, threadKeys).flatMap((id) => snapshot.items[id] ?? [])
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
