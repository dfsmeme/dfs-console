import { type RefObject, useLayoutEffect, useState } from 'react'

export interface RowBlock {
  head: number
  rows: number
  rowHeight: number
  tail: number
}

export interface RowRange {
  from: number
  to: number
}

export interface ViewSpan {
  top: number
  bottom: number
}

export function blockHeight(block: RowBlock) {
  return block.head + block.rows * block.rowHeight + block.tail
}

export function visibleRows(blocks: readonly RowBlock[], view: ViewSpan): RowRange[] {
  let start = 0
  return blocks.map((block) => {
    const first = start + block.head
    start += blockHeight(block)
    if (block.rows === 0 || block.rowHeight <= 0) return { from: 0, to: 0 }
    const clamp = (row: number) => Math.min(block.rows, Math.max(0, row))
    const from = clamp(Math.floor((view.top - first) / block.rowHeight))
    const to = clamp(Math.ceil((view.bottom - first) / block.rowHeight))
    return { from, to: Math.max(from, to) }
  })
}

export function rowTop(blocks: readonly RowBlock[], at: { block: number; row: number }) {
  const before = blocks.slice(0, at.block).reduce((sum, block) => sum + blockHeight(block), 0)
  const block = blocks[at.block]
  return block ? before + block.head + at.row * block.rowHeight : before
}

export function scrollToShow(span: ViewSpan, row: { top: number; height: number }, centered: boolean) {
  if (row.top >= span.top && row.top + row.height <= span.bottom) return null
  if (centered) return Math.max(0, row.top - (span.bottom - span.top - row.height) / 2)
  return row.top < span.top ? row.top : row.top + row.height - (span.bottom - span.top)
}

const OVERSCAN = 600
const STEP = 200

export function viewportOf(node: Element | null) {
  return node?.closest<HTMLElement>('[data-slot="scroll-area-viewport"]') ?? null
}

export function spanIn(node: HTMLElement, viewport: HTMLElement): ViewSpan {
  const top = viewport.getBoundingClientRect().top - node.getBoundingClientRect().top
  return { top, bottom: top + viewport.clientHeight }
}

export function useViewSpan(ref: RefObject<HTMLElement | null>): ViewSpan {
  const [span, setSpan] = useState<ViewSpan>(() => ({ top: -OVERSCAN, bottom: window.innerHeight + OVERSCAN }))
  useLayoutEffect(() => {
    const node = ref.current
    const viewport = viewportOf(node)
    if (!node || !viewport) return
    const measure = () => {
      const seen = spanIn(node, viewport)
      const top = Math.floor(seen.top / STEP) * STEP - OVERSCAN
      const bottom = Math.ceil(seen.bottom / STEP) * STEP + OVERSCAN
      setSpan((current) => (current.top === top && current.bottom === bottom ? current : { top, bottom }))
    }
    measure()
    viewport.addEventListener('scroll', measure, { passive: true })
    const observer = new ResizeObserver(measure)
    observer.observe(viewport)
    observer.observe(node)
    return () => {
      viewport.removeEventListener('scroll', measure)
      observer.disconnect()
    }
  }, [ref])
  return span
}
