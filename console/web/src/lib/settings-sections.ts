import { copyOf, localized } from '@dfs/contracts'
import {
  PROVIDER_IDS,
  type ProviderId,
  type ProviderStatus,
  type SettingInfo,
  type SettingsSnapshot,
  UPDATES_SECTION,
} from '../../../shared/api'
import { RELEASE_BUILD } from '../../../shared/edition'

export { UPDATES_SECTION }

import { settingsSectionsCopy } from '../copy/lib/settings-sections'

export type SettingsPanelKind =
  | 'general'
  | 'onboarding'
  | 'storage'
  | 'provider'
  | 'devices'
  | 'agent-instructions'
  | 'updates'
  | 'local-service'
  | 'remote'
  | 'declared'
  | 'about'

export interface SettingsSectionEntry {
  id: string
  title: string
  group: string
  panel: SettingsPanelKind
  problem: string | null
  provider?: ProviderId
  icon?: string | null
}

export interface SettingsGroupEntry {
  id: string
  heading: string
  sections: SettingsSectionEntry[]
}

const CONSOLE_GROUP = () => copyOf(settingsSectionsCopy).console
const PROVIDER_GROUP = () => copyOf(settingsSectionsCopy).agents
const PLUGIN_GROUP = () => copyOf(settingsSectionsCopy).plugins

function groupId(heading: string) {
  if (heading === CONSOLE_GROUP()) return 'console'
  if (heading === PROVIDER_GROUP()) return 'providers'
  if (heading === PLUGIN_GROUP()) return 'plugins'
  return heading
}

export const PROVIDERS_SECTION = 'providers'
export const LOCAL_SERVICE_SECTION = 'local-service'
export const AGENT_INSTRUCTIONS_SECTION = 'agent-instructions'

const PROVIDER_TITLES: Record<ProviderId, string> = {
  claude: 'Claude',
  codex: 'Codex',
  antigravity: 'Antigravity',
  pi: 'Pi',
}

export function providerSectionId(provider: ProviderId) {
  return `${PROVIDERS_SECTION}/${provider}`
}

const builtIn = (updates: boolean, localService: boolean): SettingsSectionEntry[] => [
  {
    id: 'general',
    title: copyOf(settingsSectionsCopy).general,
    group: CONSOLE_GROUP(),
    panel: 'general',
    problem: null,
  },
  {
    id: 'onboarding',
    title: copyOf(settingsSectionsCopy).onboarding,
    group: CONSOLE_GROUP(),
    panel: 'onboarding',
    problem: null,
  },
  ...(updates
    ? [
        {
          id: UPDATES_SECTION,
          title: copyOf(settingsSectionsCopy).updates,
          group: CONSOLE_GROUP(),
          panel: 'updates' as const,
          problem: null,
        },
      ]
    : []),
  ...(localService
    ? [
        {
          id: LOCAL_SERVICE_SECTION,
          title: copyOf(settingsSectionsCopy).localService,
          group: CONSOLE_GROUP(),
          panel: 'local-service' as const,
          problem: null,
        },
      ]
    : []),
  {
    id: 'storage',
    title: copyOf(settingsSectionsCopy).storage,
    group: CONSOLE_GROUP(),
    panel: 'storage',
    problem: null,
  },
  {
    id: 'devices',
    title: copyOf(settingsSectionsCopy).devices,
    group: CONSOLE_GROUP(),
    panel: 'devices',
    problem: null,
  },
  { id: 'remote', title: copyOf(settingsSectionsCopy).remote, group: CONSOLE_GROUP(), panel: 'remote', problem: null },
  { id: 'about', title: copyOf(settingsSectionsCopy).about, group: CONSOLE_GROUP(), panel: 'about', problem: null },
  ...PROVIDER_IDS.map(
    (provider): SettingsSectionEntry => ({
      id: providerSectionId(provider),
      title: PROVIDER_TITLES[provider],
      group: PROVIDER_GROUP(),
      panel: 'provider',
      problem: null,
      provider,
    }),
  ),
  {
    id: AGENT_INSTRUCTIONS_SECTION,
    title: copyOf(settingsSectionsCopy).agentInstructions,
    group: PROVIDER_GROUP(),
    panel: 'agent-instructions',
    problem: null,
  },
]

const SERVER_BUILT_IN = new Set([
  'general',
  'onboarding',
  'storage',
  'devices',
  'about',
  UPDATES_SECTION,
  PROVIDERS_SECTION,
  AGENT_INSTRUCTIONS_SECTION,
  LOCAL_SERVICE_SECTION,
])

export function settingsSections(snapshot: SettingsSnapshot | null): SettingsSectionEntry[] {
  const declared = (snapshot?.sections ?? [])
    .filter((section) => !SERVER_BUILT_IN.has(section.id))
    .map(
      (section): SettingsSectionEntry => ({
        id: section.id,
        title: localized(section.title),
        group: PLUGIN_GROUP(),
        panel: 'declared',
        problem: section.problem,
        icon: section.icon ?? null,
      }),
    )
  const updates = RELEASE_BUILD || Boolean(snapshot?.sections.some((section) => section.id === UPDATES_SECTION))
  return [...builtIn(updates, snapshot?.canManageLocalService === true), ...declared]
}

export interface PendingSettingsGroup {
  id: string
  heading: string
  error: string | null
}

export function pendingSettingsGroup(
  snapshot: SettingsSnapshot | null,
  error: string | null,
): PendingSettingsGroup | null {
  if (snapshot) return null
  return { id: groupId(PLUGIN_GROUP()), heading: PLUGIN_GROUP(), error }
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
  if (section === null || section === PROVIDERS_SECTION) return { kind: 'loading', section: null }
  const entry = sections.find((candidate) => candidate.id === section) ?? null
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
      entry.panel === 'about' ||
      snapshot)
  )
    return { kind: 'ready', section: entry }
  return settingsError
    ? { kind: 'failed', section: entry, source: 'settings', error: settingsError }
    : { kind: 'loading', section: entry }
}

export function groupSettingsSections(sections: SettingsSectionEntry[]): SettingsGroupEntry[] {
  const groups: SettingsGroupEntry[] = []
  for (const section of sections) {
    const group = groups.find((candidate) => candidate.heading === section.group)
    if (group) group.sections.push(section)
    else groups.push({ id: groupId(section.group), heading: section.group, sections: [section] })
  }
  return groups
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
  if (status.advisory?.status !== 'behind') return null
  const latest = versionLabel(status.advisory.latestVersion)
  return {
    label: copyOf(settingsSectionsCopy).hasUpdate,
    tip: copyOf(settingsSectionsCopy).updateTip(status.name, latest),
    tone: 'primary',
  }
}
