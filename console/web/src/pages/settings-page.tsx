import { Button } from '@dfs/ui/components/ui/button'
import { ScrollArea } from '@dfs/ui/components/ui/scroll-area'
import { ChevronLeft } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef } from 'react'
import { FailureArea, LoadingArea } from '@/components/empty-area'
import { AboutSettingsPanel } from '@/components/settings/about-settings'
import { AgentInstructionsPanel } from '@/components/settings/agent-instructions-settings'
import { CodexPluginSettingsPanel } from '@/components/settings/codex-plugin-settings'
import { DeclaredSettingsPanel } from '@/components/settings/declared-settings'
import { DevicesSettingsPanel } from '@/components/settings/devices-settings'
import { GeneralSettingsPanel } from '@/components/settings/general-settings'
import { LocalServiceSettingsPanel, LocalServiceStoppedScreen } from '@/components/settings/local-service-settings'
import { ManageAgentsPanel } from '@/components/settings/manage-agents'
import { OnboardingSettingsPanel } from '@/components/settings/onboarding-settings'
import { ProviderSettingsPanel } from '@/components/settings/provider-settings'
import { RemoteSettingsPanel } from '@/components/settings/remote-settings'
import { SettingsPageContainer } from '@/components/settings/settings-layout'
import { SettingsNav } from '@/components/settings/settings-nav'
import { StorageSettingsPanel } from '@/components/settings/storage-settings'
import { UpdateSettingsPanel } from '@/components/settings/update-settings'
import { ContentFrame } from '@/components/shell/app-shell'
import { ContentPage, type Crumb } from '@/components/shell/content-header'
import { codexPluginBridge } from '@/lib/codex-plugin'
import { type DeviceList, useDevices } from '@/lib/devices'
import { ICON_SM_GHOST_AT_START } from '@/lib/ghost-edge'
import { WIDE_QUERY } from '@/lib/layout'
import { type LocalServiceState, useLocalService } from '@/lib/local-service'
import { providerPreferences } from '@/lib/providers'
import { focusSoon } from '@/lib/refocus'
import { Link, navigate, useMediaQuery } from '@/lib/router'
import { reloadSettings } from '@/lib/settings'
import { DEFAULT_SECTION, type SettingsSectionEntry, settingsPath } from '@/lib/settings-sections'
import { reloadStorage } from '@/lib/storage'
import { useSettingsSection } from '@/lib/use-settings-section'
import { PROVIDERS_SECTION, type SettingsSnapshot } from '../../../shared/api'
import { settingsSectionsCopy } from '../copy/lib/settings-sections'
import { settingsPageCopy } from '../copy/pages/settings-page'
import { useCopy } from '../lib/language'

function BackToList() {
  const copy = useCopy(settingsPageCopy)

  const back = () => {
    if (history.state?.fromSettingsList || history.state?.fromAgentList) history.back()
    else navigate('/settings', { replace: true })
  }
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      data-settings-back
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
  if (section.panel === 'codex-plugin') return <CodexPluginSettingsPanel />
  if (section.panel === 'remote') return <RemoteSettingsPanel />
  if (section.panel === 'devices') return <DevicesSettingsPanel list={devices} snapshot={snapshot} />
  if (section.panel === 'storage') return <StorageSettingsPanel snapshot={snapshot} />
  if (section.panel === 'onboarding') return <OnboardingSettingsPanel />
  if (section.panel === 'about') return <AboutSettingsPanel />
  if (section.panel === 'updates') return <UpdateSettingsPanel />
  if (section.panel === 'agent-instructions') return <AgentInstructionsPanel />
  if (!snapshot) return null
  if (section.panel === 'general') return <GeneralSettingsPanel snapshot={snapshot} />
  if (section.panel === PROVIDERS_SECTION) return <ManageAgentsPanel snapshot={snapshot} />
  if (section.panel === 'provider') {
    if (!providerPreferences(snapshot, section.provider).added)
      return <ManageAgentsPanel snapshot={snapshot} target={section.provider} />
    return <ProviderSettingsPanel key={section.provider} provider={section.provider} snapshot={snapshot} />
  }
  return <DeclaredSettingsPanel snapshot={snapshot} section={section} />
}

function useSectionFocus(section: string | null | undefined, wide: boolean) {
  const previous = useRef(section)
  useEffect(() => {
    const from = previous.current
    previous.current = section
    if (from === section || (wide && !from)) return
    const agent = from?.startsWith(`${PROVIDERS_SECTION}/`) ? from.slice(PROVIDERS_SECTION.length + 1) : null
    const selectors = [
      section === PROVIDERS_SECTION && agent ? `[data-agent="${agent}"] :is(a, button)` : null,
      section === null && from ? `[data-settings-section="${CSS.escape(from)}"]` : null,
      wide ? '[data-settings-nav] [aria-current="page"]' : '[data-settings-back]',
    ]
    focusSoon(() => {
      for (const selector of selectors) {
        const found = selector ? document.querySelector<HTMLElement>(selector) : null
        if (found) return found
      }
      return null
    })
  }, [section, wide])
}

export function SettingsPage() {
  const copy = useCopy(settingsPageCopy)

  const labels = useCopy(settingsSectionsCopy)
  const wide = useMediaQuery(WIDE_QUERY)
  const devices = useDevices()
  const { path, snapshot, state } = useSettingsSection()
  const section = path?.section
  const localService = useLocalService(
    snapshot?.canManageLocalService === true,
    state.kind === 'ready' && state.section.panel === 'local-service',
  )

  useSectionFocus(section, wide)
  useLayoutEffect(() => {
    if (wide && section === null) navigate(settingsPath(DEFAULT_SECTION), { replace: true })
  }, [wide, section])

  const missing = state.kind === 'missing'
  const current = state.kind === 'missing' ? null : state.section
  const block = state.kind === 'loading' || state.kind === 'failed'
  const listMode = !wide && section === null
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
        wide={state.kind === 'ready' && (state.section.panel === 'about' || state.section.panel === 'updates')}
      >
        {current?.panel === 'provider' && current.provider === 'codex' && codexPluginBridge() ? (
          <Link to={settingsPath('codex-plugin')} className="mx-4 self-start text-sm underline underline-offset-4">
            {labels.codexPlugin}
          </Link>
        ) : null}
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
          <ScrollArea key={current?.id ?? 'none'} className="min-w-0 flex-1" fill={block} data-settings-content>
            {content}
          </ScrollArea>
        </ContentPage>
      ) : listMode ? (
        <ContentPage key="list" title={copy.settings}>
          <div className="px-4 py-4">
            <SettingsNav list />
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
