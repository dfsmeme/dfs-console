import { localized } from '@dfs/contracts'
import { Button } from '@dfs/ui/components/ui/button'
import { cn } from '@dfs/ui/lib/utils'
import { XIcon } from 'lucide-react'
import { useRef } from 'react'
import { rowSaved } from '@/lib/environment-draft'
import { focusSoon } from '@/lib/refocus'
import { providerSettingKey, type SettingsSnapshot } from '../../../../shared/api'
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
import { useVariablesDraft, type VariablesDraft, VariablesProblems } from './variables-draft'

const MODE_KEY = providerSettingKey('claude', 'authMode')
const CREDENTIALS_KEY = providerSettingKey('claude', 'credentials')

const inputOf = (name: string) => document.querySelector<HTMLElement>(`[data-claude-credential="${name}"] input`)

function CredentialRow({ field, draft, view }: { field: ClaudeCredentialField } & VariablesDraft) {
  const copy = useCopy(claudeAuthSettingsCopy)

  const row = view.rows.find((candidate) => candidate.name === field.name)
  const saved = row !== undefined && rowSaved(row)
  const seen = useRef<string | null>(null)
  return (
    <SettingsRow
      data-claude-credential={field.name}
      title={localized(field.required ? field.label : copy.optional(localized(field.label)))}
      description={<code className="font-mono">{field.name}</code>}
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
            value={row?.value ?? ''}
            onEdit={() => {
              seen.current = row?.base?.revision ?? null
            }}
            onCommit={(value) => draft.put(field, value.trim(), seen.current)}
            placeholder={localized(saved ? copy.savedReplace : field.placeholder)}
            aria-label={localized(field.label)}
          />
          {saved ? (
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="shrink-0 text-muted-foreground hover:text-destructive-foreground"
              onClick={() => {
                draft.remove(row.id)
                focusSoon(() => inputOf(field.name))
              }}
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
  const settingOf = (key: string) => snapshot.settings.find((setting) => setting.key === key)

  const mode = settingOf(MODE_KEY)
  const { draft, view } = useVariablesDraft(CREDENTIALS_KEY, settingOf(CREDENTIALS_KEY))
  if (!mode) return null
  const current = mode.value as ClaudeAuthMode
  const fields = current === 'login' ? [] : (CLAUDE_CREDENTIAL_FIELDS[current] ?? [])
  return (
    <SettingsSection title={copy.signIn} data-claude-auth={current}>
      <SettingFieldRow setting={mode} />
      {fields.map((field) => (
        <CredentialRow key={field.name} field={field} draft={draft} view={view} />
      ))}
      <VariablesProblems
        draft={draft}
        view={view}
        className="px-4 py-3"
        onSettled={() => focusSoon(() => inputOf(fields[0]?.name ?? ''))}
      />
    </SettingsSection>
  )
}
