import { type ReactNode, type RefObject, useEffect, useLayoutEffect, useRef } from 'react'
import { boardRowsCopy } from '../copy/components/board-rows'
import { useCopy } from '../lib/language'
import type { RefDragProps } from '../lib/ref-drag'
import { rowOf } from '../lib/row-fold'
import { uncover } from '../lib/scroller'
import { cn } from '../lib/utils'
import { MarkTip, shownOf, TipBody, TipLine } from './mark-tip'
import type { PickEvent } from './table-cells'

export const ROW_STATES =
  'hover:bg-accent/50 data-selected:bg-primary/8 data-selected:hover:bg-primary/8 data-focused:inset-ring-2 data-focused:inset-ring-primary/60 has-[>[data-row-pick]:focus-visible]:inset-ring-2 has-[>[data-row-pick]:focus-visible]:inset-ring-primary/60 data-unread:before:pointer-events-none data-unread:before:absolute data-unread:before:inset-y-0 data-unread:before:start-0 data-unread:before:bg-info'

export function rowState(selected: boolean, focused: boolean, unread: boolean) {
  return {
    'data-selected': selected || undefined,
    'data-focused': focused || undefined,
    'data-unread': unread || undefined,
  }
}

export function useFocusOnClick(row: RefObject<HTMLElement | null>, id: string, onFocus: (id: string) => void) {
  const latest = useRef(onFocus)
  latest.current = onFocus
  useEffect(() => {
    const element = row.current
    if (!element) return
    const onClick = (event: MouseEvent) => {
      if (event.shiftKey || !(event.target instanceof Element)) return
      if (event.target.closest('[data-row-item]') !== element) return
      latest.current(id)
    }
    element.addEventListener('click', onClick)
    return () => element.removeEventListener('click', onClick)
  }, [row, id])
}

const NOTES_SHOWN = 3
const HEAD_CHARS = 40

function headOf(text: string) {
  const flat = text.replace(/\s+/g, ' ').trim()
  const head = flat.split(/(?<=[\u3002\uff01\uff1f!?\uff1b;])/)[0] ?? flat
  return head.length > HEAD_CHARS ? `${head.slice(0, HEAD_CHARS)}…` : head
}

export function NotesMark({
  notes,
  onPick,
}: {
  notes: readonly { id: number; text: string }[]
  onPick?: (event: PickEvent) => void
}) {
  const copy = useCopy(boardRowsCopy)

  const { shown, rest } = shownOf(notes, NOTES_SHOWN)
  return (
    <MarkTip
      onPick={onPick}
      tip={
        <TipBody
          title={copy.notes(notes.length)}
          lines={shown.map((note) => <TipLine key={note.id}>{headOf(note.text)}</TipLine>)}
          more={rest ? copy.more(rest) : null}
        />
      }
    >
      <span
        className="pointer-events-auto relative z-10 flex size-3 items-center justify-center"
        role="img"
        aria-label={copy.notes(notes.length)}
        data-testid="row-marked"
      >
        <span className="size-1.5 rounded-full bg-info" />
      </span>
    </MarkTip>
  )
}

export function RowNumber({
  drag,
  className,
  children,
}: {
  drag: RefDragProps | null
  className?: string
  children: ReactNode
}) {
  return (
    <span
      {...drag}
      className={cn(
        'font-medium tabular-nums',
        drag ? 'relative z-10 cursor-grab rounded-sm active:cursor-grabbing' : 'pointer-events-none',
        className,
      )}
    >
      {children}
    </span>
  )
}

function uncoverRow(id: string | null) {
  const element = id && rowOf(id)
  if (element) uncover(element)
}

export function useUncoverEdited(sole: string | null, editing: string | null) {
  useLayoutEffect(() => {
    uncoverRow(editing ?? sole)
    const element = editing && rowOf(editing)
    if (!element) return
    const observer = new ResizeObserver(() => uncoverRow(editing))
    observer.observe(element)
    return () => observer.disconnect()
  }, [sole, editing])
}

export function toggled(set: ReadonlySet<string>, id: string) {
  const next = new Set(set)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  return next
}

export function MarqueeBox({ box }: { box: { left: number; top: number; right: number; bottom: number } | null }) {
  if (!box) return null
  return (
    <div
      className="pointer-events-none absolute z-20 rounded-sm border border-primary/60 bg-primary/12"
      style={{
        left: box.left,
        top: box.top,
        width: box.right - box.left,
        height: box.bottom - box.top,
      }}
      data-testid="marquee"
    />
  )
}
