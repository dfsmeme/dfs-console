import { Button } from '@dfs/ui/components/ui/button'
import { Checkbox } from '@dfs/ui/components/ui/checkbox'
import { useCopy } from '@dfs/ui/lib/language'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import type { PanelView } from '../../../shared/api'
import { browseCopy } from '../copy/board/browse'
import { pageCopy } from '../copy/board/page'
import { panelListCopy } from '../copy/board/panel-list'
import { emptyPanels, missingItems } from './format'
import type { PanelGroup } from './groups'

export function GroupHead({
  group,
  panels,
  selected,
  total,
  prev,
  next,
  onToggle,
  onMissing,
}: {
  group: PanelGroup
  panels: PanelView[]
  selected: ReadonlySet<string>
  total: number
  prev: (() => void) | null
  next: (() => void) | null
  onToggle: () => void
  onMissing: () => void
}) {
  const copy = useCopy(browseCopy)
  const labels = useCopy(pageCopy)
  const columns = useCopy(panelListCopy)
  const count = panels.filter((p) => selected.has(p.id)).length
  const missing = missingItems({ panels }).length + emptyPanels(panels).length
  return (
    <li id={`group-${group.number}`} data-testid="group">
      <div className="flex h-14 items-center gap-1 px-2 @min-[540px]:gap-2 @min-[700px]:px-3">
        <span className="rounded-md bg-muted px-1.5 py-0.5 font-semibold text-muted-foreground text-sm tabular-nums">
          {String(group.number).padStart(2, '0')}
        </span>
        <h2 className="min-w-0 truncate font-semibold text-base @min-[700px]:text-xl" title={group.title}>
          {group.title}
        </h2>
        {group.range ? (
          <span className="shrink-0 text-muted-foreground text-xs tabular-nums @max-[460px]:hidden">{group.range}</span>
        ) : null}
        <span className="shrink-0 text-muted-foreground text-xs @max-[520px]:hidden @min-[700px]:hidden">
          {labels.summary(total)}
        </span>
        <span className="flex-1" />
        {missing ? (
          <Button
            size="xs"
            variant="ghost"
            className="shrink-0 bg-warning/10 text-warning-foreground"
            aria-label={labels.missing(missing)}
            title={labels.missing(missing)}
            onClick={onMissing}
            data-testid="group-missing"
          >
            <span className="size-1.5 rounded-full bg-warning" />
            <span className="@max-[390px]:hidden">{labels.missing(missing)}</span>
            <span className="@min-[390px]:hidden">{missing}</span>
          </Button>
        ) : null}
        {(
          [
            [prev, copy.prev, ChevronLeft],
            [next, copy.next, ChevronRight],
          ] as const
        ).map(([action, label, Icon]) => (
          <Button
            key={label}
            variant="ghost"
            size="icon-sm"
            className="shrink-0 text-muted-foreground"
            onClick={action ?? undefined}
            disabled={!action}
            title={label}
            aria-label={label}
          >
            <Icon />
          </Button>
        ))}
      </div>
      <div className="panel-columns panel-head board-head text-muted-foreground text-xs" data-testid="panel-heads">
        <span className="flex items-center gap-1.5">
          <Checkbox
            checked={count === panels.length}
            indeterminate={count > 0 && count < panels.length}
            onCheckedChange={onToggle}
            aria-label={copy.groupAll}
            data-testid="pick-all"
          />
          {columns.number}
        </span>
        {columns.heads.map((head) => (
          <span key={head}>{head}</span>
        ))}
      </div>
    </li>
  )
}
