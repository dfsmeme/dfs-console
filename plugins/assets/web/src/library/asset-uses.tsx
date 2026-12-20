import { copyOf } from '@dfs/contracts'
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '@dfs/ui/components/ui/collapsible'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { useCopy } from '@dfs/ui/lib/language'
import { useRevealed } from '@dfs/ui/lib/loading-delay'
import { cn } from '@dfs/ui/lib/utils'
import { ChevronRight, TriangleAlert } from 'lucide-react'
import { useEffect, useState } from 'react'
import { fetchAssetUses } from '@/lib/api'
import type { AssetUsesResponse } from '../../../shared/api'
import { usingProjectText } from '../../../shared/project-text'
import { assetUsesCopy } from '../copy/library/asset-uses'
import { groupSummary, groupUses, startsFolded, type UseGroup, unansweredText } from './use-groups'

function unreached(): AssetUsesResponse {
  return {
    uses: [],
    unanswered: [{ plugin: 'assets', name: copyOf(assetUsesCopy).library, reason: 'failed' }],
    projectNamesKnown: true,
  }
}

export function useAssetUses(id: string, active = true) {
  const [found, setFound] = useState<{ id: string; answer: AssetUsesResponse } | null>(null)
  useEffect(() => {
    if (!active) return
    let current = true
    setFound(null)
    fetchAssetUses([id])
      .catch(unreached)
      .then((answer) => {
        if (current) setFound({ id, answer })
      })
    return () => {
      current = false
    }
  }, [id, active])
  return found?.id === id ? found.answer : null
}

function GroupItems({ group }: { group: UseGroup }) {
  return (
    <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
      {group.uses.map((use) => (
        <li key={`${use.plugin}:${use.kind}:${use.itemId}`} className="flex min-w-0 gap-2" data-use-item={use.itemId}>
          {use.code ? <span className="shrink-0 text-muted-foreground tabular-nums">{use.code}</span> : null}
          <span className="min-w-0 truncate" title={use.name}>
            {use.name}
          </span>
        </li>
      ))}
    </ul>
  )
}

function Group({ group, folded, namesKnown }: { group: UseGroup; folded: boolean; namesKnown: boolean }) {
  const name = (
    <span className="min-w-0 truncate font-medium" title={group.projectDir ?? undefined}>
      {usingProjectText(group.projectName, namesKnown)}
    </span>
  )
  if (!folded)
    return (
      <div className="flex min-w-0 flex-col gap-0.5" data-use-project={group.projectId}>
        {name}
        <GroupItems group={group} />
      </div>
    )
  return (
    <Collapsible className="min-w-0" data-use-project={group.projectId}>
      <CollapsibleTrigger className="group flex w-full min-w-0 cursor-pointer items-center gap-1.5 rounded-sm text-left outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11">
        <ChevronRight
          className="size-3.5 shrink-0 text-muted-foreground transition-transform group-data-[panel-open]:rotate-90"
          aria-hidden="true"
        />
        {name}
        <span className="shrink-0 text-muted-foreground">{groupSummary(group)}</span>
      </CollapsibleTrigger>
      <CollapsiblePanel>
        <div className="py-1 ps-5">
          <GroupItems group={group} />
        </div>
      </CollapsiblePanel>
    </Collapsible>
  )
}

export function UsesLoading() {
  const copy = useCopy(assetUsesCopy)
  const revealed = useRevealed()
  return (
    <span
      className={cn('flex items-center gap-1.5 text-muted-foreground', !revealed && 'invisible')}
      data-uses="loading"
    >
      <Spinner className="size-3.5" aria-hidden="true" />
      {copy.loading}
    </span>
  )
}

export function UseList({ answer }: { answer: AssetUsesResponse }) {
  useCopy(assetUsesCopy)
  const groups = groupUses(answer.uses)
  const folded = startsFolded(groups)
  const unanswered = unansweredText(answer.unanswered)
  return (
    <div className="flex min-w-0 max-w-full flex-col gap-2 text-left" data-uses="ready">
      {groups.map((group) => (
        <Group key={group.projectId} group={group} folded={folded} namesKnown={answer.projectNamesKnown} />
      ))}
      {unanswered ? (
        <span className="flex items-start gap-1.5 text-warning-foreground" data-uses-unanswered>
          <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          {unanswered}
        </span>
      ) : null}
    </div>
  )
}
