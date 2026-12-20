import { ErrorText } from '@dfs/ui/components/error-text'
import { Label } from '@dfs/ui/components/ui/label'
import { Switch } from '@dfs/ui/components/ui/switch'
import { cn } from '@dfs/ui/lib/utils'
import { useId, useState } from 'react'
import { ProviderIcon } from '@/components/chat/provider-icons'
import { useCachedProjectList } from '@/lib/projects'
import {
  codexSignInLabel,
  PROVIDER_NAMES,
  providerForSession,
  providerPreferences,
  useProviders,
} from '@/lib/providers'
import { reloadSettings, saveSetting } from '@/lib/settings'
import {
  type ProviderEnvironmentVariable,
  type ProviderId,
  type ProviderStatus,
  providerSettingKey,
  type SettingInfo,
  type SettingsSnapshot,
} from '../../../../shared/api'
import { tildePath } from '../../../../shared/home-path'
import { providerSettingsCopy } from '../../copy/components/settings/provider-settings'
import { useCopy } from '../../lib/language'
import { AccentColorPicker } from './accent-color-picker'
import { ClaudeAuthSection } from './claude-auth-settings'
import { CodexAccountSection } from './codex-account'
import { ProviderEnvironmentRow } from './provider-environment'
import { ProviderModelsSection } from './provider-models'
import { PROVIDER_STATUS_DOTS, providerStatusKey, providerSummary, providerVersionLabel } from './provider-status'
import { ProviderRefreshActions, VersionAdvisory } from './provider-updates'
import { RedactedText } from './redacted-text'
import { SettingFieldRow } from './setting-field'
import { SettingsRow, SettingsSection } from './settings-layout'

function StatusDot({ status }: { status: ProviderStatus | undefined }) {
  const key = providerStatusKey(status)
  if (key !== 'warning' && key !== 'error') return null
  return <span className={cn('size-1.5 shrink-0 rounded-full', PROVIDER_STATUS_DOTS[key])} aria-hidden="true" />
}

function StatusContent({ status, enabled }: { status: ProviderStatus | undefined; enabled: boolean }) {
  const copy = useCopy(providerSettingsCopy)

  const home = useCachedProjectList()?.home ?? null
  const executable = status?.executable ? tildePath(status.executable, home) : null
  const summary = enabled ? providerSummary(status) : { headline: copy.turnedOff, detail: null }
  const key = enabled ? providerStatusKey(status) : 'disabled'
  const attention = key === 'warning' || key === 'error'
  const email = enabled && status?.loggedIn && !status.preparing ? status.account?.email : null
  const plan = status?.account?.plan
  const update = status?.update
  return (
    <>
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-1.5">
        {email ? (
          <>
            {attention ? <StatusDot status={status} /> : null}
            <span className="min-w-0 max-w-full">
              {copy.signedInAs}{' '}
              <RedactedText
                key={email}
                value={email}
                label={copy.toggleEmail}
                className="max-w-full truncate aria-pressed:whitespace-normal aria-pressed:break-all aria-pressed:text-start"
              />
            </span>
            {plan ? <span>· {plan}</span> : null}
            {attention && summary.detail ? (
              <span className="min-w-0 [overflow-wrap:anywhere]">
                · <ErrorText text={summary.detail} />
              </span>
            ) : null}
          </>
        ) : (
          <>
            <StatusDot status={enabled ? status : undefined} />
            <span>{summary.headline}</span>
            {summary.detail ? (
              <span className="min-w-0 [overflow-wrap:anywhere]">
                · <ErrorText text={summary.detail} />
              </span>
            ) : null}
          </>
        )}
      </div>
      {executable ? (
        <p className="min-w-0 truncate font-mono text-[11px] text-muted-foreground/80" title={executable}>
          {executable}
        </p>
      ) : null}
      {update && (update.status === 'succeeded' || update.status === 'unchanged') ? (
        <p
          aria-live="polite"
          className={cn('text-xs leading-snug', update.status === 'unchanged' && 'text-warning-foreground')}
        >
          {update.message}
        </p>
      ) : null}
    </>
  )
}

function settingOf(snapshot: SettingsSnapshot, id: ProviderId, name: Parameters<typeof providerSettingKey>[1]) {
  return snapshot.settings.find((setting) => setting.key === providerSettingKey(id, name)) as SettingInfo | undefined
}

export function EnabledSwitch({ id, enabled }: { id: ProviderId; enabled: boolean }) {
  const copy = useCopy(providerSettingsCopy)

  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const controlId = useId()
  return (
    <span className="flex flex-col items-end gap-1">
      <span className="flex items-center gap-2 text-sm">
        <Label
          htmlFor={controlId}
          className={cn('cursor-pointer font-normal', enabled ? 'text-foreground' : 'text-muted-foreground')}
        >
          {copy.enable}
        </Label>
        <Switch
          id={controlId}
          checked={enabled}
          disabled={saving}
          onCheckedChange={(checked) => {
            setError(null)
            setSaving(true)
            saveSetting(providerSettingKey(id, 'enabled'), Boolean(checked))
              .catch((caught: Error) => {
                setError(caught.message)
                reloadSettings()
              })
              .finally(() => setSaving(false))
          }}
          aria-label={copy.enableName(PROVIDER_NAMES[id])}
        />
      </span>
      {error ? (
        <span className="text-destructive-foreground text-xs">
          <ErrorText text={error} />
        </span>
      ) : null}
    </span>
  )
}

export function ProviderSettingsPanel({
  provider: id,
  snapshot,
}: {
  provider: ProviderId
  snapshot: SettingsSnapshot
}) {
  const copy = useCopy(providerSettingsCopy)

  const { response, error } = useProviders()
  const provider = response?.providers.find((candidate) => candidate.id === id)
  const status = provider && providerForSession(provider)
  const preferences = providerPreferences(snapshot, id)
  const [accentError, setAccentError] = useState<string | null>(null)
  const version = providerVersionLabel(status?.version)
  const source = preferences.enabled ? codexSignInLabel(status) : null
  const runtime = (
    id === 'claude'
      ? (['binaryPath', 'homePath', 'autoCompactWindow', 'updateChannel', 'launchArgs'] as const)
      : (['binaryPath', 'homePath', 'launchArgs'] as const)
  )
    .filter((name) => !status?.codexTestLogin || name === 'binaryPath')
    .map((name) => settingOf(snapshot, id, name))
    .filter((setting): setting is SettingInfo => Boolean(setting))
  const environment = settingOf(snapshot, id, 'environment')
  return (
    <>
      {error ? (
        <p className="text-destructive-foreground text-xs">
          <ErrorText text={error} />
        </p>
      ) : null}
      <SettingsSection title={copy.status} data-provider={id} headerAction={<ProviderRefreshActions />}>
        <SettingsRow
          data-provider-status={id}
          className={cn(!preferences.enabled && '[&_h3]:opacity-60')}
          title={
            <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
              <ProviderIcon provider={id} accentColor={preferences.accentColor} className="size-4 text-foreground/80" />
              <span className="font-semibold text-foreground">{PROVIDER_NAMES[id]}</span>
              {version ? <code className="text-muted-foreground text-xs">{version}</code> : null}
              {source ? <span className="font-normal text-muted-foreground text-xs">{source}</span> : null}
              {status ? <VersionAdvisory status={status} /> : null}
            </span>
          }
          status={<StatusContent status={status} enabled={preferences.enabled} />}
          control={<EnabledSwitch id={id} enabled={preferences.enabled} />}
        />
        <SettingsRow
          title={copy.accent}
          status={
            accentError ? (
              <p className="text-destructive-foreground">
                <ErrorText text={accentError} />
              </p>
            ) : null
          }
          control={
            <AccentColorPicker
              name={PROVIDER_NAMES[id]}
              value={preferences.accentColor}
              onCommit={(value) => {
                setAccentError(null)
                saveSetting(providerSettingKey(id, 'accentColor'), value).catch((caught: Error) =>
                  setAccentError(caught.message),
                )
              }}
            />
          }
        />
      </SettingsSection>
      {id === 'codex' ? (
        <CodexAccountSection
          auth={status?.codexAuth}
          local={snapshot.canSelectCodexLocal ? status?.codexLocal : undefined}
        />
      ) : null}
      {id === 'claude' ? <ClaudeAuthSection snapshot={snapshot} /> : null}
      <SettingsSection title={copy.runSettings}>
        {runtime.map((setting) => (
          <SettingFieldRow key={setting.key} setting={setting} />
        ))}
        <ProviderEnvironmentRow
          key={id}
          settingKey={providerSettingKey(id, 'environment')}
          stored={(environment?.value ?? []) as unknown as ProviderEnvironmentVariable[]}
        />
      </SettingsSection>
      <SettingsSection title={copy.model}>
        <div className="px-4 py-4">
          <ProviderModelsSection key={id} provider={id} reported={status?.models ?? []} preferences={preferences} />
        </div>
      </SettingsSection>
    </>
  )
}
