import { copyOf } from '@dfs/contracts'
import { ErrorText } from '@dfs/ui/components/error-text'
import { Badge } from '@dfs/ui/components/ui/badge'
import { Button } from '@dfs/ui/components/ui/button'
import { Card } from '@dfs/ui/components/ui/card'
import { ScrollArea } from '@dfs/ui/components/ui/scroll-area'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { Tooltip, TooltipPopup, TooltipTrigger } from '@dfs/ui/components/ui/tooltip'
import { useRevealed } from '@dfs/ui/lib/loading-delay'
import { cn } from '@dfs/ui/lib/utils'
import {
  ChevronLeft,
  ChevronRight,
  HardDrive,
  Info,
  ListChecks,
  MonitorSmartphone,
  RotateCw,
  ScrollText,
  Settings2,
  Smartphone,
  Sparkles,
} from 'lucide-react'
import { type ReactNode, useLayoutEffect } from 'react'
import { FailureArea, LoadingArea } from '@/components/empty-area'
import { pluginIcon } from '@/components/plugin-icon'
import { AboutSettingsPanel } from '@/components/settings/about-settings'
import { AgentInstructionsPanel } from '@/components/settings/agent-instructions-settings'
import { DeclaredSettingsPanel } from '@/components/settings/declared-settings'
import { DevicesSettingsPanel } from '@/components/settings/devices-settings'
import { GeneralSettingsPanel } from '@/components/settings/general-settings'
import { LocalServiceSettingsPanel, LocalServiceStoppedScreen } from '@/components/settings/local-service-settings'
import { OnboardingSettingsPanel } from '@/components/settings/onboarding-settings'
import { ProviderNavLeading, ProviderSettingsPanel } from '@/components/settings/provider-settings'
import { RemoteSettingsPanel } from '@/components/settings/remote-settings'
import { SettingsPageContainer } from '@/components/settings/settings-layout'
import { StorageSettingsPanel } from '@/components/settings/storage-settings'
import { UpdateSettingsPanel } from '@/components/settings/update-settings'
import { ContentFrame } from '@/components/shell/app-shell'
import { ContentPage, type Crumb } from '@/components/shell/content-header'
import { type DeviceList, useDevices } from '@/lib/devices'
import { ICON_SM_GHOST_AT_START } from '@/lib/ghost-edge'
import { WIDE_QUERY } from '@/lib/layout'
import { type LocalServiceState, useLocalService } from '@/lib/local-service'
import { providerPreferences, useProviders } from '@/lib/providers'
import { Link, navigate, useMediaQuery, usePathname } from '@/lib/router'
import { reloadSettings, useSettings } from '@/lib/settings'
import {
  groupSettingsSections,
  type PendingSettingsGroup,
  PROVIDERS_SECTION,
  parseSettingsPath,
  pendingSettingsGroup,
  providerSectionId,
  type SettingsSectionEntry,
  sectionBadge,
  settingsPath,
  settingsSectionState,
  settingsSections,
} from '@/lib/settings-sections'
import { reloadStorage, useStorage } from '@/lib/storage'
import { PROVIDER_IDS, type SettingsSnapshot } from '../../../shared/api'
import { settingsPageCopy } from '../copy/pages/settings-page'
import { useCopy } from '../lib/language'

const FROM_SETTINGS_LIST = { fromSettingsList: true }

const SECTION_ICONS = {
  general: Settings2,
  onboarding: ListChecks,
  storage: HardDrive,
  devices: Smartphone,
  remote: MonitorSmartphone,
  about: Info,
  'agent-instructions': ScrollText,
  updates: Sparkles,
}

function SectionLeading({ section, snapshot }: { section: SettingsSectionEntry; snapshot: SettingsSnapshot | null }) {
  if (section.provider) {
    const preferences = providerPreferences(snapshot, section.provider)
    return (
      <ProviderNavLeading id={section.provider} enabled={preferences.enabled} accentColor={preferences.accentColor} />
    )
  }
  const Icon = SECTION_ICONS[section.id as keyof typeof SECTION_ICONS] ?? pluginIcon(section.icon)
  return <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
}

function SectionDot({ section }: { section: SettingsSectionEntry }) {
  const { response } = useProviders()
  const status = section.provider ? response?.providers.find((candidate) => candidate.id === section.provider) : null
  const badge = sectionBadge(section.problem, status)
  if (!badge) return null
  return (
    <Tooltip>
      <TooltipTrigger
        render={<Badge data-section-dot variant={badge.tone === 'warning' ? 'warning' : 'info'} className="shrink-0" />}
      >
        {badge.label}
      </TooltipTrigger>
      <TooltipPopup side="right">{badge.tip}</TooltipPopup>
    </Tooltip>
  )
}

const SECTION_ITEM_CLASS =
  'flex w-full min-w-0 items-center gap-2 text-left text-foreground outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring'

const COLUMN_ITEM_CLASS = 'h-8 rounded-lg px-2 text-sm aria-[current=page]:bg-accent aria-[current=page]:font-medium'

const LIST_ITEM_CLASS = 'h-12 px-3 text-base sm:text-sm'

const PLUGIN_SECTIONS_FAILED = (): string => copyOf(settingsPageCopy).pluginSectionsFailed

function NavGroup({ heading, list, children }: { heading: string; list?: boolean; children: ReactNode }) {
  return (
    <section aria-label={heading} className={list ? 'pt-5 first:pt-1' : 'pt-4 first:pt-0'}>
      <h2 className={cn('flex h-8 items-center font-medium text-muted-foreground text-xs', !list && 'px-2')}>
        {heading}
      </h2>
      {children}
    </section>
  )
}

function PendingGroup({
  group,
  list,
  failedAside,
}: {
  group: PendingSettingsGroup
  list?: boolean
  failedAside?: boolean
}) {
  const copy = useCopy(settingsPageCopy)

  const revealed = useRevealed()
  if (!group.error && !revealed) return null
  const body =
    group.error && failedAside ? (
      <p className="flex h-8 items-center px-2 text-muted-foreground text-xs" data-settings-group-failed={group.id}>
        {copy.loadFailed}
      </p>
    ) : group.error ? (
      <div
        className={cn('flex flex-col items-start gap-2 text-muted-foreground text-xs', list ? 'p-3' : 'px-2 py-1.5')}
        data-settings-group-failed={group.id}
      >
        <p className="break-keep wrap-break-word">
          {PLUGIN_SECTIONS_FAILED()}
          <ErrorText text={group.error} />
        </p>
        <Button variant="outline" size={list ? 'default' : 'xs'} onClick={reloadSettings}>
          <RotateCw aria-hidden="true" />
          {copy.retry}
        </Button>
      </div>
    ) : (
      <div
        role="status"
        className={cn('flex items-center gap-2 text-muted-foreground text-xs', list ? 'h-12 px-3' : 'h-8 px-2')}
        data-settings-group-loading={group.id}
      >
        <Spinner aria-hidden="true" className="size-3.5" />
        {copy.loading}
      </div>
    )
  return (
    <NavGroup heading={group.heading} list={list}>
      {list ? <Card className="m-0 overflow-hidden p-0">{body}</Card> : body}
    </NavGroup>
  )
}

function SectionNav({
  sections,
  active,
  snapshot,
  deviceCount,
  pending,
  pendingFailedAside,
  list,
}: {
  sections: SettingsSectionEntry[]
  active: string | null
  snapshot: SettingsSnapshot | null
  deviceCount: number | null
  pending: PendingSettingsGroup | null
  pendingFailedAside?: boolean
  list?: boolean
}) {
  const copy = useCopy(settingsPageCopy)

  return (
    <nav aria-label={copy.sections} data-settings-nav={list ? 'list' : 'column'}>
      {groupSettingsSections(sections).map((group) => {
        const items = group.sections.map((section) => {
          const current = section.id === active
          const dimmed = section.provider ? !providerPreferences(snapshot, section.provider).enabled : false
          return (
            <li key={section.id}>
              <Link
                to={settingsPath(section.id)}
                replace={!list}
                state={list ? FROM_SETTINGS_LIST : undefined}
                aria-current={current ? 'page' : undefined}
                data-settings-section={section.id}
                className={cn(SECTION_ITEM_CLASS, list ? LIST_ITEM_CLASS : COLUMN_ITEM_CLASS)}
              >
                <SectionLeading section={section} snapshot={snapshot} />
                <span className={cn('min-w-0 flex-1 truncate', dimmed && 'opacity-60')}>{section.title}</span>
                {section.panel === 'devices' && deviceCount !== null ? (
                  <span className="shrink-0 text-muted-foreground text-xs tabular-nums" data-section-count>
                    {deviceCount}
                  </span>
                ) : null}
                <SectionDot section={section} />
                {list ? <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" /> : null}
              </Link>
            </li>
          )
        })
        return (
          <NavGroup key={group.id} heading={group.heading} list={list}>
            {list ? (
              <Card render={<ul />} className="m-0 list-none divide-y overflow-hidden p-0">
                {items}
              </Card>
            ) : (
              <ul className="m-0 flex list-none flex-col gap-0.5 p-0">{items}</ul>
            )}
          </NavGroup>
        )
      })}
      {pending ? <PendingGroup group={pending} list={list} failedAside={pendingFailedAside} /> : null}
    </nav>
  )
}

function BackToList() {
  const copy = useCopy(settingsPageCopy)

  const back = () => {
    if ((history.state as { fromSettingsList?: boolean } | null)?.fromSettingsList) history.back()
    else navigate('/settings', { replace: true })
  }
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label={copy.back}
      title={copy.back}
      onClick={back}
      className={ICON_SM_GHOST_AT_START}
    >
      <ChevronLeft />
    </Button>
  )
}

function Panel({
  section,
  snapshot,
  devices,
  localService,
}: {
  section: SettingsSectionEntry
  snapshot: SettingsSnapshot | null
  devices: DeviceList
  localService: LocalServiceState
}) {
  if (section.panel === 'local-service') return <LocalServiceSettingsPanel service={localService} />
  if (section.panel === 'remote') return <RemoteSettingsPanel />
  if (section.panel === 'devices') return <DevicesSettingsPanel list={devices} snapshot={snapshot} />
  if (section.panel === 'storage') return <StorageSettingsPanel />
  if (section.panel === 'onboarding') return <OnboardingSettingsPanel />
  if (section.panel === 'about') return <AboutSettingsPanel />
  if (section.panel === 'updates') return <UpdateSettingsPanel />
  if (section.panel === 'agent-instructions') return <AgentInstructionsPanel />
  if (!snapshot) return null
  if (section.panel === 'general') return <GeneralSettingsPanel snapshot={snapshot} />
  if (section.panel === 'provider' && section.provider) {
    return <ProviderSettingsPanel key={section.provider} provider={section.provider} snapshot={snapshot} />
  }
  return <DeclaredSettingsPanel snapshot={snapshot} section={section} />
}

export function SettingsPage() {
  const copy = useCopy(settingsPageCopy)

  const pathname = usePathname()
  const wide = useMediaQuery(WIDE_QUERY)
  const { snapshot, error } = useSettings()
  const devices = useDevices()
  const storage = useStorage()
  const parsed = parseSettingsPath(pathname)
  const valid = parsed !== undefined
  const section = parsed?.section ?? null
  const sections = settingsSections(snapshot)
  const first = sections[0]?.id
  const deviceCount = devices.devices?.length ?? null
  const pending = pendingSettingsGroup(snapshot, error)
  const state = settingsSectionState({
    section: parsed?.section,
    sections,
    snapshot,
    settingsError: error,
    storageReady: Boolean(storage.status),
    storageError: storage.error,
  })
  const localService = useLocalService(
    snapshot?.canManageLocalService === true,
    state.kind === 'ready' && state.section.panel === 'local-service',
  )

  useLayoutEffect(() => {
    if (section === PROVIDERS_SECTION) navigate(settingsPath(providerSectionId(PROVIDER_IDS[0])), { replace: true })
    else if (wide && valid && section === null && first) navigate(settingsPath(first), { replace: true })
  }, [wide, valid, section, first])

  const missing = state.kind === 'missing'
  const current = state.kind === 'missing' ? null : state.section
  const block = state.kind === 'loading' || state.kind === 'failed'
  const listMode = !wide && valid && section === null
  const crumbs: Crumb[] = current
    ? [{ label: copy.settings, to: '/settings' }, { label: current.title }]
    : [{ label: copy.settings, to: '/settings' }, ...(missing ? [{ label: copy.noSection }] : [])]
  const content =
    state.kind === 'failed' ? (
      <FailureArea
        title={state.source === 'storage' ? copy.storageFailed : copy.settingsFailed}
        error={state.error}
        onRetry={state.source === 'storage' ? reloadStorage : reloadSettings}
        className="h-full"
      />
    ) : state.kind === 'loading' ? (
      <LoadingArea title={copy.loading} className="h-full" data-settings-loading />
    ) : (
      <SettingsPageContainer
        wide={
          state.kind === 'ready' &&
          (state.section.panel === 'about' ||
            state.section.panel === 'updates' ||
            state.section.panel === 'local-service')
        }
      >
        {state.kind === 'ready' ? (
          <Panel section={state.section} snapshot={snapshot} devices={devices} localService={localService} />
        ) : null}
        {missing ? <p className="text-muted-foreground">{copy.noSection}</p> : null}
      </SettingsPageContainer>
    )
  return (
    <ContentFrame crumbs={crumbs}>
      {wide ? (
        <ContentPage title={copy.settings} fill>
          <ScrollArea className="w-[200px] shrink-0 border-e">
            <div className="px-2 py-4">
              <SectionNav
                sections={sections}
                active={current?.id ?? null}
                snapshot={snapshot}
                deviceCount={deviceCount}
                pending={pending}
                pendingFailedAside={state.kind === 'failed' && state.source === 'settings'}
              />
            </div>
          </ScrollArea>
          <ScrollArea key={current?.id ?? 'none'} className="min-w-0 flex-1" fill={block} data-settings-content>
            {content}
          </ScrollArea>
        </ContentPage>
      ) : listMode ? (
        <ContentPage key="list" title={copy.settings}>
          <div className="px-4 py-4">
            <SectionNav
              sections={sections}
              active={null}
              snapshot={snapshot}
              deviceCount={deviceCount}
              pending={pending}
              list
            />
          </div>
        </ContentPage>
      ) : (
        <ContentPage
          key={current?.id ?? 'none'}
          title={current?.title ?? copy.settings}
          showTitle
          leading={<BackToList />}
          fill={block}
        >
          {content}
        </ContentPage>
      )}
      {localService.stopped && localService.view ? (
        <LocalServiceStoppedScreen
          platform={localService.view.platform}
          interrupted={localService.stopped.interrupted}
        />
      ) : null}
    </ContentFrame>
  )
}
