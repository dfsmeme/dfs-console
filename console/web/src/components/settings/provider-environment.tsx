import { ErrorText } from '@dfs/ui/components/error-text'
import { Button } from '@dfs/ui/components/ui/button'
import { Tooltip, TooltipPopup, TooltipTrigger } from '@dfs/ui/components/ui/tooltip'
import { cn } from '@dfs/ui/lib/utils'
import { LockIcon, LockOpenIcon, PlusIcon, XIcon } from 'lucide-react'
import { useState } from 'react'
import { saveSetting } from '@/lib/settings'
import type { ProviderEnvironmentVariable, SettingJson } from '../../../../shared/api'
import { providerEnvironmentCopy } from '../../copy/components/settings/provider-environment'
import { useCopy } from '../../lib/language'
import { DraftInput } from './draft-input'
import { SettingsRow } from './settings-layout'

const NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/

interface DraftRow {
  id: string
  name: string
  value: string
  sensitive: boolean
  saved: boolean
}

let draftId = 0
const nextDraftId = () => `provider-env-${draftId++}`

function rowsFrom(stored: ProviderEnvironmentVariable[], previous: DraftRow[]): DraftRow[] {
  const idsByName = new Map(previous.filter((row) => row.name).map((row) => [row.name, row.id]))
  return stored.map((variable) => ({
    id: idsByName.get(variable.name) ?? nextDraftId(),
    name: variable.name,
    value: variable.sensitive ? '' : (variable.value ?? ''),
    sensitive: variable.sensitive,
    saved: variable.sensitive,
  }))
}

export function publishedVariables(rows: DraftRow[]): ProviderEnvironmentVariable[] | null {
  const published: ProviderEnvironmentVariable[] = []
  for (const row of rows) {
    const name = row.name.trim()
    if (!NAME_PATTERN.test(name)) {
      if (name || row.value) return null
      continue
    }
    if (!row.sensitive) published.push({ name, sensitive: false, value: row.value })
    else if (row.value) published.push({ name, sensitive: true, value: row.value })
    else if (row.saved) published.push({ name, sensitive: true })
  }
  return published
}

export function ProviderEnvironmentSection({
  settingKey,
  stored,
  disabled,
}: {
  settingKey: string
  stored: ProviderEnvironmentVariable[]
  disabled?: boolean
}) {
  const copy = useCopy(providerEnvironmentCopy)

  const storedKey = JSON.stringify(stored)
  const [state, setState] = useState(() => ({ seen: storedKey, rows: rowsFrom(stored, []) }))
  const [error, setError] = useState<string | null>(null)
  let current = state
  if (state.seen !== storedKey) {
    const names = new Set(stored.map((variable) => variable.name))
    const drafts = state.rows.filter((row) => !names.has(row.name.trim()))
    current = { seen: storedKey, rows: [...rowsFrom(stored, state.rows), ...drafts] }
    setState(current)
  }
  const rows = current.rows
  const setRows = (next: DraftRow[]) => setState({ seen: current.seen, rows: next })

  const publish = (next: DraftRow[]) => {
    setRows(next)
    const published = publishedVariables(next)
    if (!published) {
      setError(copy.badName)
      return
    }
    setError(null)
    saveSetting(settingKey, published as unknown as SettingJson).catch((caught: Error) => setError(caught.message))
  }

  const update = (id: string, patch: Partial<Omit<DraftRow, 'id'>>) =>
    publish(
      rows.map((row) =>
        row.id === id ? { ...row, ...patch, ...(patch.value !== undefined ? { saved: false } : {}) } : row,
      ),
    )

  return (
    <SettingsRow
      title={copy.variables}
      control={
        <Button
          type="button"
          variant="outline"
          disabled={disabled}
          onClick={() => setRows([...rows, { id: nextDraftId(), name: '', value: '', sensitive: true, saved: false }])}
        >
          <PlusIcon />
          {copy.addVariable}
        </Button>
      }
    >
      {rows.length > 0 || error ? (
        <div className="mt-3 min-w-0 space-y-2 pb-2">
          {rows.map((row, index) => (
            <div
              key={row.id}
              className="flex min-w-0 flex-col gap-1.5 rounded-xl border bg-muted/40 p-2"
              data-env-variable={row.name}
            >
              <div className="flex min-w-0 items-center gap-1.5">
                <DraftInput
                  className="min-w-0 flex-1 font-mono text-xs sm:text-xs"
                  value={row.name}
                  onCommit={(name) => update(row.id, { name: name.trim() })}
                  disabled={disabled || row.saved}
                  placeholder="VARIABLE_NAME"
                  spellCheck={false}
                  aria-label={copy.nameOf(index + 1)}
                />
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="text-muted-foreground hover:text-destructive-foreground"
                  disabled={disabled}
                  onClick={() => publish(rows.filter((candidate) => candidate.id !== row.id))}
                  aria-label={copy.removeVariable(row.name || index + 1)}
                >
                  <XIcon />
                </Button>
              </div>
              <div className="flex min-w-0 items-start gap-1.5">
                <DraftInput
                  type={row.sensitive ? 'password' : 'text'}
                  autoComplete="off"
                  className={cn(
                    'min-w-0 flex-1 font-mono text-xs sm:text-xs',
                    row.saved && '[&_input]:placeholder:text-success-foreground',
                  )}
                  value={row.value}
                  onCommit={(value) => update(row.id, { value })}
                  disabled={disabled}
                  placeholder={row.saved ? copy.saved : copy.value}
                  spellCheck={false}
                  aria-label={copy.valueOf(index + 1)}
                />
                <Tooltip>
                  <TooltipTrigger render={<span className="flex shrink-0" />}>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="text-muted-foreground"
                      disabled={disabled || row.saved}
                      onClick={() => update(row.id, { sensitive: !row.sensitive })}
                      aria-pressed={row.sensitive}
                      aria-label={copy.markSensitive(row.name || index + 1)}
                    >
                      {row.sensitive ? <LockIcon /> : <LockOpenIcon />}
                    </Button>
                  </TooltipTrigger>
                  <TooltipPopup side="top">
                    {row.saved ? copy.enterNewValue : row.sensitive ? copy.sensitive : copy.plain}
                  </TooltipPopup>
                </Tooltip>
              </div>
            </div>
          ))}
          {error ? (
            <p role="alert" className="text-destructive-foreground text-xs">
              <ErrorText text={error} />
            </p>
          ) : null}
        </div>
      ) : null}
    </SettingsRow>
  )
}
