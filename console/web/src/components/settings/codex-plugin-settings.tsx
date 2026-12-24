import type { CodexPluginState } from '@dfs/contracts/desktop'
import { ErrorText } from '@dfs/ui/components/error-text'
import { Badge } from '@dfs/ui/components/ui/badge'
import { Button } from '@dfs/ui/components/ui/button'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { Switch } from '@dfs/ui/components/ui/switch'
import { ExternalLink, Plug, RotateCw } from 'lucide-react'
import { type CodexPluginView, installButton, releaseOf, useCodexPlugin } from '@/lib/codex-plugin'
import { Link } from '@/lib/router'
import { settingsPath } from '@/lib/settings-sections'
import { codexPluginSettingsCopy } from '../../copy/components/settings/codex-plugin-settings'
import { useCopy } from '../../lib/language'
import { SettingsRow, SettingsSection } from './settings-layout'
import { SoftButton } from './soft-button'

const DOWNLOAD_URL = 'https://chatgpt.com/download'

const BADGES: Partial<Record<CodexPluginState, 'success' | 'warning' | 'error'>> = {
  connected: 'success',
  outdated: 'warning',
  reopen: 'warning',
  elsewhere: 'warning',
  unavailable: 'error',
}

function hintOf(state: CodexPluginState, copy: { hints: Partial<Record<CodexPluginState, string>> }) {
  return copy.hints[state] ?? null
}

function PluginButtons({ plugin }: { plugin: CodexPluginView }) {
  const copy = useCopy(codexPluginSettingsCopy)
  const { status, acting, change } = plugin
  const button = status && installButton(status)
  const installed = status && status.version !== null && status.state !== 'elsewhere'
  if (!button && !installed) return null
  return (
    <>
      {installed ? (
        <SoftButton
          variant="ghost"
          size="sm"
          busy={acting === 'remove'}
          inactive={acting === 'install'}
          onClick={() => change('remove')}
          data-codex-change="remove"
        >
          {copy.remove}
        </SoftButton>
      ) : null}
      {button ? (
        <SoftButton
          variant="outline"
          size="sm"
          busy={acting === 'install'}
          inactive={acting === 'remove'}
          onClick={() => change('install')}
          data-codex-change="install"
          data-codex-button={button}
        >
          {copy.actions[button]}
        </SoftButton>
      ) : null}
    </>
  )
}

function DownloadLink() {
  const copy = useCopy(codexPluginSettingsCopy)
  return (
    <a
      href={DOWNLOAD_URL}
      target="_blank"
      rel="noreferrer"
      className="inline-flex items-center gap-1 text-foreground text-sm underline-offset-2 hover:underline"
    >
      {copy.download}
      <ExternalLink className="size-3" aria-hidden="true" />
    </a>
  )
}

export function CodexPluginSettingsPanel() {
  const copy = useCopy(codexPluginSettingsCopy)
  const plugin = useCodexPlugin()
  const { status, error, acting, refresh, change } = plugin
  if (!status)
    return (
      <div className="flex items-center gap-2 text-muted-foreground text-sm" data-codex-plugin="loading">
        {error ? (
          <>
            <ErrorText text={error} />
            <Button variant="outline" size="sm" onClick={refresh}>
              {copy.recheck}
            </Button>
          </>
        ) : (
          <>
            <Spinner aria-hidden="true" className="size-3.5" />
            {copy.checking}
          </>
        )}
      </div>
    )
  const { state, codex } = status
  const hint = hintOf(state, copy)
  const problem = error ?? status.problem
  return (
    <div className="flex flex-col gap-6" data-codex-plugin={state}>
      <SettingsSection
        title={copy.title}
        headerAction={
          <SoftButton variant="ghost" size="sm" onClick={refresh} busy={acting === 'status'}>
            {acting === 'status' ? null : <RotateCw aria-hidden="true" />}
            {copy.recheck}
          </SoftButton>
        }
      >
        <SettingsRow
          title={copy.codex}
          description={codex ? copy.from[codex.from] : state === 'no-codex' ? copy.noCodex : undefined}
          control={
            codex ? (
              <span className="font-mono text-muted-foreground text-xs">{codex.version}</span>
            ) : state === 'no-codex' ? (
              <DownloadLink />
            ) : undefined
          }
        />
        {state === 'no-codex' ? null : (
          <SettingsRow
            title={
              <span className="inline-flex flex-wrap items-center gap-2">
                {copy.plugin}
                <Badge variant={BADGES[state] ?? 'secondary'} role="status">
                  {copy.states[state]}
                </Badge>
                {status.version ? (
                  <span className="font-mono font-normal text-muted-foreground text-xs">
                    {releaseOf(status.version)}
                  </span>
                ) : null}
              </span>
            }
            description={hint}
            status={problem ? <ErrorText text={problem} /> : undefined}
            control={<PluginButtons plugin={plugin} />}
          />
        )}
      </SettingsSection>
      <SettingsSection title={copy.service}>
        <SettingsRow
          title={copy.services[status.service]}
          description={status.autostart ? copy.autostart : undefined}
          control={
            <Link to={settingsPath('local-service')} className="text-foreground text-sm hover:underline">
              {copy.manageService}
            </Link>
          }
        />
        <SettingsRow
          inline
          title={copy.background}
          description={copy.backgroundHint}
          control={
            <span data-codex-change={status.background ? 'background-off' : 'background-on'}>
              <Switch
                checked={status.background}
                disabled={acting !== null && acting !== 'status'}
                aria-label={copy.background}
                onCheckedChange={(on) => change(on ? 'background-on' : 'background-off')}
              />
            </span>
          }
        />
      </SettingsSection>
    </div>
  )
}

export function CodexPluginOnboardingRow() {
  const copy = useCopy(codexPluginSettingsCopy)
  const plugin = useCodexPlugin()
  const { available, status, error } = plugin
  if (!available) return null
  const hint = status && hintOf(status.state, copy)
  const problem = error ?? status?.problem
  return (
    <div className="flex gap-3 py-3" data-codex-onboarding={status?.state ?? 'loading'}>
      <div className="pt-1.5">
        <Plug className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      </div>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex min-h-7 flex-wrap items-center justify-between gap-2">
          <h3 className="flex flex-wrap items-center gap-2 font-medium text-sm">
            {copy.title}
            {status && status.state !== 'not-installed' ? (
              <Badge variant={BADGES[status.state] ?? 'secondary'} role="status">
                {copy.states[status.state]}
              </Badge>
            ) : null}
          </h3>
          <div className="flex items-center gap-2">
            {status ? status.state === 'no-codex' ? <DownloadLink /> : <PluginButtons plugin={plugin} /> : <Spinner />}
          </div>
        </div>
        <p className="text-foreground/75 text-sm">{hint ?? copy.intro}</p>
        {status?.state === 'not-installed' || status?.state === 'no-codex' ? (
          <p className="text-muted-foreground text-xs">{copy.skip}</p>
        ) : null}
        {problem ? <ErrorText text={problem} /> : null}
      </div>
    </div>
  )
}
