import { type RowBlock, rowTop, scrollToShow, spanIn, viewportOf } from '@dfs/ui/lib/row-window'
import { type RefObject, useEffect, useLayoutEffect, useRef } from 'react'

export interface RowPlace {
  block: number
  row: number
}

export interface Reveal {
  id: string
  at: number
}

function focusedAsset(box: HTMLElement | null) {
  const at = document.activeElement
  return at instanceof HTMLElement && box?.contains(at) ? (at.dataset.asset ?? null) : null
}

export function useListFocus(
  box: RefObject<HTMLElement | null>,
  blocks: readonly RowBlock[],
  placeOf: (id: string) => RowPlace | null,
  reveal: Reveal | null,
  onKeyDown: (event: KeyboardEvent) => void,
  stickyHeight = 0,
) {
  const latest = useRef({ blocks, placeOf, onKeyDown })
  latest.current = { blocks, placeOf, onKeyDown }
  const wanted = useRef<string | null>(null)
  const inside = useRef(false)
  const held = useRef<string | null>(null)
  held.current = focusedAsset(box.current)

  const show = useRef((id: string, centered: boolean) => {
    const node = box.current
    const viewport = viewportOf(node)
    const place = latest.current.placeOf(id)
    const block = place ? latest.current.blocks[place.block] : undefined
    if (!node || !viewport || !place || !block) return
    const span = spanIn(node, viewport)
    const row = { top: rowTop(latest.current.blocks, place), height: block.rowHeight }
    const target = scrollToShow({ ...span, top: span.top + stickyHeight }, row, centered)
    if (target !== null) viewport.scrollTop += target - span.top - stickyHeight
  }).current

  const rowOf = (id: string) => box.current?.querySelector<HTMLElement>(`[data-asset="${CSS.escape(id)}"]`) ?? null

  useEffect(() => {
    const node = box.current
    if (!node) return
    const enter = () => {
      inside.current = true
    }
    const leave = (event: FocusEvent) => {
      const left = event.target instanceof Node && event.target.isConnected
      if (left && !(event.relatedTarget instanceof Node && node.contains(event.relatedTarget))) inside.current = false
    }
    const keys = (event: KeyboardEvent) => latest.current.onKeyDown(event)
    node.addEventListener('keydown', keys)
    node.addEventListener('focusin', enter)
    node.addEventListener('focusout', leave)
    return () => {
      node.removeEventListener('keydown', keys)
      node.removeEventListener('focusin', enter)
      node.removeEventListener('focusout', leave)
    }
  }, [box])

  useLayoutEffect(() => {
    const at = document.activeElement
    if (at !== document.body && !box.current?.contains(at)) wanted.current = null
    if (wanted.current) {
      const row = rowOf(wanted.current)
      if (row) {
        wanted.current = null
        row.focus({ preventScroll: true })
        return
      }
    }
    if (at !== document.body) return
    const lost = held.current
    const row = lost ? rowOf(lost) : null
    if (row) row.focus({ preventScroll: true })
    else if (lost || inside.current) {
      wanted.current = lost && latest.current.placeOf(lost) ? lost : null
      box.current?.focus({ preventScroll: true })
    }
  })

  useLayoutEffect(() => {
    if (reveal) show(reveal.id, true)
  }, [reveal, show])

  return (id: string) => {
    show(id, false)
    const row = rowOf(id)
    if (row) row.focus({ preventScroll: true })
    else wanted.current = id
  }
}
