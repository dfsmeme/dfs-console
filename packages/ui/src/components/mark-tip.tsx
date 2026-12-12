import { type ReactElement, type ReactNode, useEffect, useRef, useState } from 'react'
import { HOST_INSET_BOTTOM, insetOf } from '../lib/view-layout'
import { Tooltip, TooltipPopup, TooltipTrigger } from './ui/tooltip'

export const MARK_TIP_DELAY = 300
export const MARK_CELL_ATTR = 'data-mark-cell'
const LIST_SHOWN = 6
const EDGE = 5

type PickEvent = Pick<MouseEvent, 'ctrlKey' | 'metaKey' | 'shiftKey'>

function besideCell(trigger: HTMLElement) {
  return {
    getBoundingClientRect: () => {
      const own = trigger.getBoundingClientRect()
      const cell = trigger.closest(`[${MARK_CELL_ATTR}]`)?.getBoundingClientRect()
      const right = Math.max(own.right, cell?.right ?? own.right)
      return DOMRect.fromRect({ x: right - own.width, y: own.y, width: own.width, height: own.height })
    },
  }
}

function edges() {
  return { top: EDGE, right: EDGE, left: EDGE, bottom: EDGE + insetOf(document.documentElement, HOST_INSET_BOTTOM) }
}

export function TipBody({
  title,
  note,
  lines,
  more,
}: {
  title: string
  note?: string
  lines: readonly ReactNode[]
  more?: string | null
}) {
  return (
    <div className="flex max-w-72 flex-col gap-1 py-0.5" data-testid="mark-tip">
      <p className="font-medium">{title}</p>
      {note ? <p className="text-muted-foreground">{note}</p> : null}
      {lines.length ? <ul className="flex flex-col gap-0.5 text-muted-foreground">{lines}</ul> : null}
      {more ? <p className="text-muted-foreground">{more}</p> : null}
    </div>
  )
}

export function TipLine({ children, tag }: { children: ReactNode; tag?: string }) {
  return (
    <li className="flex min-w-0 items-baseline gap-2">
      <span className="min-w-0 flex-1 wrap-anywhere">{children}</span>
      {tag ? <span className="shrink-0 text-warning-foreground">{tag}</span> : null}
    </li>
  )
}

export function shownOf<T>(items: readonly T[], limit = LIST_SHOWN): { shown: readonly T[]; rest: number } {
  return { shown: items.slice(0, limit), rest: Math.max(0, items.length - limit) }
}

function useOutsideClose(open: boolean, close: () => void, trigger: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!open) return
    const onDown = (event: PointerEvent) => {
      const target = event.target
      if (target instanceof Node && trigger.current?.contains(target)) return
      if (target instanceof Element && target.closest('[data-slot="tooltip-popup"]')) return
      close()
    }
    window.addEventListener('pointerdown', onDown, true)
    return () => window.removeEventListener('pointerdown', onDown, true)
  }, [open, close, trigger])
}

export function MarkTip({
  tip,
  onPress,
  onPick,
  children,
}: {
  tip: ReactNode
  onPress?: () => void
  onPick?: (event: PickEvent) => void
  children: ReactElement
}) {
  const [open, setOpen] = useState(false)
  const touched = useRef(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const close = useRef(() => setOpen(false)).current
  useOutsideClose(open && touched.current, close, trigger)
  return (
    <Tooltip
      open={open}
      onOpenChange={(next) => {
        if (next && touched.current) return
        setOpen(next)
      }}
    >
      <TooltipTrigger
        ref={trigger}
        delay={MARK_TIP_DELAY}
        render={children}
        onPointerDown={(event) => {
          touched.current = event.pointerType !== 'mouse' && event.pointerType !== 'pen'
        }}
        onPointerEnter={(event) => {
          if (event.pointerType === 'mouse') touched.current = false
        }}
        onClick={(event) => {
          event.stopPropagation()
          if (onPress) {
            setOpen(false)
            onPress()
            return
          }
          if (touched.current) {
            setOpen((now) => !now)
            return
          }
          onPick?.(event)
        }}
      />
      <TooltipPopup
        side="right"
        align="start"
        sideOffset={6}
        collisionPadding={open ? edges() : undefined}
        anchor={open && trigger.current ? besideCell(trigger.current) : undefined}
        className="motion-reduce:transition-none"
        data-testid="mark-tip-popup"
      >
        {tip}
      </TooltipPopup>
    </Tooltip>
  )
}
