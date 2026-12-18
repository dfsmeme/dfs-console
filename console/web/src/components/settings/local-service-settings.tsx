import type { IdleReason } from '@dfs/contracts/desktop'
import { maintenanceBlockText } from '@dfs/contracts/desktop'
import { ErrorText } from '@dfs/ui/components/error-text'
import { Alert, AlertAction, AlertDescription, AlertTitle } from '@dfs/ui/components/ui/alert'
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from '@dfs/ui/components/ui/alert-dialog'
import { Button } from '@dfs/ui/components/ui/button'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { Switch } from '@dfs/ui/components/ui/switch'
import { cn } from '@dfs/ui/lib/utils'
import { Hourglass, Power } from 'lucide-react'
import { useEffect, useState } from 'react'
import { closeMaintenanceToast } from '@/lib/build-update'
import type { LocalServiceState } from '@/lib/local-service'
import { onHostWindow } from '@/lib/updates'
import type { LocalServiceView } from '../../../../shared/api'
import { localServiceSettingsCopy } from '../../copy/components/settings/local-service-settings'
import { useCopy } from '../../lib/language'
import { SettingsRow, SettingsSection } from './settings-layout'

function ReasonList({ reasons, className }: { reasons: readonly IdleReason[]; className?: string }) {
  return (
    <ul className={cn('list-disc space-y-1 ps-5', className)} data-local-service-reasons>
      {reasons.map((reason) => (
        <li key={reason}>{maintenanceBlockText(reason)}</li>
      ))}
    </ul>
  )
}

function StopDialog({
  open,
  busy,
  acting,
  onClose,
  onStop,
}: {
  open: boolean
  busy: readonly IdleReason[]
  acting: boolean
  onClose: () => void
  onStop: (mode: 'check' | 'wait' | 'now') => void
}) {
  const copy = useCopy(localServiceSettingsCopy)
  const hasWork = busy.length > 0
  return (
    <AlertDialog open={open} onOpenChange={(next) => (next ? null : onClose())}>
      <AlertDialogPopup data-local-service-stop-dialog={hasWork ? 'busy' : 'idle'}>
        <AlertDialogHeader>
          <AlertDialogTitle>{hasWork ? copy.busyTitle : copy.confirmTitle}</AlertDialogTitle>
          <AlertDialogDescription render={<div />}>
            {hasWork ? <ReasonList reasons={busy} /> : copy.confirmBody}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogClose render={<Button variant="ghost" />}>{copy.cancel}</AlertDialogClose>
          {hasWork ? (
            <>
              <Button variant="outline" disabled={acting} onClick={() => onStop('wait')} data-local-service-wait>
                {copy.waitThenStop}
              </Button>
              <Button variant="destructive" disabled={acting} onClick={() => onStop('now')} data-local-service-now>
                {copy.stopNow}
              </Button>
            </>
          ) : (
            <Button variant="destructive" disabled={acting} onClick={() => onStop('check')} data-local-service-confirm>
              {acting ? <Spinner aria-hidden="true" /> : null}
              {copy.stop}
            </Button>
          )}
        </AlertDialogFooter>
      </AlertDialogPopup>
    </AlertDialog>
  )
}

export function LocalServiceStoppedScreen({
  platform,
  interrupted,
}: {
  platform: LocalServiceView['platform']
  interrupted: readonly IdleReason[]
}) {
  const copy = useCopy(localServiceSettingsCopy)
  useEffect(() => closeMaintenanceToast(), [])
  return (
    <div
      className="fixed inset-0 z-100 flex items-center justify-center bg-background p-6"
      role="status"
      data-local-service-stopped
    >
      <div className="flex max-w-md flex-col items-center gap-3 text-center">
        <Power className="size-8 text-muted-foreground" aria-hidden="true" />
        <h1 className="font-semibold text-foreground text-lg">{copy.stoppedTitle}</h1>
        <p className="break-keep wrap-break-word text-muted-foreground text-sm">{copy.reopen[platform]}</p>
        {interrupted.length ? (
          <div className="text-start text-muted-foreground text-xs">
            <p>{copy.interrupted}</p>
            <ReasonList reasons={interrupted} />
          </div>
        ) : null}
      </div>
    </div>
  )
}

export function LocalServiceSettingsPanel({ service }: { service: LocalServiceState }) {
  const copy = useCopy(localServiceSettingsCopy)
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState<IdleReason[]>([])
  const { view, error, acting } = service
  if (!view) {
    return (
      <p className="flex items-center gap-2 text-muted-foreground text-sm">
        {error ? (
          <ErrorText text={error} />
        ) : (
          <>
            <Spinner aria-hidden="true" className="size-3.5" />
            {copy.loading}
          </>
        )}
      </p>
    )
  }
  const resident = view.autostart === true
  const openStop = async () => {
    const latest = await service.refresh().catch(() => null)
    setBusy(latest?.busy ?? view.busy)
    setAsking(true)
  }
  const stop = async (mode: 'check' | 'wait' | 'now') => {
    const panel = onHostWindow() ? document.querySelector('[data-local-service]') : null
    const result = await service.stop(mode)
    if (result?.stopped === true && panel?.isConnected) {
      const detail = mode === 'now' ? result.reasons : []
      window.dispatchEvent(new CustomEvent('dfs-local-service-stopped', { detail }))
    }
    if (result && !result.stopped && mode === 'check') {
      setBusy(result.reasons)
      return
    }
    setAsking(false)
  }
  return (
    <div className="@container flex flex-col gap-6" data-local-service>
      {view.waiting ? (
        <Alert variant="warning" data-local-service-waiting>
          <Hourglass aria-hidden="true" />
          <AlertTitle>{copy.waitingTitle}</AlertTitle>
          <AlertDescription>
            <ReasonList reasons={view.waiting} />
          </AlertDescription>
          <AlertAction>
            <Button variant="outline" size="sm" disabled={acting} onClick={service.cancel} data-local-service-cancel>
              {copy.stopWaiting}
            </Button>
          </AlertAction>
        </Alert>
      ) : null}
      {error ? <ErrorText text={error} /> : null}
      <div className="grid items-start gap-6 @6xl:grid-cols-2">
        <SettingsSection title={copy.service} className="min-w-0">
          <SettingsRow
            title={
              <span className="inline-flex items-center gap-2" data-local-service-state="running">
                <span className="size-2 rounded-full bg-success" aria-hidden="true" />
                {copy.running}
                <span
                  className="font-normal text-muted-foreground"
                  data-local-service-mode={resident ? 'resident' : 'on-demand'}
                >
                  {resident ? copy.resident : copy.onDemand}
                </span>
              </span>
            }
            control={
              <Button
                variant="destructive-outline"
                size="sm"
                disabled={acting || Boolean(view.waiting)}
                onClick={() => void openStop()}
                data-local-service-stop
              >
                <Power aria-hidden="true" />
                {copy.stop}
              </Button>
            }
          />
          <SettingsRow
            title={copy.version}
            control={
              <span className="break-all font-mono text-muted-foreground text-xs" data-local-service-version>
                {view.version}
              </span>
            }
          />
        </SettingsSection>
        <SettingsSection title={copy.startup} className="min-w-0">
          <SettingsRow
            title={copy.autostart}
            status={view.problem ? <ErrorText text={copy.autostartUnknown(view.problem)} /> : undefined}
            control={
              <Switch
                checked={resident}
                disabled={acting || view.autostart === null}
                aria-label={copy.autostart}
                onCheckedChange={(enabled) => service.setAutostart(enabled)}
                data-local-service-autostart
              />
            }
          />
        </SettingsSection>
      </div>
      <StopDialog
        open={asking}
        busy={busy}
        acting={acting}
        onClose={() => setAsking(false)}
        onStop={(mode) => void stop(mode)}
      />
    </div>
  )
}
