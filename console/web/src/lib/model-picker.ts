import { copyOf } from '@dfs/contracts'
import {
  AGY_DEFAULT_MODEL,
  canSendToProvider,
  type ModelTraits,
  type PermissionMode,
  type ProviderId,
  type ProviderStatus,
  type ProvidersResponse,
} from '../../../shared/api'
import { fitTraits, initialEffort, type ModelCapabilities } from '../../../shared/model-traits'
import { type DisplayModel, filterModels, type ModelPreferences, pickerModels } from '../../../shared/provider-models'
import { providerModelPickerCopy } from '../copy/components/chat/provider-model-picker'

export const PICKER_PROVIDERS: readonly ProviderId[] = ['codex', 'claude', 'antigravity', 'pi']

export const PICKER_PANEL_PADDING = 8
export const PICKER_FULL_WIDTH_PX = 552
export const PICKER_SIDE_BY_SIDE_MIN_PX = 440
export const PICKER_SIDEBAR_PX = 44
export const MODEL_COLUMN_MIN_PX = 276
export const EFFORT_COLUMN_FULL_PX = 192
export const EFFORT_COLUMN_MAX_PX = 160
export const EFFORT_COLUMN_MIN_PX = 128

export function pickerLayout(panelWidth: number | null) {
  const available = panelWidth === null ? PICKER_FULL_WIDTH_PX : panelWidth - 2 * PICKER_PANEL_PADDING
  const width = Math.min(PICKER_FULL_WIDTH_PX, available)
  const roomForEffort = width - PICKER_SIDEBAR_PX - MODEL_COLUMN_MIN_PX
  return {
    stacked: available < PICKER_SIDE_BY_SIDE_MIN_PX,
    width,
    effortWidth:
      width >= PICKER_FULL_WIDTH_PX
        ? EFFORT_COLUMN_FULL_PX
        : Math.min(EFFORT_COLUMN_MAX_PX, Math.max(EFFORT_COLUMN_MIN_PX, roomForEffort)),
  }
}

export type PickerTab = 'favorites' | ProviderId

export interface PickerChoice extends ModelTraits {
  provider: ProviderId
  model: string
  permissionMode: PermissionMode
}

export interface PickerModel extends DisplayModel {
  provider: ProviderId
  key: string
  capabilities: ModelCapabilities | undefined
}

export interface PickerProvider {
  enabled: boolean
  preferences: ModelPreferences
}

const KEY_SEPARATOR = '\u0000'

export function pickerKey(provider: ProviderId, model: string) {
  return `${provider}${KEY_SEPARATOR}${model}`
}

export function parsePickerKey(key: string): { provider: ProviderId; model: string } | null {
  const index = key.indexOf(KEY_SEPARATOR)
  if (index < 0) return null
  const provider = key.slice(0, index)
  if (!(PICKER_PROVIDERS as readonly string[]).includes(provider)) return null
  return { provider: provider as ProviderId, model: key.slice(index + 1) }
}

export function modelCapabilities(
  providers: readonly ProviderStatus[] | null,
  provider: ProviderId,
  model: string,
): ModelCapabilities | undefined {
  return providers?.find((status) => status.id === provider)?.models.find((option) => option.id === model)
}

export function providerUsable(status: ProviderStatus | undefined, settings: PickerProvider) {
  return settings.enabled && status?.enabled !== false
}

export function pickerEntries(
  providers: readonly ProviderStatus[] | null,
  settings: Record<ProviderId, PickerProvider>,
  current: { provider: ProviderId; model: string },
  newThread = true,
): Record<ProviderId, PickerModel[]> {
  const entries = {} as Record<ProviderId, PickerModel[]>
  for (const provider of PICKER_PROVIDERS) {
    const status = providers?.find((candidate) => candidate.id === provider)
    if (!providerUsable(status, settings[provider])) {
      entries[provider] = []
      continue
    }
    const selected =
      provider === current.provider &&
      (!status?.codexLocal || status.models.some((option) => option.id === current.model))
        ? current.model || null
        : null
    entries[provider] = pickerModels(status?.models ?? [], settings[provider].preferences, selected).map((model) => ({
      ...model,
      provider,
      key: pickerKey(provider, model.id),
      capabilities: status?.models.find((option) => option.id === model.id),
    }))
    if (
      provider === 'antigravity' &&
      canSendToProvider(status) &&
      ((newThread && !status?.defaultModel) || selected === AGY_DEFAULT_MODEL)
    ) {
      entries[provider].unshift({
        provider,
        key: pickerKey(provider, AGY_DEFAULT_MODEL),
        id: AGY_DEFAULT_MODEL,
        name: copyOf(providerModelPickerCopy).agyDefault,
        description: null,
        custom: false,
        favorite: false,
        hidden: false,
        reported: false,
        capabilities: undefined,
      })
    }
  }
  return entries
}

function allowedProviders(locked: ProviderId | null) {
  return PICKER_PROVIDERS.filter((provider) => locked === null || provider === locked)
}

export function tabModels(
  entries: Record<ProviderId, PickerModel[]>,
  tab: PickerTab,
  locked: ProviderId | null,
): PickerModel[] {
  if (tab !== 'favorites') return locked !== null && tab !== locked ? [] : entries[tab]
  return allowedProviders(locked).flatMap((provider) => entries[provider].filter((model) => model.favorite))
}

export function searchModels(
  entries: Record<ProviderId, PickerModel[]>,
  query: string,
  locked: ProviderId | null,
): PickerModel[] {
  return filterModels(
    allowedProviders(locked).flatMap((provider) => entries[provider]),
    query,
  )
}

export function initialTab(
  entries: Record<ProviderId, PickerModel[]>,
  current: ProviderId,
  locked: ProviderId | null,
): PickerTab {
  if (locked !== null) return locked
  return tabModels(entries, 'favorites', null).length ? 'favorites' : current
}

export function pickerTabs(locked: ProviderId | null, usable: (provider: ProviderId) => boolean): PickerTab[] {
  return [
    'favorites',
    ...PICKER_PROVIDERS.filter((provider) => (locked === null || provider === locked) && usable(provider)),
  ]
}

export function adjacentTab(tabs: readonly PickerTab[], current: PickerTab, direction: 1 | -1): PickerTab {
  const index = tabs.indexOf(current)
  if (index < 0) return tabs[direction === 1 ? 0 : tabs.length - 1] ?? current
  return tabs[(index + direction + tabs.length) % tabs.length] ?? current
}

export function enterTarget(highlighted: string | null, query: string, visibleKeys: readonly string[]) {
  if (highlighted) return highlighted
  return query.trim() ? (visibleKeys[0] ?? null) : null
}

export const JUMP_LIMIT = 9

export function isMacPlatform(platform: string) {
  return /mac|iphone|ipad|ipod/i.test(platform)
}

export function jumpLabel(index: number, mac: boolean) {
  return mac ? `⌘${index + 1}` : `Ctrl+${index + 1}`
}

export function jumpIndex(
  event: { key: string; code?: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean },
  mac: boolean,
): number | null {
  const modifier = mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey
  if (!modifier || event.altKey || event.shiftKey) return null
  const digit = /^Digit([1-9])$/.exec(event.code ?? '')?.[1] ?? (/^[1-9]$/.test(event.key) ? event.key : null)
  return digit ? Number(digit) - 1 : null
}

export function tabSwitch(
  event: { key: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean },
  mac: boolean,
): 1 | -1 | null {
  const modifier = mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey
  if (!modifier || !event.shiftKey || event.altKey) return null
  return event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : null
}

export function traitsForNewChoice(
  capabilities: ModelCapabilities | undefined,
  remembered: string | null | undefined,
): ModelTraits {
  return fitTraits(capabilities, { effort: initialEffort(remembered, null), fast: false, ultracode: false })
}

export function traitsOf(choice: PickerChoice): ModelTraits {
  return { effort: choice.effort, fast: choice.fast, ultracode: choice.ultracode }
}

export function nextChoice(
  base: PickerChoice,
  partial: Partial<PickerChoice>,
  providers: ProvidersResponse | null,
): PickerChoice {
  const next = { ...base, ...partial }
  if (partial.provider && partial.provider !== base.provider && partial.model === undefined) {
    const status = providers?.providers.find((provider) => provider.id === partial.provider)
    next.model =
      providers?.defaults.models[partial.provider] ??
      status?.defaultModel ??
      (partial.provider === 'antigravity' ? AGY_DEFAULT_MODEL : '')
  }
  if (next.provider === 'antigravity' && (next.provider !== base.provider || next.model !== base.model)) {
    const remembered = next.provider === base.provider ? base.effort : providers?.defaults.efforts?.antigravity
    const effort = next.model === AGY_DEFAULT_MODEL ? null : initialEffort(remembered, null)
    return { ...next, effort: partial.effort === undefined ? effort : partial.effort, fast: false, ultracode: false }
  }
  const capabilities = modelCapabilities(providers?.providers ?? null, next.provider, next.model)
  if (next.provider !== base.provider) {
    return { ...next, ...traitsForNewChoice(capabilities, providers?.defaults.efforts?.[next.provider]) }
  }
  if (next.model !== base.model) return { ...next, ...fitTraits(capabilities, traitsOf(next)) }
  return next
}
