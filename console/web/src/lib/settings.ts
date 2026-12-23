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
import type { ModelEdit, ModelEditResponse } from '../../../shared/provider-models'
import { ApiError, api } from './api'
import { subscribeConsoleEvents } from './events'

export interface SettingsState {
  snapshot: SettingsSnapshot | null
  error: string | null
}

export function shownSettingValue(
  setting: Pick<SettingInfo, 'path' | 'secret'>,
  value: SettingJson,
  home: string | null,
) {
  if (setting.secret) return ''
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
  revisions?: string[]
}

export function eventIsNewer(seen: SeenEvent | undefined, sentAt: number, value: SettingJson, revisions?: string[]) {
  return (
    seen !== undefined &&
    seen.seq > sentAt &&
    JSON.stringify([seen.value, seen.revisions]) === JSON.stringify([value, revisions])
  )
}

const eventSeen = new Map<string, SeenEvent & { setting: SettingInfo }>()
let eventSeq = 0

function mergeEvent(updates: SettingInfo[]) {
  for (const update of updates)
    eventSeen.set(update.key, {
      seq: ++eventSeq,
      value: update.value,
      revisions: update.revisions,
      setting: update,
    })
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

function acceptSetting(setting: SettingInfo, sentAt: number) {
  const seen = eventSeen.get(setting.key)
  if (!seen || seen.seq <= sentAt) mergeEvent([setting])
  else if (!eventIsNewer(seen, sentAt, setting.value, setting.revisions)) load()
}

export class SettingOutdated extends Error {
  readonly setting: SettingInfo

  constructor(message: string, setting: SettingInfo) {
    super(message)
    this.setting = setting
  }
}

function accept(response: SettingResponse, sentAt: number) {
  if (!response.ok) {
    if (!response.setting) throw new ApiError(400, response.error)
    acceptSetting(response.setting, sentAt)
    throw new SettingOutdated(response.error, response.setting)
  }
  acceptSetting(response.setting, sentAt)
  return response.setting
}

export async function saveSetting(key: string, value: SettingJson, revisions?: string[], attempt?: string) {
  const sentAt = eventSeq
  return accept(
    await api<SettingResponse>(`/api/settings/${encodeURIComponent(key)}`, {
      method: 'POST',
      body: { value, revisions, attempt },
    }),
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

let modelEdits: Promise<unknown> = Promise.resolve()

export function editModelSettings(id: ProviderId, plan: (snapshot: SettingsSnapshot | null) => ModelEdit | null) {
  const run = modelEdits.then(async () => {
    const edit = plan(state.snapshot)
    if (!edit) return
    const sentAt = eventSeq
    try {
      const response = await api<ModelEditResponse>(`/api/providers/${id}/models`, { method: 'POST', body: edit })
      if (!response.ok) throw new ApiError(400, response.error)
      for (const setting of response.settings) acceptSetting(setting, sentAt)
    } catch (error) {
      reloadSettings()
      throw error
    }
  })
  modelEdits = run.catch(() => {})
  return run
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
