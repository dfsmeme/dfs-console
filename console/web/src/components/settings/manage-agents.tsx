import { formatList } from '@dfs/contracts'
import { neededTool } from '@dfs/contracts/desktop'
import { ErrorText } from '@dfs/ui/components/error-text'
import { Button } from '@dfs/ui/components/ui/button'
import { ChevronRight, CircleMinus, Plus } from 'lucide-react'
import { useState } from 'react'
import { ProviderIcon } from '@/components/chat/provider-icons'
import { ToolAction } from '@/components/onboarding-checks'
import { useConsoleEvents } from '@/lib/events'
import { type OnboardingState, useOnboarding } from '@/lib/onboarding'
import {
  PROVIDER_NAMES,
  providerForSession,
  providerPreferences,
  refreshProviders,
  useProviders,
} from '@/lib/providers'
import { Link, navigate } from '@/lib/router'
import { changeProvider } from '@/lib/settings'
import { providerSectionId, settingsPath } from '@/lib/settings-sections'
import {
  PROVIDER_IDS,
  PROVIDERS_SECTION,
  type ProviderId,
  type ProviderStatus,
  type SettingsSnapshot,
} from '../../../../shared/api'
import { onboardingChecksCopy } from '../../copy/components/onboarding-checks'
import { manageAgentsCopy } from '../../copy/components/settings/manage-agents'
import { useCopy } from '../../lib/language'
import { EnabledSwitch, focusAgent, RemoveAgent, RestoreAgent, StatusDot, useActionError } from './agent-controls'
import { agentState, neverSignedIn, providerVersionLabel } from './provider-status'
import { ProviderRefreshActions, UpdateAllButton, VersionAdvisory } from './provider-updates'
import { SettingsRow, SettingsSection } from './settings-layout'

const ABOVE_ROW_LINK = 'relative z-10'

function RowError({ error }: { error: string | null }) {
  if (!error) return null
  return (
    <p role="alert" className="text-destructive-foreground">
      <ErrorText text={error} />
    </p>
  )
}

function AddedAgentRow({
  id,
  snapshot,
  setup,
  reported,
}: {
  id: ProviderId
  snapshot: SettingsSnapshot
  setup: OnboardingState
  reported: ProviderStatus | undefined
}) {
  const copy = useCopy(manageAgentsCopy)
  const { enabled, accentColor } = providerPreferences(snapshot, id)
  const [error, setError] = useActionError()
  const status = reported && providerForSession(reported)
  const { headline, detail } = agentState(status, enabled)
  const reason = neverSignedIn(status) ? null : detail
  const version = providerVersionLabel(status?.version)
  const name = PROVIDER_NAMES[id]
  return (
    <SettingsRow
      data-agent={id}
      data-added
      inline
      className="relative transition-colors hover:bg-accent/40"
      title={
        <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <ProviderIcon provider={id} accentColor={accentColor} className="size-4" />
          <Link
            to={settingsPath(providerSectionId(id))}
            state={{ fromAgentList: true }}
            className="outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset"
          >
            {name}
          </Link>
          {version ? <code className="text-muted-foreground text-xs">{version}</code> : null}
          {status && enabled ? (
            <span className={ABOVE_ROW_LINK}>
              <VersionAdvisory status={status} />
            </span>
          ) : null}
        </span>
      }
      status={
        <>
          <p>
            <StatusDot status={status} enabled={enabled} />
            <span className={reason ? ABOVE_ROW_LINK : undefined}>
              <ErrorText text={reason ?? headline} />
            </span>
          </p>
          <div className={ABOVE_ROW_LINK}>
            <ToolAction row={id} setup={setup} />
          </div>
          <RowError error={error} />
        </>
      }
      control={
        <>
          <span className={`${ABOVE_ROW_LINK} flex items-center gap-1.5`}>
            <EnabledSwitch id={id} enabled={enabled} onError={setError} />
            <RemoveAgent
              id={id}
              onError={setError}
              trigger={
                <Button
                  size="icon-sm"
                  variant="ghost"
                  className="text-muted-foreground"
                  aria-label={copy.removeName(name)}
                  title={copy.remove}
                >
                  <CircleMinus />
                </Button>
              }
            />
          </span>
          <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        </>
      }
    />
  )
}

function AvailableAgentRow({
  id,
  snapshot,
  setup,
  targeted,
}: {
  id: ProviderId
  snapshot: SettingsSnapshot
  setup: OnboardingState
  targeted: boolean
}) {
  const copy = useCopy(manageAgentsCopy)
  const toolsCopy = useCopy(onboardingChecksCopy)
  const { removed, accentColor } = providerPreferences(snapshot, id)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useActionError()
  const tool = setup.install && setup.report?.tools[id]
  const found = tool === 'ready' ? toolsCopy.ready : tool === 'missing' ? toolsCopy.missingTool : null
  const add = async (enabled: boolean) => {
    setBusy(true)
    setError(null)
    try {
      await changeProvider(id, { restore: removed, enabled })
      focusAgent(id)
    } catch (caught) {
      setError((caught as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <SettingsRow
      data-agent={id}
      inline
      title={
        <span className="flex items-center gap-2">
          <ProviderIcon provider={id} accentColor={accentColor} className="size-4" />
          {PROVIDER_NAMES[id]}
        </span>
      }
      description={removed ? copy.removed : targeted ? copy.absent : found}
      status={
        setup.install || error ? (
          <>
            <ToolAction row={id} setup={setup} />
            <RowError error={error} />
          </>
        ) : null
      }
      control={
        removed ? (
          <RestoreAgent id={id} onRestore={add} trigger={<Button variant="outline">{copy.restore}</Button>} />
        ) : (
          <Button variant="outline" disabled={busy} onClick={() => void add(true)}>
            <Plus />
            {copy.first}
          </Button>
        )
      }
    />
  )
}

export function ManageAgentsPanel({ snapshot, target }: { snapshot: SettingsSnapshot; target?: ProviderId }) {
  const copy = useCopy(manageAgentsCopy)
  const toolsCopy = useCopy(onboardingChecksCopy)
  const setup = useOnboarding()
  const { response, error } = useProviders()
  const providers = response?.providers ?? []
  const added = PROVIDER_IDS.filter((id) => providerPreferences(snapshot, id).added)
  const available = target ? [target] : PROVIDER_IDS.filter((id) => !added.includes(id))
  const tools = setup.report?.tools
  const waiting =
    setup.install && tools ? (target ? [target] : PROVIDER_IDS).filter((id) => neededTool(tools, id) === 'node') : []
  const recheck = () => {
    void refreshProviders()
    setup.recheck()
  }
  useConsoleEvents(() => {}, setup.recheck)
  return (
    <>
      {[...new Set([error, setup.error])].map((message) =>
        message ? (
          <p key={message} role="alert" className="px-4 text-destructive-foreground text-sm">
            <ErrorText text={message} />
          </p>
        ) : null,
      )}
      {waiting.length ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-muted/40 px-4 py-3 text-sm">
          <div className="min-w-0 flex-1 basis-48 space-y-1">
            <p className="font-medium">Node.js · npm · npx</p>
            <p className="text-foreground/75">
              {toolsCopy.requiresNode(formatList(waiting.map((id) => PROVIDER_NAMES[id])))}
            </p>
          </div>
          <ToolAction row={tools?.node === 'ready' ? 'npm' : 'node'} setup={setup} />
        </div>
      ) : null}
      {!target ? (
        <SettingsSection
          title={copy.added}
          headerAction={
            <>
              <ProviderRefreshActions onRefresh={recheck} />
              <UpdateAllButton providers={providers} />
            </>
          }
        >
          {added.length ? (
            added.map((id) => (
              <AddedAgentRow
                key={id}
                id={id}
                snapshot={snapshot}
                setup={setup}
                reported={providers.find((candidate) => candidate.id === id)}
              />
            ))
          ) : (
            <SettingsRow title={copy.empty} description={copy.emptyNote} />
          )}
        </SettingsSection>
      ) : null}
      {available.length ? (
        <SettingsSection
          title={copy.add}
          headerAction={
            target ? (
              <Button variant="ghost" size="sm" onClick={() => navigate(settingsPath(PROVIDERS_SECTION))}>
                {copy.manage}
              </Button>
            ) : null
          }
        >
          {available.map((id) => (
            <AvailableAgentRow key={id} id={id} snapshot={snapshot} setup={setup} targeted={Boolean(target)} />
          ))}
        </SettingsSection>
      ) : null}
    </>
  )
}
