import { Button } from '@dfs/ui/components/ui/button'
import { useCopy } from '@dfs/ui/lib/language'
import { ChevronDown, ChevronUp, MessageSquarePlus, TriangleAlert } from 'lucide-react'
import { useId, useState } from 'react'
import type { ScriptLineView, ShotListState } from '../../../shared/api'
import { pageCopy } from '../copy/board/page'
import { issueCount } from './format'
import { issueRows } from './issues'

export function IssuesBar({
  state,
  lines,
  disabled,
  onFill,
}: {
  state: ShotListState
  lines: ReadonlyMap<string, ScriptLineView>
  disabled: boolean
  onFill: () => void
}) {
  const copy = useCopy(pageCopy)
  const [open, setOpen] = useState(false)
  const list = useId()
  const rows = issueRows(state, lines)
  if (!rows.length) return null
  const Chevron = open ? ChevronUp : ChevronDown
  return (
    <section className="rounded-lg border border-warning/32 bg-warning/4 px-2 text-sm" data-testid="issues-notice">
      <div className="flex min-h-9 items-center gap-2">
        <button
          type="button"
          className="flex min-w-0 cursor-pointer items-center gap-1.5 rounded-md px-1 py-1 outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-expanded={open}
          aria-controls={open ? list : undefined}
          onClick={() => setOpen((now) => !now)}
          data-testid="issues-toggle"
        >
          <TriangleAlert className="size-4 shrink-0 text-warning" aria-hidden="true" />
          <span className="truncate">{copy.issues(issueCount(state))}</span>
          <Chevron className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
        </button>
        <Button variant="outline" size="xs" disabled={disabled} onClick={onFill} data-testid="issues-fill">
          <MessageSquarePlus />
          {copy.handFill}
        </Button>
      </div>
      {open ? (
        <ul
          id={list}
          className="flex max-h-32 select-text flex-col gap-0.5 overflow-y-auto px-1 pb-2 text-muted-foreground"
          data-testid="issues-list"
        >
          {rows.map(({ text, where }) => (
            <li key={text} className="wrap-anywhere">
              {text}
              {where.length ? <span className="tabular-nums">{copy.at(where)}</span> : null}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  )
}
