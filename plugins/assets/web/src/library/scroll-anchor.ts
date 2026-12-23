import { type RowBlock, rowTop, spanIn, type ViewSpan, viewportOf } from '@dfs/ui/lib/row-window'
import { type RefObject, useEffect, useLayoutEffect, useRef } from 'react'

export interface CardLayout {
  blocks: readonly RowBlock[]
  columns: number
  ids: readonly (readonly string[])[]
}

function topOf({ blocks, columns, ids }: CardLayout, id: string) {
  for (const [block, list] of ids.entries()) {
    const at = list.indexOf(id)
    if (at >= 0) return rowTop(blocks, { block, row: Math.floor(at / columns) })
  }
  return null
}

function firstSeen({ blocks, columns, ids }: CardLayout, span: ViewSpan) {
  for (const [block, list] of ids.entries()) {
    const height = blocks[block]?.rowHeight ?? 0
    if (!list.length || height <= 0) continue
    const row = Math.max(0, Math.ceil((span.top - rowTop(blocks, { block, row: 0 })) / height))
    const id = list[row * columns]
    if (id !== undefined) return id
  }
  return null
}

export function anchoredTop(before: CardLayout, after: CardLayout, span: ViewSpan, preferred: string | null) {
  if (before.ids[0] === undefined || span.top <= 0) return null
  const height = before.blocks[0]?.rowHeight ?? 0
  const chosen = preferred ? topOf(before, preferred) : null
  const seen = chosen !== null && chosen + height > span.top && chosen < span.bottom
  const id = seen ? preferred : firstSeen(before, span)
  if (!id) return null
  const from = topOf(before, id)
  const to = topOf(after, id)
  return from === null || to === null ? null : Math.max(0, span.top + to - from)
}

export function useScrollAnchor(box: RefObject<HTMLElement | null>, layout: CardLayout, preferred: string | null) {
  const last = useRef<{ layout: CardLayout; span: ViewSpan } | null>(null)
  const latest = useRef(layout)
  latest.current = layout
  const { columns } = layout
  const rowHeight = layout.blocks[0]?.rowHeight ?? 0
  const wanted = useRef(preferred)
  if (preferred) wanted.current = preferred
  useLayoutEffect(() => {
    const node = box.current
    const viewport = viewportOf(node)
    if (!node || !viewport) return
    const before = last.current
    if (before && before.layout.columns > 0 && rowHeight > 0) {
      const old = before.layout
      const changed = old.columns !== columns || old.blocks[0]?.rowHeight !== rowHeight
      const top = changed ? anchoredTop(old, latest.current, before.span, wanted.current) : null
      if (top !== null) viewport.scrollTop += top - spanIn(node, viewport).top
    }
    last.current = { layout: latest.current, span: spanIn(node, viewport) }
  }, [box, columns, rowHeight])
  useEffect(() => {
    if (last.current) last.current.layout = latest.current
  })
  useEffect(() => {
    const node = box.current
    const viewport = viewportOf(node)
    if (!node || !viewport) return
    const note = () => {
      if (last.current && last.current.layout.columns === latest.current.columns)
        last.current = { layout: latest.current, span: spanIn(node, viewport) }
    }
    viewport.addEventListener('scroll', note, { passive: true })
    return () => viewport.removeEventListener('scroll', note)
  }, [box])
}
