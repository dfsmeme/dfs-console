import { localized } from '@dfs/contracts'
import { ErrorText } from '@dfs/ui/components/error-text'
import { Button } from '@dfs/ui/components/ui/button'
import { cn } from '@dfs/ui/lib/utils'
import { XIcon } from 'lucide-react'
import { useState } from 'react'
import { saveSetting } from '@/lib/settings'
import {
  type ProviderEnvironmentVariable,
  providerSettingKey,
  type SettingInfo,
  type SettingJson,
  type SettingsSnapshot,
} from '../../../../shared/api'
import {
  CLAUDE_CREDENTIAL_FIELDS,
  type ClaudeAuthMode,
  type ClaudeCredentialField,
} from '../../../../shared/claude-auth'
import { claudeAuthSettingsCopy } from '../../copy/components/settings/claude-auth-settings'
import { useCopy } from '../../lib/language'
import { DraftInput } from './draft-input'
import { SettingFieldRow } from './setting-field'
import { SettingsRow, SettingsSection } from './settings-layout'

const MODE_KEY = providerSettingKey('claude', 'authMode')
const CREDENTIALS_KEY = providerSettingKey('claude', 'credentials')

function withCredential(
  stored: readonly ProviderEnvironmentVariable[],
  field: ClaudeCredentialField,
  value: string,
): ProviderEnvironmentVariable[] {
  const others = stored
    .filter((entry) => entry.name !== field.name)
    .map((entry) => (entry.sensitive ? { name: entry.name, sensitive: true } : entry))
  return value ? [...others, { name: field.name, sensitive: field.sensitive, value }] : others
}

function CredentialRow({
  field,
  stored,
  disabled,
}: {
  field: ClaudeCredentialField
  stored: readonly ProviderEnvironmentVariable[]
  disabled: boolean
}) {
  const copy = useCopy(claudeAuthSettingsCopy)

  const [error, setError] = useState<string | null>(null)
  const entry = stored.find((candidate) => candidate.name === field.name)
  const saved = field.sensitive && Boolean(entry)
  const save = (value: string) => {
    setError(null)
    saveSetting(CREDENTIALS_KEY, withCredential(stored, field, value.trim()) as unknown as SettingJson).catch(
      (caught: Error) => setError(caught.message),
    )
  }
  return (
    <SettingsRow
      data-claude-credential={field.name}
      title={localized(field.required ? field.label : copy.optional(localized(field.label)))}
      description={<code className="font-mono">{field.name}</code>}
      status={
        error ? (
          <p role="alert" className="text-destructive-foreground">
            <ErrorText text={error} />
          </p>
        ) : null
      }
      control={
        <div className="flex w-full min-w-0 items-center gap-1.5 @min-[32rem]/settings-row:w-72">
          <DraftInput
            type={field.sensitive ? 'password' : 'text'}
            autoComplete="off"
            spellCheck={false}
            className={cn(
              'min-w-0 flex-1 font-mono text-xs sm:text-xs',
              saved && '[&_input]:placeholder:text-success-foreground',
            )}
            value={field.sensitive ? '' : (entry?.value ?? '')}
            onCommit={(value) => {
              if (field.sensitive && !value.trim()) return
              save(value)
            }}
            disabled={disabled}
            placeholder={localized(saved ? copy.savedReplace : field.placeholder)}
            aria-label={localized(field.label)}
          />
          {saved ? (
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="shrink-0 text-muted-foreground hover:text-destructive-foreground"
              disabled={disabled}
              onClick={() => save('')}
              aria-label={copy.deleteSaved(localized(field.label))}
              title={copy.deleteSaved(localized(field.label))}
            >
              <XIcon />
            </Button>
          ) : null}
        </div>
      }
    />
  )
}

export function ClaudeAuthSection({ snapshot }: { snapshot: SettingsSnapshot }) {
  const copy = useCopy(claudeAuthSettingsCopy)

  const mode = snapshot.settings.find((setting) => setting.key === MODE_KEY) as SettingInfo | undefined
  const credentials = snapshot.settings.find((setting) => setting.key === CREDENTIALS_KEY) as SettingInfo | undefined
  if (!mode) return null
  const current = mode.value as ClaudeAuthMode
  const fields = current === 'login' ? [] : (CLAUDE_CREDENTIAL_FIELDS[current] ?? [])
  const stored = (credentials?.value ?? []) as unknown as ProviderEnvironmentVariable[]
  return (
    <SettingsSection title={copy.signIn} data-claude-auth={current}>
      <SettingFieldRow setting={mode} />
      {fields.map((field) => (
        <CredentialRow key={field.name} field={field} stored={stored} disabled={credentials?.source === 'env'} />
      ))}
    </SettingsSection>
  )
}
