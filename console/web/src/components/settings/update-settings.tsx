import { copyOf } from '@dfs/contracts'
import { macFirstOpenNote } from '@dfs/contracts/desktop'
import { ErrorText } from '@dfs/ui/components/error-text'
import { Alert, AlertTitle } from '@dfs/ui/components/ui/alert'
import { Button } from '@dfs/ui/components/ui/button'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { Download, ExternalLink, RotateCw, TriangleAlert } from 'lucide-react'
import { formatDate, formatRelative } from '@/lib/format'
import {
  failureLabel,
  nextCheckOf,
  nextCheckText,
  updateBusy,
  updateHeadline,
  updatePercent,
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

function UpdateAction({ state, acting, install }: { state: UpdateState; acting: boolean; install: () => void }) {
  const copy = useCopy(updateSettingsCopy)

  if (state.status === 'ready') {
    return (
      <Button onClick={install} disabled={acting} data-update-install>
        {acting ? <Spinner aria-hidden="true" /> : <RotateCw aria-hidden="true" />}
        {copy.restartUpdate}
      </Button>
    )
  }
  if (state.release && state.install === 'download' && (state.status === 'available' || state.status === 'error')) {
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

function describeInstall(state: UpdateState) {
  if (state.install === 'restart' || !state.release) return undefined
  if (state.platform === 'mac') return copyOf(updateSettingsCopy).macNote
  return copyOf(updateSettingsCopy).debNote
}

export function UpdateSettingsPanel() {
  const copy = useCopy(updateSettingsCopy)

  const { state, loaded, error, acting, check, install } = useUpdates()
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
        {error ? <ErrorText text={error} /> : copy.releaseOnly}
      </p>
    )
  }
  const failure = state.check.failure
  const next = nextCheckOf(state)
  const problem = state.error ?? error
  return (
    <div className="@container flex flex-col gap-6" data-update-panel>
      {state.check.attention === 'failing' ? (
        <Alert variant="warning" data-update-attention={state.check.attention}>
          <TriangleAlert aria-hidden="true" />
          <AlertTitle>{copyOf(updatesCopy).failing}</AlertTitle>
        </Alert>
      ) : null}
      <p className="break-keep wrap-break-word text-muted-foreground text-sm leading-relaxed" data-update-summary>
        {copy.currentPrefix}
        {state.current}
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
            control={<UpdateAction state={state} acting={acting} install={install} />}
            data-update-status={state.status}
          />
          <ReleaseNotes state={state} />
          {state.platform === 'mac' && state.release ? (
            <SettingsRow title={copy.firstOpen} description={macFirstOpenNote()} />
          ) : null}
        </SettingsSection>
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
        </SettingsSection>
      </div>
    </div>
  )
}
