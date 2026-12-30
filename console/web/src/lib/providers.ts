import { copyOf } from '@dfs/contracts'
import { useSyncExternalStore } from 'react'
import {
  type ComposerDefaults,
  type CreateThreadBody,
  type CustomModel,
  PROVIDER_IDS,
  type ProviderId,
  type ProviderStatus,
  type ProvidersResponse,
  providerSettingKey,
  type SettingsSnapshot,
  type ThreadSummary,
  type UpdateProviderResponse,
} from '../../../shared/api'
import { EMPTY_MODEL_PREFERENCES, type ModelPreferences } from '../../../shared/provider-models'
import { codexAccountCopy } from '../copy/components/settings/codex-account'
import { api } from './api'
import { subscribeConsoleEvents } from './events'
import { useSettings } from './settings'

export const PROVIDER_NAMES: Record<ProviderId, string> = {
  claude: 'Claude',
  codex: 'Codex',
  antigravity: 'Antigravity',
  pi: 'Pi',
}

export interface ProvidersState {
  response: ProvidersResponse | null
  error: string | null
  refreshing: boolean
}

let state: ProvidersState = { response: null, error: null, refreshing: false }
let stopEvents: (() => void) | null = null
let loading: Promise<void> | null = null
let pushed: ProviderStatus[] | null = null
let savedDefaults: ComposerDefaults | null = null
let saves = 0
let lastSaved = 0
const listeners = new Set<() => void>()

function setState(next: ProvidersState) {
  state = next
  for (const listener of listeners) listener()
}

function load(refresh: boolean) {
  if (loading && !refresh) return loading
  pushed = null
  savedDefaults = null
  setState({ ...state, refreshing: true })
  const request = api<ProvidersResponse>(`/api/providers${refresh ? '?refresh=1' : ''}`)
    .then((response) => {
      if (loading === request)
        setState({
          response: {
            ...response,
            ...(pushed ? { providers: pushed } : {}),
            ...(savedDefaults ? { defaults: savedDefaults } : {}),
          },
          error: null,
          refreshing: false,
        })
    })
    .catch((error: Error) => {
      if (loading === request)
        setState({ ...state, error: pushed && state.response ? null : error.message, refreshing: false })
    })
    .finally(() => {
      if (loading === request) loading = null
    })
  loading = request
  return request
}

function merge(providers: ProviderStatus[]) {
  pushed = providers
  if (!state.response) return
  setState({ ...state, error: null, response: { ...state.response, providers } })
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  if (!stopEvents) {
    stopEvents = subscribeConsoleEvents({
      onEvent: (event) => {
        if (event.type === 'providers') merge(event.providers)
      },
      onReconnect: () => void load(false),
    })
    void load(false)
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size || !stopEvents) return
    stopEvents()
    stopEvents = null
  }
}

export function useProviders() {
  return useSyncExternalStore(subscribe, () => state)
}

export function codexSignInLabel(provider?: ProviderStatus) {
  if (provider?.id !== 'codex' || provider.codexTestLogin) return null
  const copy = copyOf(codexAccountCopy)
  if (provider.codexLocal?.selected) return copy.localSignIn
  if (!provider.codexAuth) return null
  const method = provider.codexAuth.method
  return method ? `${copy.consoleSignIn} · ${method === 'apiKey' ? 'API key' : 'ChatGPT'}` : copy.consoleSignIn
}

export function providerForSession(
  provider: ProviderStatus,
  localProject = true,
  thread?: Pick<ThreadSummary, 'state' | 'codexLocal'> | null,
): ProviderStatus {
  const local = provider.codexLocal
  if (provider.id !== 'codex' || !local) return provider
  const selected = localProject && (thread && thread.state !== 'idle' ? !!thread.codexLocal : local.selected)
  if (!selected) return local.selected ? { ...provider, codexLocal: { ...local, selected } } : provider
  const status = local.status
  return {
    ...provider,
    codexLocal: { ...local, selected },
    installed: status?.installed ?? provider.installed,
    loggedIn: status?.loggedIn ?? null,
    account: status?.account ?? null,
    models: status?.models ?? [],
    defaultModel: status?.defaultModel ?? null,
    problem: status ? status.problem : copyOf(codexAccountCopy).checkLocal,
    problemAction: status?.problemAction,
    preparing: status?.preparing,
  }
}

export function refreshProviders() {
  return load(true)
}

export function reloadProviders() {
  return load(false)
}

export async function saveDefaults(body: Pick<CreateThreadBody, 'provider' | 'model' | 'permissionMode' | 'effort'>) {
  const save = ++saves
  const defaults = await api<ComposerDefaults>('/api/providers/defaults', { method: 'POST', body })
  if (save < lastSaved) return
  lastSaved = save
  savedDefaults = defaults
  if (state.response) setState({ ...state, response: { ...state.response, defaults } })
}

export function updateProvider(provider: ProviderId) {
  return api<UpdateProviderResponse>(`/api/providers/${provider}/update`, { method: 'POST' })
}

export interface ProviderPreferences extends ModelPreferences {
  added: boolean
  removed: boolean
  enabled: boolean
  accentColor: string | null
}

const DEFAULT_PREFERENCES: ProviderPreferences = {
  ...EMPTY_MODEL_PREFERENCES,
  added: false,
  removed: false,
  enabled: false,
  accentColor: null,
}

function list(value: unknown) {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : []
}

export function providerPreferences(snapshot: SettingsSnapshot | null, provider: ProviderId): ProviderPreferences {
  if (!snapshot) return DEFAULT_PREFERENCES
  const value = (name: Parameters<typeof providerSettingKey>[1]) =>
    snapshot.settings.find((setting) => setting.key === providerSettingKey(provider, name))?.value
  const access = snapshot.settings.find((setting) => setting.key === providerSettingKey(provider, 'enabled'))
  const custom = value('customModels')
  const accent = value('accentColor')
  return {
    added: typeof access?.value === 'boolean',
    removed: access?.value === null && access.source === 'stored',
    enabled: access?.value === true,
    accentColor: typeof accent === 'string' && accent ? accent : null,
    hidden: list(value('hiddenModels')),
    order: list(value('modelOrder')),
    favorites: list(value('favoriteModels')),
    custom: Array.isArray(custom) ? (custom as unknown as CustomModel[]) : [],
  }
}

export function useProviderPreferences(): Record<ProviderId, ProviderPreferences> {
  const { snapshot } = useSettings()
  return Object.fromEntries(PROVIDER_IDS.map((id) => [id, providerPreferences(snapshot, id)])) as Record<
    ProviderId,
    ProviderPreferences
  >
}
