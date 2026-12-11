import { bothOf, copyOf, type LocalizedText, localized } from '@dfs/contracts'
import { useSyncExternalStore } from 'react'
import type {
  StorageChangeResponse,
  StorageMove,
  StorageOldResponse,
  StoragePlanResponse,
  StorageStatus,
} from '../../../shared/api'
import { storageCopy } from '../copy/lib/storage'
import { api } from './api'
import { subscribeConsoleEvents } from './events'

let status: StorageStatus | null = null
let error: string | null = null
let stopEvents: (() => void) | null = null
const listeners = new Set<() => void>()

function emit() {
  for (const listener of listeners) listener()
}

export function newerStatus(current: StorageStatus | null, next: StorageStatus) {
  return current === null || next.revision > current.revision
}

function set(next: StorageStatus, fresh = false) {
  if (!fresh && !newerStatus(status, next)) return
  status = next
  error = null
  emit()
}

export function reloadStorage() {
  api<StorageStatus>('/api/storage')
    .then((next) => set(next, true))
    .catch((e: Error) => {
      error = e.message
      emit()
    })
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  if (!stopEvents) {
    stopEvents = subscribeConsoleEvents({
      onEvent: (event) => {
        if (event.type === 'storage') set(event.storage)
      },
      onReconnect: reloadStorage,
    })
    reloadStorage()
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size || !stopEvents) return
    stopEvents()
    stopEvents = null
  }
}

export function useStorage() {
  const current = useSyncExternalStore(subscribe, () => status)
  const failure = useSyncExternalStore(subscribe, () => error)
  return { status: current, error: failure }
}

export function planStorageMove(dir: string) {
  return api<StoragePlanResponse>('/api/storage/plan', { method: 'POST', body: { dir } })
}

export async function changeStorageDir(dir: string) {
  const result = await api<StorageChangeResponse>('/api/storage', { method: 'POST', body: { dir } })
  if (result.ok) set(result.status)
  return result
}

export function decideStorageWait(wait: boolean) {
  return api<{ ok: boolean }>('/api/storage/wait', { method: 'POST', body: { wait } })
}

export async function removeOldStorage(dir: string) {
  const result = await api<StorageOldResponse>('/api/storage/old/remove', { method: 'POST', body: { dir } })
  if (result.ok) set(result.status)
  return result
}

export function moveRunning(move: StorageMove | null) {
  return (
    move !== null &&
    (move.state === 'pausing' || move.state === 'waiting' || move.state === 'moving' || move.state === 'verifying')
  )
}

const MOVE_LABELS: Record<StorageMove['state'], LocalizedText> = {
  pausing: bothOf(storageCopy, 'pausing'),
  waiting: bothOf(storageCopy, 'waiting'),
  moving: bothOf(storageCopy, 'moving'),
  verifying: bothOf(storageCopy, 'verifying'),
  done: bothOf(storageCopy, 'done'),
  failed: bothOf(storageCopy, 'failed'),
  cancelled: bothOf(storageCopy, 'cancelled'),
}

export function moveLabel(move: StorageMove) {
  if (move.state === 'moving' && move.mode === 'copy') return copyOf(storageCopy).copying
  return localized(MOVE_LABELS[move.state])
}

export function moveFraction(move: StorageMove) {
  if (move.state === 'done') return 1
  if (move.totalBytes > 0) return Math.min(1, move.doneBytes / move.totalBytes)
  if (move.totalFiles > 0) return Math.min(1, move.doneFiles / move.totalFiles)
  return 0
}

export function formatBytes(bytes: number) {
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let value = bytes
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit++
  }
  return `${unit === 0 ? value : value.toFixed(value >= 100 ? 0 : 1)} ${units[unit]}`
}
