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
  prev,
  next,
  onToggle,
  onMissing,
}: {
  group: PanelGroup
  panels: PanelView[]
  selected: ReadonlySet<string>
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
    <>
      <div className="group-bar" data-testid="group-bar">
        <Checkbox
          checked={count === panels.length}
          indeterminate={count > 0 && count < panels.length}
          onCheckedChange={onToggle}
          aria-label={copy.groupAll}
          data-testid="pick-all"
        />
        <span className="rounded-md bg-muted px-1.5 font-semibold text-muted-foreground text-xs tabular-nums leading-5">
          {String(group.number).padStart(2, '0')}
        </span>
        <h2 className="min-w-0 truncate font-semibold text-base" title={group.title}>
          {group.title}
        </h2>
        {group.range ? (
          <span className="group-range shrink-0 text-muted-foreground text-xs tabular-nums">{group.range}</span>
        ) : null}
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
      <div className="panel-columns panel-head text-muted-foreground text-xs" data-testid="panel-heads">
        {[columns.number, ...columns.heads].map((head) => (
          <span key={head}>{head}</span>
        ))}
      </div>
    </>
  )
}
