import { useSyncExternalStore } from 'react'
import type {
  BrowsePlacesResponse,
  DirectoryCheckResponse,
  DirectoryPurpose,
  MakeDirectoryResponse,
  NativePickResponse,
} from '../../../shared/api'
import { api } from './api'

export function browsePlaces() {
  return api<BrowsePlacesResponse>('/api/browse/places')
}

export function checkDirectory(path: string, purpose: DirectoryPurpose) {
  return api<DirectoryCheckResponse>('/api/browse/check', { method: 'POST', body: { path, purpose } })
}

export function makeDirectory(parent: string, name: string) {
  return api<MakeDirectoryResponse>('/api/browse/mkdir', { method: 'POST', body: { parent, name } })
}

export function pickWithSystemDialog(start: string | null) {
  return api<NativePickResponse>('/api/browse/native', { method: 'POST', body: start ? { start } : {} })
}

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]', '::1'])

export function pageIsLocal(hostname = location.hostname) {
  return LOOPBACK.has(hostname.toLowerCase())
}

export interface PickerRequest {
  title: string
  purpose: DirectoryPurpose
  confirmLabel: string
  start?: string | null
  current?: string | null
  defaultPath?: string | null
  onPick?: (path: string) => Promise<string | null>
}

interface OpenPicker extends PickerRequest {
  id: number
  resolve: (path: string | null) => void
}

let open: OpenPicker | null = null
let nextId = 1
const listeners = new Set<() => void>()

function emit() {
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function openDirectoryPicker(request: PickerRequest): Promise<string | null> {
  open?.resolve(null)
  return new Promise((resolve) => {
    open = { ...request, id: nextId++, resolve }
    emit()
  })
}

export function closeDirectoryPicker(path: string | null) {
  const current = open
  open = null
  emit()
  current?.resolve(path)
}

export function useOpenDirectoryPicker() {
  return useSyncExternalStore(subscribe, () => open)
}
