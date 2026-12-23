import { ErrorText } from '@dfs/ui/components/error-text'
import { Button } from '@dfs/ui/components/ui/button'
import { cn } from '@dfs/ui/lib/utils'
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import {
  type EnvironmentDraft,
  type EnvironmentView,
  environmentDraft,
  storedVariables,
  VariablesOutdated,
} from '@/lib/environment-draft'
import { SettingOutdated, saveSetting } from '@/lib/settings'
import type { SettingInfo, SettingJson } from '../../../../shared/api'
import { providerEnvironmentCopy } from '../../copy/components/settings/provider-environment'
import { useCopy } from '../../lib/language'

export interface VariablesDraft {
  draft: EnvironmentDraft
  view: EnvironmentView
}

export function useVariablesDraft(settingKey: string, setting: SettingInfo | undefined): VariablesDraft {
  const stored = useMemo(() => storedVariables(setting), [setting])
  const [draft] = useState(() =>
    environmentDraft(settingKey, stored, async (value, revisions, attempt) => {
      try {
        return storedVariables(await saveSetting(settingKey, value as unknown as SettingJson, revisions, attempt))
      } catch (error) {
        if (error instanceof SettingOutdated) throw new VariablesOutdated(error.message, storedVariables(error.setting))
        throw error
      }
    }),
  )
  const view = useSyncExternalStore(draft.subscribe, draft.view)
  useEffect(() => draft.absorb(stored), [draft, stored])
  return { draft, view }
}

export function VariablesProblems({
  draft,
  view,
  className,
  onSettled,
}: VariablesDraft & { className?: string; onSettled: () => void }) {
  const copy = useCopy(providerEnvironmentCopy)
  const { changed, deleted, undeleted, badName, failure } = view
  const problems = [
    badName ? copy.badName : null,
    failure,
    changed.length ? copy.changedElsewhere(changed) : null,
    deleted.length ? copy.deletedElsewhere(deleted) : null,
    undeleted.length ? copy.undeleted(undeleted) : null,
  ].filter((problem) => problem !== null)
  if (!problems.length) return null
  const conflicts = changed.length + deleted.length > 0
  const settle = (action: () => void) => {
    action()
    onSettled()
  }
  return (
    <div className={cn('flex flex-wrap items-center gap-2', className)}>
      <div role="alert" className="min-w-0 text-destructive-foreground text-xs">
        {problems.map((problem) => (
          <p key={problem} className="wrap-anywhere">
            <ErrorText text={problem} />
          </p>
        ))}
      </div>
      {failure || conflicts ? (
        <Button type="button" size="sm" variant="outline" onClick={() => settle(() => draft.retry())}>
          {copy.retry}
        </Button>
      ) : null}
      {conflicts ? (
        <Button type="button" size="sm" variant="ghost" onClick={() => settle(() => draft.takeStored())}>
          {copy.useStored}
        </Button>
      ) : null}
    </div>
  )
}
