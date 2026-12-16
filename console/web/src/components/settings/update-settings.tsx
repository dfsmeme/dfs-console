import { copyOf } from '@dfs/contracts'
import type { MaintenanceState, UpdateMode } from '@dfs/contracts/desktop'
import { MAINTENANCE_NOTICE_NIGHTS, macFirstOpenNote, maintenanceBlockText } from '@dfs/contracts/desktop'
import { ErrorText } from '@dfs/ui/components/error-text'
import { Alert, AlertDescription, AlertTitle } from '@dfs/ui/components/ui/alert'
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
import { Label } from '@dfs/ui/components/ui/label'
import { Radio, RadioGroup } from '@dfs/ui/components/ui/radio-group'
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from '@dfs/ui/components/ui/select'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { Switch } from '@dfs/ui/components/ui/switch'
import { CircleCheck, Download, ExternalLink, RotateCw, TriangleAlert } from 'lucide-react'
import { useState } from 'react'
import { formatDate, formatRelative } from '@/lib/format'
import {
  confirmReasonLabel,
  failureLabel,
  nextCheckOf,
  nextCheckText,
  onHostWindow,
  outcomeLabel,
  updateBusy,
  updateHeadline,
  updatePercent,
  useHostName,
  useUpdates,
} from '@/lib/updates'
import type { UpdateState } from '../../../../shared/api'
import { updateSettingsCopy } from '../../copy/components/settings/update-settings'
import { updatesCopy } from '../../copy/lib/updates'
import { useCopy } from '../../lib/language'
import { ReleaseNotesMarkdown } from './release-notes'
import { SettingsRow, SettingsSection } from './settings-layout'

function ReleaseNotes({ state }: { state: UpdateState }) {
  const copy = useCopy(updateSettingsCopy)

  const release = state.release
  if (!release) return null
  return (
    <div className="space-y-2 px-4 py-4" data-update-notes>
      <h3 className="font-medium text-foreground text-sm">
        {copy.whatsNew(release.version)}
        {release.publishedAt ? (
          <span className="ml-2 font-normal text-muted-foreground text-xs">
            {copy.released(formatDate(Date.parse(release.publishedAt)))}
          </span>
        ) : null}
      </h3>
      {release.notes ? (
        <ReleaseNotesMarkdown text={release.notes} className="max-w-3xl text-muted-foreground text-sm" />
      ) : (
        <p className="text-muted-foreground text-sm">{copy.noNotes}</p>
      )}
    </div>
  )
}

function RemoteConfirm({
  open,
  title,
  description,
  action,
  onClose,
  onConfirm,
}: {
  open: boolean
  title: string
  description: string
  action: string
  onClose: () => void
  onConfirm: () => void
}) {
  const copy = useCopy(updateSettingsCopy)

  return (
    <AlertDialog open={open} onOpenChange={(next) => (next ? null : onClose())}>
      <AlertDialogPopup data-update-remote-confirm>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogClose render={<Button variant="ghost" />}>{copy.cancel}</AlertDialogClose>
          <Button
            onClick={() => {
              onClose()
              onConfirm()
            }}
            data-update-remote-ok
          >
            {action}
          </Button>
        </AlertDialogFooter>
      </AlertDialogPopup>
    </AlertDialog>
  )
}

function UpdateAction({
  state,
  acting,
  install,
  check,
  host,
}: {
  state: UpdateState
  acting: boolean
  install: () => void
  check: () => void
  host: string | null
}) {
  const copy = useCopy(updateSettingsCopy)
  const [asking, setAsking] = useState(false)

  if (state.status === 'ready' && state.install === 'restart') {
    if (state.confirmOnHost || state.failedBefore) return null
    const version = `v${state.release?.version ?? ''}`
    const channel = Boolean(state.channel)
    const hostAction = channel ? copy.updateNow : copy.restartHost
    const label = host ? hostAction : state.confirm ? copy.confirmInstall : copy.restartUpdate
    return (
      <>
        <Button onClick={() => (host ? setAsking(true) : install())} disabled={acting} data-update-install>
          {acting ? <Spinner aria-hidden="true" /> : <RotateCw aria-hidden="true" />}
          {label}
        </Button>
        {host ? (
          <RemoteConfirm
            open={asking}
            title={channel ? copy.updateNowTitle(host, version) : copy.restartHostTitle(host, version)}
            description={channel ? copy.updateNowBody : copy.restartHostBody}
            action={hostAction}
            onClose={() => setAsking(false)}
            onConfirm={install}
          />
        ) : null}
      </>
    )
  }
  if (state.status === 'error' && state.release && state.retry) {
    return (
      <Button onClick={check} disabled={acting} data-update-retry>
        {acting ? <Spinner aria-hidden="true" /> : <RotateCw aria-hidden="true" />}
        {copy.retryDownload}
      </Button>
    )
  }
  if (state.mode === 'check' && state.status === 'available' && state.install === 'restart') {
    return (
      <Button variant="outline" onClick={check} disabled={acting} data-update-fetch>
        {acting ? <Spinner aria-hidden="true" /> : <Download aria-hidden="true" />}
        {copy.fetchNow}
      </Button>
    )
  }
  const fallback = state.status === 'error' && state.release
  if (state.release && ((state.install === 'download' && state.status === 'available') || fallback)) {
    return (
      <Button render={<a href={state.release.url} target="_blank" rel="noreferrer" />} data-update-download>
        <Download aria-hidden="true" />
        {copy.download}
        <ExternalLink aria-hidden="true" className="opacity-60" />
      </Button>
    )
  }
  return null
}

const HOST_CONFIRM_COMMAND = 'dfs-console update --confirm'

const INSTALLED_BORDER = 'border-[color-mix(in_oklab,var(--info)_32%,var(--background))]'

const HOURS = Array.from({ length: 24 }, (_, hour) => hour)

function hourLabel(hour: number) {
  return `${String(hour).padStart(2, '0')}:00`
}

function MaintenanceSection({
  maintenance,
  host,
  auto,
  locked,
  acting,
  onChange,
}: {
  maintenance: MaintenanceState
  host: string | null
  auto: boolean
  locked: boolean
  acting: boolean
  onChange: (patch: { enabled?: boolean; startHour?: number }) => void
}) {
  const copy = useCopy(updateSettingsCopy)
  const title = auto
    ? host
      ? copy.hostAutoTitle(host)
      : copy.autoTitle
    : host
      ? copy.hostMaintenanceTitle(host)
      : copy.maintenanceTitle
  const note = !maintenance.available
    ? copy.maintenanceNeedsAuto
    : locked
      ? copy.autoHostOnly
      : auto
        ? copy.autoNote
        : copy.maintenanceNote
  const last = maintenance.last
  return (
    <SettingsSection title={title} data-update-maintenance={maintenance.enabled ? 'on' : 'off'}>
      <SettingsRow
        title={auto ? copy.autoRow : copy.maintenanceRow}
        description={note}
        control={
          <Switch
            checked={maintenance.enabled && maintenance.available}
            disabled={acting || locked || (!maintenance.available && !maintenance.enabled)}
            aria-label={title}
            onCheckedChange={(enabled) => onChange({ enabled })}
            data-update-maintenance-switch
          />
        }
      />
      <SettingsRow
        title={copy.maintenanceStart}
        description={copy.maintenanceHours(maintenance.hours, maintenance.timeZone)}
        control={
          <div className="w-full @min-[32rem]/settings-row:w-32">
            <Select
              value={String(maintenance.startHour)}
              disabled={acting || locked}
              onValueChange={(value) => {
                const startHour = Number(value)
                if (Number.isInteger(startHour) && startHour !== maintenance.startHour) onChange({ startHour })
              }}
            >
              <SelectTrigger className="w-full min-w-0" aria-label={copy.maintenanceStart} data-update-maintenance-hour>
                <SelectValue>{hourLabel(maintenance.startHour)}</SelectValue>
              </SelectTrigger>
              <SelectPopup align="end" alignItemWithTrigger={false}>
                {HOURS.map((hour) => (
                  <SelectItem key={hour} value={String(hour)}>
                    {hourLabel(hour)}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          </div>
        }
      />
      <SettingsRow
        title={copy.maintenanceLast}
        control={
          <span className="text-muted-foreground text-sm" data-update-maintenance-last>
            {last ? copy.maintenanceRun(formatDate(last.at), last.from, last.to) : copy.maintenanceNever}
          </span>
        }
      />
    </SettingsSection>
  )
}

function MaintenanceNotice({ maintenance, auto }: { maintenance: MaintenanceState; auto: boolean }) {
  const copy = useCopy(updateSettingsCopy)
  if (!maintenance.enabled || !maintenance.available) return null
  if (maintenance.deferredNights < MAINTENANCE_NOTICE_NIGHTS || !maintenance.lastBlock) return null
  return (
    <Alert variant="warning" data-update-maintenance-deferred={maintenance.deferredNights}>
      <TriangleAlert aria-hidden="true" />
      <AlertTitle>
        {auto ? copy.autoDeferred(maintenance.deferredNights) : copy.maintenanceDeferred(maintenance.deferredNights)}
      </AlertTitle>
      <AlertDescription>
        {copy.maintenanceLatest(
          maintenanceBlockText(maintenance.lastBlock),
          maintenance.lastBlockAt ? formatDate(maintenance.lastBlockAt) : '',
        )}
      </AlertDescription>
    </Alert>
  )
}

function describeInstall(state: UpdateState) {
  if (state.install === 'restart' || !state.release) return undefined
  if (state.platform === 'mac') return copyOf(updateSettingsCopy).macNote
  return copyOf(updateSettingsCopy).debNote
}

export function UpdateSettingsPanel() {
  const copy = useCopy(updateSettingsCopy)

  const {
    state,
    problem: unavailable,
    onHost,
    loaded,
    error,
    acting,
    check,
    install,
    setMode,
    setMaintenance,
  } = useUpdates()
  const auto = Boolean(state?.channel)
  const local = onHostWindow()
  const hostName = useHostName()
  const host = local ? null : (hostName ?? copy.hostFallback)
  const [pendingMode, setPendingMode] = useState<UpdateMode | null>(null)
  if (!loaded) {
    return (
      <p className="flex items-center gap-2 text-muted-foreground text-sm">
        <Spinner aria-hidden="true" className="size-3.5" />
        {copy.loadingState}
      </p>
    )
  }
  if (!state) {
    return (
      <p className="break-keep wrap-break-word text-muted-foreground text-sm leading-relaxed" data-update-summary>
        {error || unavailable ? <ErrorText text={(error || unavailable) as string} /> : copy.releaseOnly}
      </p>
    )
  }
  const failure = state.check.failure
  const next = nextCheckOf(state)
  const problem = state.error ?? error
  return (
    <div className="@container flex flex-col gap-6" data-update-panel>
      {state.maintenance ? <MaintenanceNotice maintenance={state.maintenance} auto={auto} /> : null}
      {state.check.attention === 'failing' ? (
        <Alert variant="warning" data-update-attention={state.check.attention}>
          <TriangleAlert aria-hidden="true" />
          <AlertTitle>{copyOf(updatesCopy).failing}</AlertTitle>
        </Alert>
      ) : null}
      {state.outcome ? (
        <Alert
          variant={state.outcome.kind === 'installed' ? 'info' : 'warning'}
          className={state.outcome.kind === 'installed' ? INSTALLED_BORDER : undefined}
          data-update-outcome={state.outcome.kind}
        >
          {state.outcome.kind === 'installed' ? (
            <CircleCheck aria-hidden="true" />
          ) : (
            <TriangleAlert aria-hidden="true" />
          )}
          <AlertTitle>{outcomeLabel(state.outcome)}</AlertTitle>
          {state.outcome.kind === 'kept-new' ? (
            <AlertDescription>
              {[
                state.outcome.reason,
                state.outcome.backups && copy.backups(state.outcome.backups),
                state.outcome.log && copy.log(state.outcome.log),
              ]
                .filter(Boolean)
                .map((line) => (
                  <p key={line as string}>{line}</p>
                ))}
            </AlertDescription>
          ) : null}
        </Alert>
      ) : null}
      {state.confirm && state.release ? (
        <Alert variant="warning" data-update-confirm>
          <TriangleAlert aria-hidden="true" />
          <AlertTitle>{copy.confirmTitle(`v${state.release.version}`)}</AlertTitle>
          <AlertDescription>
            {[...state.confirm.reasons.map(confirmReasonLabel), ...state.confirm.notes].map((line) => (
              <p key={line}>{line}</p>
            ))}
            {state.confirm.backups ? <p>{copy.backups(state.confirm.backups)}</p> : null}
            {state.confirmOnHost ? <p data-update-host-command>{copy.confirmOnHost(HOST_CONFIRM_COMMAND)}</p> : null}
            {state.confirm.recovery ? (
              <a href={state.confirm.recovery} target="_blank" rel="noreferrer" className="underline">
                {copy.recovery}
              </a>
            ) : null}
          </AlertDescription>
        </Alert>
      ) : null}
      {state.check.attention === 'migration' && state.release?.migration && !state.confirm ? (
        <Alert variant="warning" data-update-attention={state.check.attention}>
          <TriangleAlert aria-hidden="true" />
          <AlertTitle>{copyOf(updatesCopy).migration(`v${state.release.version}`)}</AlertTitle>
          <AlertDescription>{state.release.migration}</AlertDescription>
        </Alert>
      ) : null}
      <p className="break-keep wrap-break-word text-muted-foreground text-sm leading-relaxed" data-update-summary>
        {host ? copy.hostVersion(host, state.current) : copy.localVersion(state.current)}
      </p>
      <div className="grid items-start gap-6 @6xl:grid-cols-2">
        <SettingsSection
          title={copy.newVersion}
          className="min-w-0"
          headerAction={
            <Button
              variant="outline"
              size="sm"
              onClick={check}
              disabled={acting || updateBusy(state)}
              data-update-check
            >
              {state.status === 'checking' ? <Spinner aria-hidden="true" /> : <RotateCw aria-hidden="true" />}
              {copy.check}
            </Button>
          }
        >
          <SettingsRow
            title={updateHeadline(state)}
            description={describeInstall(state)}
            status={
              state.status === 'downloading' ? (
                <div
                  className="h-1.5 w-full max-w-sm overflow-hidden rounded-full bg-muted"
                  role="progressbar"
                  aria-valuenow={updatePercent(state)}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <div className="h-full bg-primary transition-[width]" style={{ width: `${updatePercent(state)}%` }} />
                </div>
              ) : problem ? (
                <span className="text-destructive-foreground">
                  <ErrorText text={problem} />
                </span>
              ) : null
            }
            control={<UpdateAction state={state} acting={acting} install={install} check={check} host={host} />}
            data-update-status={state.status}
          />
          <ReleaseNotes state={state} />
          {state.platform === 'mac' && state.release ? (
            <SettingsRow title={copy.firstOpen} description={macFirstOpenNote()} />
          ) : null}
        </SettingsSection>
        <div className="flex min-w-0 flex-col gap-6">
          {state.mode ? (
            <SettingsSection title={host ? copy.hostModeTitle(host) : copy.modeTitle} data-update-modes>
              <SettingsRow
                title={copy.modeRow}
                control={
                  <RadioGroup
                    aria-label={host ? copy.hostModeTitle(host) : copy.modeTitle}
                    className="flex flex-col gap-2"
                    value={state.mode}
                    disabled={acting}
                    onValueChange={(next) => {
                      const mode = next as UpdateMode
                      if (mode === state.mode) return
                      if (host) setPendingMode(mode)
                      else setMode(mode)
                    }}
                  >
                    {(['auto', 'download', 'check'] as const).map((mode) => (
                      <Label key={mode} className="flex items-center gap-2 font-normal text-sm" data-update-mode={mode}>
                        <Radio value={mode} />
                        {copy.modes[mode]}
                      </Label>
                    ))}
                  </RadioGroup>
                }
              />
              {host ? (
                <RemoteConfirm
                  open={pendingMode !== null}
                  title={copy.hostModeConfirm(host)}
                  description={pendingMode ? copy.modes[pendingMode] : ''}
                  action={copy.change}
                  onClose={() => setPendingMode(null)}
                  onConfirm={() => {
                    if (pendingMode) setMode(pendingMode)
                  }}
                />
              ) : null}
            </SettingsSection>
          ) : null}
          {state.maintenance ? (
            <MaintenanceSection
              maintenance={state.maintenance}
              host={auto && onHost ? null : host}
              auto={auto}
              locked={auto && !onHost}
              acting={acting}
              onChange={setMaintenance}
            />
          ) : null}
          <SettingsSection title={copy.checks} className="min-w-0">
            <SettingsRow
              title={copy.lastSuccessRow}
              control={
                <span className="text-muted-foreground text-sm" data-update-last-success>
                  {state.check.lastSuccessAt ? formatRelative(state.check.lastSuccessAt) : copy.neverChecked}
                </span>
              }
            />
            {failure ? (
              <SettingsRow
                title={copy.failureRow}
                control={
                  <span className="text-destructive-foreground text-sm" data-update-failure={failure.kind}>
                    {failureLabel(failure)}
                  </span>
                }
              />
            ) : null}
            {next ? (
              <SettingsRow
                title={next.blocked ? copy.blockedRow : copy.nextCheckRow}
                control={
                  <span className="text-muted-foreground text-sm" data-update-next={next.blocked ? 'blocked' : 'auto'}>
                    {nextCheckText(next)}
                  </span>
                }
              />
            ) : null}
            {state.channel ? (
              <SettingsRow
                title={copy.channelRow}
                control={
                  <span className="break-all font-mono text-muted-foreground text-xs" data-update-channel>
                    {state.channel}
                  </span>
                }
              />
            ) : (
              <SettingsRow
                title={copy.releasesRow}
                control={
                  <Button
                    variant="outline"
                    size="sm"
                    render={<a href={state.check.releasesPage} target="_blank" rel="noreferrer" />}
                    data-update-manual
                  >
                    {copy.manualDownload}
                    <ExternalLink aria-hidden="true" className="opacity-60" />
                  </Button>
                }
              />
            )}
          </SettingsSection>
        </div>
      </div>
    </div>
  )
}
