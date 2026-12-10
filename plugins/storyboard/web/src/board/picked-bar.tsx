import { copyOf, listSeparator } from '@dfs/contracts'
import { Eye, Headphones, MessageSquareText, Mountain, PencilRuler, X } from 'lucide-react'
import { Hint } from '@/components/hint'
import { Button } from '@/components/ui/button'
import { BOARD_COLUMN } from '@/lib/columns'
import { cn } from '@/lib/utils'
import { insetOf } from '@/lib/view-layout'
import { pickedBarCopy } from '../copy/board/picked-bar'
import { useCopy } from '../lib/language'
import { NO_TAKES } from './takes'

const PICKED_BAR_ATTR = 'data-picked-bar'
const CLEARANCE = 16

export function pickedLabel(panels: number, shots: number) {
  return [panels ? copyOf(pickedBarCopy).panels(panels) : '', shots ? copyOf(pickedBarCopy).shots(shots) : '']
    .filter(Boolean)
    .join(listSeparator())
}

export function scrollerOf(element: Element) {
  for (let node = element.parentElement; node; node = node.parentElement)
    if (/(auto|scroll)/.test(getComputedStyle(node).overflowY)) return node
  return null
}

export function uncover(element: Element, bottom = element.getBoundingClientRect().bottom) {
  const scroller = scrollerOf(element)
  if (!scroller) return
  const bar = scroller.querySelector(`[${PICKED_BAR_ATTR}]`)
  const inset = bar ? 0 : insetOf(scroller)
  if (!bar && !inset) return
  const coverTop = bar ? bar.getBoundingClientRect().top : scroller.getBoundingClientRect().bottom - inset
  const covered = bottom + CLEARANCE - coverTop
  const room = element.getBoundingClientRect().top - scroller.getBoundingClientRect().top
  if (covered > 0 && room > 0) scroller.scrollTop += Math.min(covered, room)
}

export function PickedBar({
  count,
  only,
  onOnly,
  onComment,
  onTakes,
  onDesign,
  onClimb,
  onClear,
}: {
  count: string
  only: boolean
  onOnly: () => void
  onComment: () => void
  onTakes: (() => void) | null
  onDesign: () => void
  onClimb: () => void
  onClear: () => void
}) {
  const copy = useCopy(pickedBarCopy)

  return (
    <div
      className={cn(
        'pointer-events-none sticky bottom-0 z-20 shrink-0 pb-[calc(--spacing(3)+var(--board-inset-bottom,0px))]',
        BOARD_COLUMN,
      )}
    >
      <div
        className="pointer-events-auto flex w-fit max-w-full flex-wrap items-center gap-1.5 rounded-xl border bg-popover py-1.5 ps-3 pe-1.5 shadow-lg/5"
        data-testid="picked-bar"
        {...{ [PICKED_BAR_ATTR]: '' }}
      >
        <span className="me-1.5 text-sm tabular-nums">
          {copy.picked} {count}
        </span>
        <Button
          variant="outline"
          size="sm"
          aria-pressed={only}
          data-pressed={only || undefined}
          onClick={onOnly}
          data-testid="picked-only"
        >
          <Eye />
          {copy.browse}
        </Button>
        <Button variant="outline" size="sm" onClick={onComment} data-testid="picked-comment">
          <MessageSquareText />
          {copy.addNote}
        </Button>
        {onTakes ? (
          <Button variant="outline" size="sm" onClick={onTakes} data-testid="picked-takes">
            <Headphones />
            {copy.listen}
          </Button>
        ) : (
          <Hint label={NO_TAKES()}>
            <Button variant="outline" size="sm" disabled data-testid="picked-takes">
              <Headphones />
              {copy.listen}
            </Button>
          </Hint>
        )}
        <Button variant="outline" size="sm" onClick={onDesign} data-testid="picked-design">
          <PencilRuler />
          {copy.design}
        </Button>
        <Button variant="outline" size="sm" onClick={onClimb} data-testid="picked-climb">
          <Mountain />
          {copy.climb}
        </Button>
        <Button variant="ghost" size="sm" onClick={onClear} data-testid="picked-clear">
          <X />
          {copy.clear}
        </Button>
      </div>
    </div>
  )
}
