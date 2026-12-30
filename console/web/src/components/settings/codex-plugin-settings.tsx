import type { CodexPluginState, CodexPluginStatus } from '@dfs/contracts/desktop'
import { ErrorText } from '@dfs/ui/components/error-text'
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from '@dfs/ui/components/ui/alert-dialog'
import { Badge } from '@dfs/ui/components/ui/badge'
import { Button } from '@dfs/ui/components/ui/button'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { Switch } from '@dfs/ui/components/ui/switch'
import { ExternalLink, Plug, RotateCw } from 'lucide-react'
import { useState } from 'react'
import { type CodexPluginView, installButton, needsConfirm, useCodexPlugin, versionsOf } from '@/lib/codex-plugin'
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
  newer: 'warning',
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
  const [confirming, setConfirming] = useState<'replace' | 'switch' | null>(null)
  const [asked, setAsked] = useState<'replace' | 'switch'>('replace')
  const button = status && installButton(status)
  const installed = status && status.version !== null && status.state !== 'elsewhere'
  if (!button && !installed) return null
  return (
    <>
      {button ? (
        <SoftButton
          variant="outline"
          size="sm"
          busy={acting === 'install' || acting === 'replace'}
          inactive={acting !== null && acting !== 'status'}
          onClick={() => {
            if (button !== 'replace' && button !== 'switch') return change('install')
            setAsked(button)
            setConfirming(button)
          }}
          data-codex-change={needsConfirm(button) ? undefined : 'install'}
          data-codex-button={button}
        >
          {copy.actions[button]}
        </SoftButton>
      ) : null}
      {installed ? (
        <SoftButton
          variant="ghost"
          size="sm"
          busy={acting === 'remove'}
          inactive={acting !== null && acting !== 'status'}
          onClick={() => change('remove')}
          data-codex-change="remove"
        >
          {copy.remove}
        </SoftButton>
      ) : null}
      <AlertDialog open={confirming !== null} onOpenChange={(open) => (open ? null : setConfirming(null))}>
        <AlertDialogPopup data-codex-confirm={asked}>
          <AlertDialogHeader>
            <AlertDialogTitle>{copy.confirm[asked]}</AlertDialogTitle>
            <AlertDialogDescription>
              {copy.confirm.body}
              {status?.edited.length ? copy.confirm.backup : null}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose render={<Button variant="ghost" />}>{copy.confirm.cancel}</AlertDialogClose>
            <Button
              onClick={() => {
                setConfirming(null)
                change('replace')
              }}
              data-codex-change="replace"
            >
              {asked === 'switch' || !status?.edited.length ? copy.confirm.switchButton : copy.confirm.replaceButton}
            </Button>
          </AlertDialogFooter>
        </AlertDialogPopup>
      </AlertDialog>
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

function RecheckPlugin({ plugin }: { plugin: CodexPluginView }) {
  const copy = useCopy(codexPluginSettingsCopy)
  const { acting, refresh } = plugin
  return (
    <SoftButton variant="outline" size="sm" onClick={refresh} busy={acting === 'status'} inactive={acting !== null}>
      {acting === 'status' ? null : <RotateCw aria-hidden="true" />}
      {copy.recheck}
    </SoftButton>
  )
}

function PluginProblem({ message }: { message: string }) {
  return (
    <div role="alert" className="wrap-anywhere text-destructive-foreground">
      <ErrorText text={message} />
    </div>
  )
}

function PluginNotes({ status, problem }: { status: CodexPluginStatus | null; problem: string | null | undefined }) {
  const copy = useCopy(codexPluginSettingsCopy)
  return (
    <>
      {problem ? <PluginProblem message={problem} /> : null}
      {status?.edited.length ? (
        <div className="space-y-1" data-codex-edited>
          <p>{copy.edited}</p>
          <ul className="wrap-anywhere font-mono text-xs">
            {status.edited.map((file) => (
              <li key={file}>{file}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {status?.backup ? <p className="wrap-anywhere">{copy.backup(status.backup)}</p> : null}
    </>
  )
}

function PluginVersion({ status }: { status: CodexPluginStatus }) {
  const copy = useCopy(codexPluginSettingsCopy)
  const { current, next } = versionsOf(status)
  if (!current) return null
  return (
    <span className="wrap-anywhere font-normal text-muted-foreground text-xs">
      <span className="font-mono">{current}</span>
      {next ? ` · ${status.state === 'outdated' ? copy.versionTo(next) : copy.versionHere(next)}` : null}
    </span>
  )
}

export function CodexPluginSettingsPanel() {
  const copy = useCopy(codexPluginSettingsCopy)
  const plugin = useCodexPlugin()
  const { status, error, acting, change } = plugin
  if (!status)
    return (
      <div className="flex flex-col gap-6" data-codex-plugin={error ? 'error' : 'loading'}>
        <SettingsSection title={copy.title} headerAction={<RecheckPlugin plugin={plugin} />}>
          <div className="flex items-center gap-2 px-4 py-4 text-muted-foreground text-sm">
            {error ? (
              <PluginProblem message={error} />
            ) : (
              <>
                <Spinner aria-hidden="true" className="size-3.5" />
                {copy.checking}
              </>
            )}
          </div>
        </SettingsSection>
      </div>
    )
  const { state, codex } = status
  const hint = hintOf(state, copy)
  const problem = error ?? status.problem
  const noted = Boolean(problem || status.edited.length || status.backup)
  return (
    <div className="flex flex-col gap-6" data-codex-plugin={state}>
      <SettingsSection title={copy.title} headerAction={<RecheckPlugin plugin={plugin} />}>
        <SettingsRow
          inline={Boolean(codex)}
          title={copy.codex}
          status={state === 'no-codex' && problem ? <PluginProblem message={problem} /> : null}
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
                <PluginVersion status={status} />
              </span>
            }
            description={hint ?? (state === 'not-installed' ? copy.intro : null)}
            status={noted ? <PluginNotes status={status} problem={problem} /> : undefined}
            control={<PluginButtons plugin={plugin} />}
          />
        )}
      </SettingsSection>
      <SettingsSection title={copy.service}>
        <SettingsRow
          inline
          title={copy.services[status.service]}
          description={status.autostart ? copy.autostart : undefined}
          control={
            <Link to={settingsPath('local-service')} className="text-foreground text-sm underline underline-offset-4">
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
    <div className="flex gap-3 py-3" data-codex-onboarding={status?.state ?? (error ? 'error' : 'loading')}>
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
          <div className="flex flex-wrap items-center gap-2">
            {error || status?.state === 'unavailable' ? <RecheckPlugin plugin={plugin} /> : null}
            {status ? (
              status.state === 'no-codex' ? (
                <DownloadLink />
              ) : (
                <PluginButtons plugin={plugin} />
              )
            ) : error ? null : (
              <Spinner />
            )}
          </div>
        </div>
        <p className="text-foreground/75 text-sm">{hint ?? copy.intro}</p>
        {status?.state === 'not-installed' || status?.state === 'no-codex' ? (
          <p className="text-muted-foreground text-xs">{copy.skip}</p>
        ) : null}
        <div className="text-muted-foreground text-sm">
          <PluginNotes status={status} problem={problem} />
        </div>
      </div>
    </div>
  )
}
