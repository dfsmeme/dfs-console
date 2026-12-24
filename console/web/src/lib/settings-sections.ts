import { copyOf, errorParts, localized } from '@dfs/contracts'
import {
  PROVIDER_IDS,
  PROVIDERS_SECTION,
  type ProviderId,
  type ProviderStatus,
  type SettingInfo,
  type SettingsSnapshot,
  UPDATES_SECTION,
} from '../../../shared/api'
import { RELEASE_BUILD } from '../../../shared/edition'
import { agentState } from '../components/settings/provider-status'
import { settingsSectionsCopy } from '../copy/lib/settings-sections'
import { codexPluginBridge } from './codex-plugin'
import { PROVIDER_NAMES, providerForSession, providerPreferences } from './providers'

export const DEFAULT_SECTION = 'general'

export function providerSectionId(provider: ProviderId) {
  return `${PROVIDERS_SECTION}/${provider}`
}

const SECTION_LABELS = {
  onboarding: 'onboarding',
  general: 'general',
  storage: 'storage',
  devices: 'devices',
  remote: 'remote',
  'codex-plugin': 'codexPlugin',
  [PROVIDERS_SECTION]: 'manageAgents',
  'agent-instructions': 'agentInstructions',
  [UPDATES_SECTION]: 'updates',
  'local-service': 'localService',
  about: 'about',
} as const

type BuiltInSection = keyof typeof SECTION_LABELS

export type SettingsSectionEntry = {
  id: string
  title: string
  problem: string | null
  icon?: string | null
} & ({ panel: 'provider'; provider: ProviderId } | { panel: BuiltInSection | 'declared'; provider?: never })

export interface SettingsGroupEntry {
  id: 'console' | 'connections' | 'providers' | 'plugins' | 'maintenance'
  heading: string
  sections: SettingsSectionEntry[]
  pending?: { error: string | null }
}

function providerPage(provider: ProviderId): SettingsSectionEntry {
  return {
    id: providerSectionId(provider),
    panel: 'provider',
    title: PROVIDER_NAMES[provider],
    provider,
    problem: null,
  }
}

export function settingsGroups(snapshot: SettingsSnapshot | null, error: string | null = null): SettingsGroupEntry[] {
  const copy = copyOf(settingsSectionsCopy)
  const page = (id: BuiltInSection): SettingsSectionEntry => ({
    id,
    panel: id,
    title: copy[SECTION_LABELS[id]],
    problem: null,
  })
  const providers = PROVIDER_IDS.filter((id) => providerPreferences(snapshot, id).added).map(providerPage)
  const plugins = (snapshot?.sections ?? [])
    .filter(({ id }) => id !== PROVIDERS_SECTION && !Object.hasOwn(SECTION_LABELS, id))
    .map(
      (section): SettingsSectionEntry => ({
        id: section.id,
        panel: 'declared',
        title: localized(section.title),
        problem: section.problem,
        icon: section.icon,
      }),
    )
  const maintenance: SettingsSectionEntry[] = [page('onboarding')]
  if (RELEASE_BUILD || snapshot?.sections.some(({ id }) => id === UPDATES_SECTION))
    maintenance.push(page(UPDATES_SECTION))
  if (snapshot?.canManageLocalService === true) maintenance.push(page('local-service'))
  maintenance.push(page('about'))

  const groups: SettingsGroupEntry[] = [
    { id: 'console', heading: copy.console, sections: [page(DEFAULT_SECTION), page('storage')] },
    {
      id: 'providers',
      heading: copy.agents,
      sections: [page(PROVIDERS_SECTION), ...providers, page('agent-instructions')],
    },
    {
      id: 'connections',
      heading: copy.connections,
      sections: [page('devices'), page('remote'), ...(codexPluginBridge() ? [page('codex-plugin')] : [])],
    },
  ]
  if (!snapshot || plugins.length) {
    groups.push({ id: 'plugins', heading: copy.plugins, sections: plugins, pending: snapshot ? undefined : { error } })
  }
  groups.push({ id: 'maintenance', heading: copy.maintenance, sections: maintenance })
  return groups
}

export type SettingsSectionState =
  | { kind: 'missing' }
  | { kind: 'loading'; section: SettingsSectionEntry | null }
  | { kind: 'failed'; section: SettingsSectionEntry | null; source: 'settings' | 'storage'; error: string }
  | { kind: 'ready'; section: SettingsSectionEntry }

export function settingsSectionState({
  section,
  sections,
  snapshot,
  settingsError,
  storageReady,
  storageError,
}: {
  section: string | null | undefined
  sections: SettingsSectionEntry[]
  snapshot: SettingsSnapshot | null
  settingsError: string | null
  storageReady: boolean
  storageError: string | null
}): SettingsSectionState {
  if (section === undefined) return { kind: 'missing' }
  if (section === null) return { kind: 'loading', section: null }
  const provider = PROVIDER_IDS.find((id) => providerSectionId(id) === section)
  const entry = sections.find((candidate) => candidate.id === section) ?? (provider ? providerPage(provider) : null)
  if (!entry && snapshot) return { kind: 'missing' }
  if (entry?.panel === 'storage') {
    if (storageReady) return { kind: 'ready', section: entry }
    return storageError
      ? { kind: 'failed', section: entry, source: 'storage', error: storageError }
      : { kind: 'loading', section: entry }
  }
  if (
    entry &&
    (entry.panel === 'devices' ||
      entry.panel === 'agent-instructions' ||
      entry.panel === 'updates' ||
      entry.panel === 'local-service' ||
      entry.panel === 'codex-plugin' ||
      entry.panel === 'about' ||
      snapshot)
  )
    return { kind: 'ready', section: entry }
  return settingsError
    ? { kind: 'failed', section: entry, source: 'settings', error: settingsError }
    : { kind: 'loading', section: entry }
}

const SETTINGS_PATH = /^\/settings(?:\/([^/]+)(?:\/([^/]+))?)?\/?$/

function decode(segment: string) {
  try {
    return decodeURIComponent(segment)
  } catch {
    return undefined
  }
}

export function parseSettingsPath(pathname: string): { section: string | null } | undefined {
  const match = SETTINGS_PATH.exec(pathname)
  if (!match) return undefined
  if (!match[1]) return { section: null }
  const first = decode(match[1])
  if (first === undefined) return undefined
  if (!match[2]) return { section: first }
  if (first !== PROVIDERS_SECTION) return undefined
  const second = decode(match[2])
  return second === undefined ? undefined : { section: `${PROVIDERS_SECTION}/${second}` }
}

export function settingsPath(section: string) {
  if (section.startsWith(`${PROVIDERS_SECTION}/`)) {
    return `/settings/${PROVIDERS_SECTION}/${encodeURIComponent(section.slice(PROVIDERS_SECTION.length + 1))}`
  }
  return `/settings/${encodeURIComponent(section)}`
}

export interface SettingsPanelGroup {
  title: string
  settings: SettingInfo[]
}

export function settingPanels(settings: SettingInfo[], fallbackTitle: string): SettingsPanelGroup[] {
  const panels: SettingsPanelGroup[] = []
  for (const setting of settings) {
    const title = localized(setting.group) ?? fallbackTitle
    const panel = panels.find((candidate) => candidate.title === title)
    if (panel) panel.settings.push(setting)
    else panels.push({ title, settings: [setting] })
  }
  return panels
}

export interface SectionBadge {
  label: string
  tip: string
  tone: 'warning' | 'primary'
  dot?: boolean
}

function versionLabel(version: string | null) {
  if (!version) return ''
  return /^\d/.test(version) ? ` v${version}` : ` ${version}`
}

export function sectionBadge(problem: string | null, status: ProviderStatus | null | undefined): SectionBadge | null {
  if (problem) return { label: copyOf(settingsSectionsCopy).needsAction, tip: problem, tone: 'warning' }
  if (!status?.enabled) return null
  if (status.update?.status === 'running')
    return {
      label: copyOf(settingsSectionsCopy).updating,
      tip: copyOf(settingsSectionsCopy).updatingName(status.name),
      tone: 'primary',
    }
  const { key, headline, detail } = agentState(providerForSession(status), true)
  if (key === 'warning' || key === 'error')
    return { label: headline, tip: errorParts(detail ?? headline).message, tone: 'warning', dot: true }
  if (status.advisory?.status !== 'behind') return null
  const latest = versionLabel(status.advisory.latestVersion)
  return {
    label: copyOf(settingsSectionsCopy).hasUpdate,
    tip: copyOf(settingsSectionsCopy).updateTip(status.name, latest),
    tone: 'primary',
  }
}
