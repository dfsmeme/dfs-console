import { Tooltip, TooltipPopup } from '@dfs/ui/components/ui/tooltip'
import { useMemo, useRef, useSyncExternalStore } from 'react'

interface Tip {
  x: number
  y: number
  title: string
  detail: string
}

let current: Tip | null = null
const listeners = new Set<() => void>()

function emit() {
  for (const listener of listeners) listener()
}

export function showTip(x: number, y: number, title: string, detail: string) {
  if (current && current.x === x && current.y === y && current.title === title && current.detail === detail) return
  current = { x, y, title, detail }
  emit()
}

export function hideTip() {
  if (!current) return
  current = null
  emit()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

const CURSOR_GAP = 14

export function TimelineTooltip() {
  const live = useSyncExternalStore(subscribe, () => current)
  const last = useRef(live)
  if (live) last.current = live
  const tip = last.current
  const anchor = useMemo(
    () =>
      tip
        ? {
            getBoundingClientRect: () =>
              new DOMRect(tip.x - CURSOR_GAP, tip.y - CURSOR_GAP, CURSOR_GAP * 2, CURSOR_GAP * 2),
          }
        : null,
    [tip],
  )
  return (
    <Tooltip open={live !== null}>
      <TooltipPopup
        anchor={anchor}
        side="bottom"
        align="start"
        sideOffset={2}
        className="pointer-events-none max-w-72"
        data-testid="timeline-tooltip"
      >
        {tip ? (
          <div className="py-1">
            <p className="font-medium break-words">{tip.title}</p>
            <p className="mt-0.5 font-mono text-[11px] text-muted-foreground whitespace-pre-line tabular-nums">
              {tip.detail}
            </p>
          </div>
        ) : null}
      </TooltipPopup>
    </Tooltip>
  )
}
