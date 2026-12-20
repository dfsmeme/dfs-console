import { formatList } from '@dfs/contracts'
import { neededTool } from '@dfs/contracts/desktop'
import { ErrorText } from '@dfs/ui/components/error-text'
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@dfs/ui/components/ui/alert-dialog'
import { Button } from '@dfs/ui/components/ui/button'
import { Plus, RotateCw } from 'lucide-react'
import { useState } from 'react'
import { ProviderIcon } from '@/components/chat/provider-icons'
import { ToolAction } from '@/components/onboarding-checks'
import { type OnboardingState, useOnboarding } from '@/lib/onboarding'
import { PROVIDER_NAMES, providerForSession, providerPreferences, useProviders } from '@/lib/providers'
import { navigate } from '@/lib/router'
import { changeProvider } from '@/lib/settings'
import { providerSectionId, settingsPath } from '@/lib/settings-sections'
import { PROVIDER_IDS, PROVIDERS_SECTION, type ProviderId, type SettingsSnapshot } from '../../../../shared/api'
import { onboardingChecksCopy } from '../../copy/components/onboarding-checks'
import { manageAgentsCopy } from '../../copy/components/settings/manage-agents'
import { useCopy } from '../../lib/language'
import { EnabledSwitch } from './provider-settings'
import { providerSummary } from './provider-status'
import { SettingsRow, SettingsSection } from './settings-layout'

function AgentRow({
  id,
  snapshot,
  targeted,
  setup,
}: {
  setup: OnboardingState
  id: ProviderId
  snapshot: SettingsSnapshot
  targeted: boolean
}) {
  const copy = useCopy(manageAgentsCopy)
  const toolsCopy = useCopy(onboardingChecksCopy)
  const prefs = providerPreferences(snapshot, id)
  const { response } = useProviders()
  const status = response?.providers.find((p) => p.id === id)
  const name = PROVIDER_NAMES[id]
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const run = async (enabled: boolean) => {
    setBusy(true)
    setError(null)
    try {
      await changeProvider(id, prefs.added ? null : { restore: prefs.removed, enabled })
      setOpen(false)
    } catch (e) {
      setError((e as Error).message)
      setOpen(false)
    } finally {
      setBusy(false)
    }
  }
  function description() {
    if (prefs.added) {
      if (!prefs.enabled)
        return setup.install && setup.report?.tools[id] === 'ready'
          ? `${copy.disabled} · ${toolsCopy.ready}`
          : copy.disabled
      return status?.enabled ? providerSummary(providerForSession(status)).headline : copy.enabled
    }
    if (prefs.removed) return copy.removed
    if (targeted) return copy.absent
    const state = setup.install && setup.report?.tools[id]
    return state === 'ready' ? toolsCopy.ready : state === 'missing' ? toolsCopy.missingTool : null
  }
  const confirm = (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger render={<Button variant={prefs.added ? 'ghost' : 'outline'} size="sm" disabled={busy} />}>
        {prefs.added ? copy.remove : copy.restore}
      </AlertDialogTrigger>
      <AlertDialogPopup>
        <AlertDialogHeader>
          <AlertDialogTitle>{prefs.added ? copy.removeTitle(name) : copy.restoreTitle(name)}</AlertDialogTitle>
          <AlertDialogDescription>{prefs.added ? copy.removeNote : copy.restoreNote}</AlertDialogDescription>
          {!prefs.added && id === 'codex' ? <p className="text-sm">{copy.grants}</p> : null}
        </AlertDialogHeader>
        <AlertDialogFooter className="flex-wrap">
          <AlertDialogClose render={<Button variant="ghost" disabled={busy} />}>{copy.cancel}</AlertDialogClose>
          {prefs.added ? (
            <Button variant="destructive" disabled={busy} onClick={() => void run(false)}>
              {copy.removeConfirm}
            </Button>
          ) : (
            <>
              <Button variant="outline" disabled={busy} onClick={() => void run(false)}>
                {copy.restoreOff}
              </Button>
              <Button disabled={busy} onClick={() => void run(true)}>
                {copy.restoreOn}
              </Button>
            </>
          )}
        </AlertDialogFooter>
      </AlertDialogPopup>
    </AlertDialog>
  )
  return (
    <SettingsRow
      data-agent={id}
      data-added={prefs.added}
      title={
        <span className="flex items-center gap-2">
          <ProviderIcon provider={id} accentColor={prefs.accentColor} className="size-4" />
          {name}
        </span>
      }
      description={description()}
      status={
        error ? (
          <span className="text-destructive-foreground">
            <ErrorText text={error} />
          </span>
        ) : null
      }
      control={
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <ToolAction row={id} setup={setup} />
          {prefs.added ? (
            <>
              <EnabledSwitch id={id} enabled={prefs.enabled} />
              <Button
                variant="outline"
                size="sm"
                onClick={() => navigate(settingsPath(providerSectionId(id)), { state: { fromAgentList: true } })}
              >
                {copy.configure}
              </Button>
              {confirm}
            </>
          ) : prefs.removed ? (
            confirm
          ) : (
            <Button variant="outline" size="sm" disabled={busy} onClick={() => void run(true)}>
              <Plus />
              {copy.first}
            </Button>
          )}
        </div>
      }
    />
  )
}

export function ManageAgentsPanel({ snapshot, target }: { snapshot: SettingsSnapshot; target?: ProviderId }) {
  const copy = useCopy(manageAgentsCopy)
  const setup = useOnboarding()
  const toolsCopy = useCopy(onboardingChecksCopy)
  const added = PROVIDER_IDS.filter((id) => providerPreferences(snapshot, id).added)
  const available = target ? [target] : PROVIDER_IDS.filter((id) => !added.includes(id))
  const tools = setup.report?.tools
  const waiting =
    setup.install && tools ? (target ? [target] : PROVIDER_IDS).filter((id) => neededTool(tools, id) === 'node') : []
  const row = (id: ProviderId) => (
    <AgentRow key={id} id={id} setup={setup} snapshot={snapshot} targeted={Boolean(target)} />
  )
  return (
    <>
      {setup.error ? (
        <p role="alert" className="text-destructive-foreground text-sm">
          {setup.error}
        </p>
      ) : null}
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
            <Button variant="outline" size="sm" disabled={setup.checking} onClick={setup.recheck}>
              <RotateCw />
              {toolsCopy.recheck}
            </Button>
          }
        >
          {added.length ? added.map(row) : <SettingsRow title={copy.empty} description={copy.emptyNote} />}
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
          {available.map(row)}
        </SettingsSection>
      ) : null}
    </>
  )
}
