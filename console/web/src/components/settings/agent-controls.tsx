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
import { Switch } from '@dfs/ui/components/ui/switch'
import { cn } from '@dfs/ui/lib/utils'
import { type ReactElement, useState } from 'react'
import { useConsoleEvents } from '@/lib/events'
import { PROVIDER_NAMES } from '@/lib/providers'
import { focusSoon } from '@/lib/refocus'
import { changeProvider, reloadSettings, saveSetting } from '@/lib/settings'
import { type ProviderId, type ProviderStatus, providerSettingKey } from '../../../../shared/api'
import { manageAgentsCopy } from '../../copy/components/settings/manage-agents'
import { providerSettingsCopy } from '../../copy/components/settings/provider-settings'
import { useCopy } from '../../lib/language'
import { agentState, neverSignedIn, PROVIDER_STATUS_DOTS } from './provider-status'
import { RedactedText } from './redacted-text'

export function focusAgent(id: ProviderId) {
  focusSoon(
    () =>
      document.querySelector<HTMLElement>(
        `[data-agent="${id}"] :is(a, button), [data-provider-status="${id}"] [role="switch"]`,
      ),
    { steal: true },
  )
}

export function useActionError() {
  const [error, setError] = useState<string | null>(null)
  useConsoleEvents(
    () => {},
    () => setError(null),
  )
  return [error, setError] as const
}

export function AgentStatus({ status, enabled }: { status: ProviderStatus | undefined; enabled: boolean }) {
  const copy = useCopy(providerSettingsCopy)
  const { key, headline, detail } = agentState(status, enabled)
  const reason = neverSignedIn(status) ? null : detail
  const email = enabled && status?.enabled && status.loggedIn && !status.preparing ? status.account?.email : null
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
      <span className={cn('min-w-0', reason && 'relative z-10')}>
        <span
          className={cn('me-1.5 inline-block size-1.5 rounded-full align-middle', PROVIDER_STATUS_DOTS[key])}
          aria-hidden="true"
        />
        <ErrorText text={reason ?? headline} />
      </span>
      {email && reason && status?.account?.plan ? <span>{status.account.plan}</span> : null}
      {email ? (
        <RedactedText
          key={email}
          value={email}
          label={copy.toggleEmail}
          className="relative z-10 max-w-full truncate aria-pressed:whitespace-normal aria-pressed:break-all aria-pressed:text-start"
        />
      ) : null}
    </div>
  )
}

export function EnabledSwitch({
  id,
  enabled,
  onError,
}: {
  id: ProviderId
  enabled: boolean
  onError: (message: string | null) => void
}) {
  const copy = useCopy(providerSettingsCopy)
  const [saving, setSaving] = useState(false)
  return (
    <Switch
      checked={enabled}
      readOnly={saving}
      aria-busy={saving || undefined}
      aria-label={copy.enableName(PROVIDER_NAMES[id])}
      onCheckedChange={(checked) => {
        onError(null)
        setSaving(true)
        saveSetting(providerSettingKey(id, 'enabled'), checked)
          .catch((caught: Error) => {
            onError(caught.message)
            reloadSettings()
          })
          .finally(() => setSaving(false))
      }}
    />
  )
}

type Choice = { label: string; enabled: boolean; variant: 'default' | 'outline' | 'destructive' }

function AgentDialog({
  trigger,
  title,
  note,
  extra,
  choices,
  run,
}: {
  trigger: ReactElement
  title: string
  note: string
  extra?: string
  choices: Choice[]
  run: (enabled: boolean) => Promise<void>
}) {
  const copy = useCopy(manageAgentsCopy)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const choose = async (enabled: boolean) => {
    setBusy(true)
    await run(enabled)
    setBusy(false)
    setOpen(false)
  }
  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger render={trigger} />
      <AlertDialogPopup>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{note}</AlertDialogDescription>
          {extra ? <p className="text-sm">{extra}</p> : null}
        </AlertDialogHeader>
        <AlertDialogFooter className="flex-wrap">
          <AlertDialogClose render={<Button variant="ghost" disabled={busy} />}>{copy.cancel}</AlertDialogClose>
          {choices.map((choice) => (
            <Button
              key={choice.label}
              variant={choice.variant}
              disabled={busy}
              onClick={() => void choose(choice.enabled)}
            >
              {choice.label}
            </Button>
          ))}
        </AlertDialogFooter>
      </AlertDialogPopup>
    </AlertDialog>
  )
}

export function RemoveAgent({
  id,
  trigger,
  onError,
  onRemoved,
}: {
  id: ProviderId
  trigger: ReactElement
  onError: (message: string | null) => void
  onRemoved?: () => void
}) {
  const copy = useCopy(manageAgentsCopy)
  return (
    <AgentDialog
      trigger={trigger}
      title={copy.removeTitle(PROVIDER_NAMES[id])}
      note={copy.removeNote}
      choices={[{ label: copy.removeConfirm, enabled: false, variant: 'destructive' }]}
      run={async () => {
        onError(null)
        try {
          await changeProvider(id, null)
          onRemoved?.()
          focusAgent(id)
        } catch (caught) {
          onError((caught as Error).message)
        }
      }}
    />
  )
}

export function RestoreAgent({
  id,
  trigger,
  onRestore,
}: {
  id: ProviderId
  trigger: ReactElement
  onRestore: (enabled: boolean) => Promise<void>
}) {
  const copy = useCopy(manageAgentsCopy)
  return (
    <AgentDialog
      trigger={trigger}
      title={copy.restoreTitle(PROVIDER_NAMES[id])}
      note={copy.restoreNote}
      extra={id === 'codex' ? copy.grants : undefined}
      choices={[
        { label: copy.restoreOff, enabled: false, variant: 'outline' },
        { label: copy.restoreOn, enabled: true, variant: 'default' },
      ]}
      run={onRestore}
    />
  )
}
