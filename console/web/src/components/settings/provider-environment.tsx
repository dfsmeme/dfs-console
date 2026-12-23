import { Button } from '@dfs/ui/components/ui/button'
import { Tooltip, TooltipPopup, TooltipTrigger } from '@dfs/ui/components/ui/tooltip'
import { cn } from '@dfs/ui/lib/utils'
import { LockIcon, LockOpenIcon, PlusIcon, XIcon } from 'lucide-react'
import { useRef } from 'react'
import { rowSaved } from '@/lib/environment-draft'
import { focusSoon } from '@/lib/refocus'
import type { SettingInfo } from '../../../../shared/api'
import { providerEnvironmentCopy } from '../../copy/components/settings/provider-environment'
import { useCopy } from '../../lib/language'
import { DraftInput } from './draft-input'
import { SettingsRow } from './settings-layout'
import { useVariablesDraft, VariablesProblems } from './variables-draft'

export function ProviderEnvironmentRow({
  settingKey,
  setting,
}: {
  settingKey: string
  setting: SettingInfo | undefined
}) {
  const copy = useCopy(providerEnvironmentCopy)
  const { draft, view } = useVariablesDraft(settingKey, setting)
  const { rows } = view
  const addRef = useRef<HTMLButtonElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  const add = () => {
    draft.add()
    focusSoon(() => listRef.current?.querySelector<HTMLElement>(':scope > [data-env-variable]:last-of-type input'), {
      steal: true,
    })
  }

  const remove = (id: string) => {
    draft.remove(id)
    focusSoon(() => addRef.current)
  }

  return (
    <SettingsRow
      title={copy.variables}
      inline
      control={
        <Button ref={addRef} type="button" variant="outline" onClick={add}>
          <PlusIcon />
          {copy.addVariable}
        </Button>
      }
    >
      {rows.length > 0 ? (
        <div ref={listRef} className="mt-3 min-w-0 space-y-3 pb-1">
          {rows.map((row, index) => {
            const saved = rowSaved(row)
            return (
              <fieldset
                key={row.id}
                aria-label={copy.variable(row.name || index + 1)}
                onChange={() => draft.hold(row.id)}
                onBlur={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget)) draft.hold(null)
                }}
                className="grid min-w-0 gap-1.5 @min-[32rem]/settings-row:grid-cols-[2fr_3fr]"
                data-env-variable={row.name}
              >
                <DraftInput
                  className="min-w-0 font-mono text-xs sm:text-xs"
                  value={row.name}
                  onCommit={(name) => draft.update(row.id, { name: name.trim() })}
                  disabled={saved}
                  placeholder="VARIABLE_NAME"
                  spellCheck={false}
                  aria-label={copy.nameOf(index + 1)}
                />
                <div className="flex min-w-0 items-start gap-1.5">
                  <DraftInput
                    type={row.sensitive ? 'password' : 'text'}
                    autoComplete="off"
                    className={cn(
                      'min-w-0 flex-1 font-mono text-xs sm:text-xs',
                      saved && '[&_input]:placeholder:text-success-foreground',
                    )}
                    value={row.value}
                    onCommit={(value) => draft.update(row.id, { value })}
                    placeholder={saved ? copy.saved : copy.value}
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
                        disabled={saved}
                        onClick={() => draft.update(row.id, { sensitive: !row.sensitive })}
                        aria-pressed={row.sensitive}
                        aria-label={copy.markSensitive(row.name || index + 1)}
                      >
                        {row.sensitive ? <LockIcon /> : <LockOpenIcon />}
                      </Button>
                    </TooltipTrigger>
                    <TooltipPopup side="top">
                      {saved ? copy.enterNewValue : row.sensitive ? copy.sensitive : copy.plain}
                    </TooltipPopup>
                  </Tooltip>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="text-muted-foreground hover:text-destructive-foreground"
                    onClick={() => remove(row.id)}
                    aria-label={copy.removeVariable(row.name || index + 1)}
                  >
                    <XIcon />
                  </Button>
                </div>
              </fieldset>
            )
          })}
        </div>
      ) : null}
      <VariablesProblems
        draft={draft}
        view={view}
        className="mt-3 pb-1"
        onSettled={() => focusSoon(() => addRef.current)}
      />
    </SettingsRow>
  )
}
