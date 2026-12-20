import { useSyncExternalStore } from 'react'
import type {
  ProviderId,
  SettingInfo,
  SettingJson,
  SettingResponse,
  SettingRestartResponse,
  SettingsSnapshot,
} from '../../../shared/api'
import { tildePath } from '../../../shared/home-path'
import { ApiError, api } from './api'
import { subscribeConsoleEvents } from './events'

export interface SettingsState {
  snapshot: SettingsSnapshot | null
  error: string | null
}

export function shownSettingValue(setting: Pick<SettingInfo, 'path'>, value: SettingJson, home: string | null) {
  return setting.path ? tildePath(String(value), home) : String(value)
}

export function applySettingUpdates(snapshot: SettingsSnapshot, updates: SettingInfo[]): SettingsSnapshot {
  const byKey = new Map(updates.map((setting) => [setting.key, setting]))
  const known = new Set(snapshot.settings.map((setting) => setting.key))
  return {
    ...snapshot,
    settings: [
      ...snapshot.settings.map((setting) => byKey.get(setting.key) ?? setting),
      ...updates.filter((setting) => !known.has(setting.key)),
    ],
  }
}

let state: SettingsState = { snapshot: null, error: null }
let loadSeq = 0
let stopEvents: (() => void) | null = null
const listeners = new Set<() => void>()

function setState(next: SettingsState) {
  state = next
  for (const listener of listeners) listener()
}

function load() {
  const request = ++loadSeq
  const sentAt = eventSeq
  api<SettingsSnapshot>('/api/settings')
    .then((snapshot) => {
      if (request !== loadSeq) return
      const updates = [...eventSeen.values()].filter((entry) => entry.seq > sentAt).map((entry) => entry.setting)
      setState({ snapshot: applySettingUpdates(snapshot, updates), error: null })
    })
    .catch((error: Error) => {
      if (request === loadSeq) setState({ ...state, error: error.message })
    })
}

export function reloadSettings() {
  load()
}

interface SeenEvent {
  seq: number
  value: SettingJson
}

export function eventIsNewer(seen: SeenEvent | undefined, sentAt: number, value: SettingJson) {
  return seen !== undefined && seen.seq > sentAt && JSON.stringify(seen.value) === JSON.stringify(value)
}

const eventSeen = new Map<string, SeenEvent & { setting: SettingInfo }>()
let eventSeq = 0

function mergeEvent(updates: SettingInfo[]) {
  for (const update of updates) eventSeen.set(update.key, { seq: ++eventSeq, value: update.value, setting: update })
  merge(updates)
}

function merge(updates: SettingInfo[]) {
  if (state.snapshot) setState({ ...state, snapshot: applySettingUpdates(state.snapshot, updates) })
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  if (!stopEvents) {
    stopEvents = subscribeConsoleEvents({
      onEvent: (event) => {
        if (event.type === 'settings') mergeEvent(event.settings)
      },
      onReconnect: load,
    })
    load()
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size || !stopEvents) return
    stopEvents()
    stopEvents = null
  }
}

export function useSettings() {
  return useSyncExternalStore(subscribe, () => state)
}

export function useSetting(key: string) {
  return useSettings().snapshot?.settings.find((setting) => setting.key === key)
}

function accept(response: SettingResponse, sentAt: number) {
  if (!response.ok) throw new ApiError(400, response.error)
  const seen = eventSeen.get(response.setting.key)
  if (!seen || seen.seq <= sentAt) mergeEvent([response.setting])
  else if (!eventIsNewer(seen, sentAt, response.setting.value)) load()
  return response.setting
}

export async function saveSetting(key: string, value: SettingJson) {
  const sentAt = eventSeq
  return accept(
    await api<SettingResponse>(`/api/settings/${encodeURIComponent(key)}`, { method: 'POST', body: { value } }),
    sentAt,
  )
}

export async function changeProvider(id: ProviderId, addition: { restore: boolean; enabled: boolean } | null) {
  const sentAt = eventSeq
  try {
    const result = await api<SettingResponse>(`/api/providers/${id}/${addition ? 'add' : 'remove'}`, {
      method: 'POST',
      body: addition ?? undefined,
    })
    return accept(result, sentAt)
  } catch (error) {
    reloadSettings()
    throw error
  }
}

export async function resetSetting(key: string) {
  const sentAt = eventSeq
  return accept(
    await api<SettingResponse>(`/api/settings/${encodeURIComponent(key)}/reset`, { method: 'POST' }),
    sentAt,
  )
}

export async function restartForSetting(key: string) {
  return api<SettingRestartResponse>(`/api/settings/${encodeURIComponent(key)}/restart`, { method: 'POST' })
}
