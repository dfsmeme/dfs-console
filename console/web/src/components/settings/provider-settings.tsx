import { ErrorText } from '@dfs/ui/components/error-text'
import { Button } from '@dfs/ui/components/ui/button'
import { cn } from '@dfs/ui/lib/utils'
import { ProviderIcon } from '@/components/chat/provider-icons'
import { useCachedProjectList } from '@/lib/projects'
import {
  codexSignInLabel,
  PROVIDER_NAMES,
  providerForSession,
  providerPreferences,
  useProviders,
} from '@/lib/providers'
import { navigate } from '@/lib/router'
import { saveSetting } from '@/lib/settings'
import { settingsPath } from '@/lib/settings-sections'
import {
  PROVIDERS_SECTION,
  type ProviderId,
  type ProviderStatus,
  providerSettingKey,
  type SettingInfo,
  type SettingsSnapshot,
} from '../../../../shared/api'
import { tildePath } from '../../../../shared/home-path'
import { manageAgentsCopy } from '../../copy/components/settings/manage-agents'
import { providerSettingsCopy } from '../../copy/components/settings/provider-settings'
import { useCopy } from '../../lib/language'
import { AccentColorPicker } from './accent-color-picker'
import { EnabledSwitch, RemoveAgent, StatusDot, useActionError } from './agent-controls'
import { ClaudeAuthSection } from './claude-auth-settings'
import { CodexAccountSection } from './codex-account'
import { ProviderEnvironmentRow } from './provider-environment'
import { ProviderModelsSection } from './provider-models'
import { agentState, neverSignedIn, providerVersionLabel } from './provider-status'
import { ProviderRefreshActions, VersionAdvisory } from './provider-updates'
import { RedactedText } from './redacted-text'
import { SettingFieldRow } from './setting-field'
import { SettingsRow, SettingsSection } from './settings-layout'

function StatusContent({ status, enabled }: { status: ProviderStatus | undefined; enabled: boolean }) {
  const copy = useCopy(providerSettingsCopy)

  const home = useCachedProjectList()?.home ?? null
  const executable = status?.executable ? tildePath(status.executable, home) : null
  const { headline, detail } = agentState(status, enabled)
  const reason = neverSignedIn(status) ? null : detail
  const email = enabled && status?.enabled && status.loggedIn && !status.preparing ? status.account?.email : null
  const plan = status?.account?.plan
  const update = status?.update
  return (
    <>
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-1.5">
        {email ? (
          <>
            <span className="min-w-0 max-w-full">
              <StatusDot status={status} enabled={enabled} />
              {copy.signedInAs}{' '}
              <RedactedText
                key={email}
                value={email}
                label={copy.toggleEmail}
                className="max-w-full truncate aria-pressed:whitespace-normal aria-pressed:break-all aria-pressed:text-start"
              />
            </span>
            {plan ? <span>· {plan}</span> : null}
            {reason ? (
              <span className="min-w-0 [overflow-wrap:anywhere]">
                · <ErrorText text={reason} />
              </span>
            ) : null}
          </>
        ) : (
          <span className="min-w-0 [overflow-wrap:anywhere]">
            <StatusDot status={status} enabled={enabled} />
            <ErrorText text={reason ?? headline} />
          </span>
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

function SaveError({ error }: { error: string | null }) {
  if (!error) return null
  return (
    <p role="alert" className="text-destructive-foreground">
      <ErrorText text={error} />
    </p>
  )
}

function settingOf(snapshot: SettingsSnapshot, id: ProviderId, name: Parameters<typeof providerSettingKey>[1]) {
  return snapshot.settings.find((setting) => setting.key === providerSettingKey(id, name)) as SettingInfo | undefined
}

export function ProviderSettingsPanel({
  provider: id,
  snapshot,
}: {
  provider: ProviderId
  snapshot: SettingsSnapshot
}) {
  const copy = useCopy(providerSettingsCopy)
  const manageCopy = useCopy(manageAgentsCopy)

  const { response, error } = useProviders()
  const provider = response?.providers.find((candidate) => candidate.id === id)
  const status = provider && providerForSession(provider)
  const preferences = providerPreferences(snapshot, id)
  const [switchError, setSwitchError] = useActionError()
  const [accentError, setAccentError] = useActionError()
  const [removeError, setRemoveError] = useActionError()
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
        <p role="alert" className="px-4 text-destructive-foreground text-sm">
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
          inline
          status={
            <>
              <StatusContent status={status} enabled={preferences.enabled} />
              <SaveError error={switchError} />
            </>
          }
          control={<EnabledSwitch id={id} enabled={preferences.enabled} onError={setSwitchError} />}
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
        <ProviderEnvironmentRow key={id} settingKey={providerSettingKey(id, 'environment')} setting={environment} />
      </SettingsSection>
      <SettingsSection title={copy.model}>
        <div className="px-4 py-4">
          <ProviderModelsSection key={id} provider={id} reported={status?.models ?? []} preferences={preferences} />
        </div>
      </SettingsSection>
      <SettingsSection title={copy.manage}>
        <SettingsRow
          title={copy.accent}
          inline
          status={accentError ? <SaveError error={accentError} /> : null}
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
        <SettingsRow
          title={copy.removeAgent}
          inline
          status={removeError ? <SaveError error={removeError} /> : null}
          control={
            <RemoveAgent
              id={id}
              onError={setRemoveError}
              onRemoved={() => navigate(settingsPath(PROVIDERS_SECTION), { replace: true })}
              trigger={<Button variant="outline">{manageCopy.removeOpen}</Button>}
            />
          }
        />
      </SettingsSection>
    </>
  )
}
