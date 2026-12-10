import { copyOf } from '@dfs/contracts'
import { macFirstOpenNote } from '@dfs/contracts/desktop'
import { Download, ExternalLink, RotateCw } from 'lucide-react'
import { ErrorText } from '@/components/error-text'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { formatDate, formatRelative } from '@/lib/format'
import { updateBusy, updateHeadline, updatePercent, useUpdates } from '@/lib/updates'
import type { UpdateState } from '../../../../shared/api'
import { updateSettingsCopy } from '../../copy/components/settings/update-settings'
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
  if (state.install === 'restart') return copyOf(updateSettingsCopy).autoNote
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
  const checked = state.checkedAt ? copy.lastChecked(formatRelative(state.checkedAt)) : copy.neverChecked
  return (
    <>
      <p className="break-keep wrap-break-word text-muted-foreground text-sm leading-relaxed" data-update-summary>
        {copy.currentPrefix}
        {state.current}
        {copy.sep}
        {checked}
        {copy.privacy}
      </p>
      <SettingsSection
        title={copy.newVersion}
        headerAction={
          <Button variant="outline" size="sm" onClick={check} disabled={acting || updateBusy(state)} data-update-check>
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
            ) : state.error || error ? (
              <span className="text-destructive-foreground">
                <ErrorText text={state.error ?? error ?? ''} />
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
    </>
  )
}
