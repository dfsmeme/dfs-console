import { type RefObject, useLayoutEffect, useRef, useState } from 'react'
import { scrollerOf } from './picked-bar'
import { CLAMP_ATTR } from './table-cells'

export const FOLD_ROOT_ATTR = 'data-fold-root'
export const FOLDED_ATTR = 'data-folded'
const GROW_MS = 200

export function rowOf(id: string) {
  return document.getElementById(`item-${id}`) ?? document.getElementById(`panel-${id}`)
}

function ownParts(row: Element, attr: string) {
  return [...row.querySelectorAll(`[${attr}]`)].filter((part) => part.closest(`[${FOLD_ROOT_ATTR}]`) === row)
}

function cutOff(element: Element) {
  return element.scrollHeight > element.clientHeight + 1 || element.scrollWidth > element.clientWidth + 1
}

export function hasMore(row: Element) {
  return (
    ownParts(row, CLAMP_ATTR).some(cutOff) ||
    ownParts(row, FOLDED_ATTR).some((part) => part.getClientRects().length === 0)
  )
}

function reducedMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

const ANCHOR_FRESH_MS = 1500

export class Anchor {
  private id: string | null = null
  private top = 0
  private at = 0

  set(id: string) {
    this.id = id
    this.at = performance.now()
    this.record()
  }

  setFrom(target: EventTarget | null) {
    const row = target instanceof Element ? target.closest<HTMLElement>(`[${FOLD_ROOT_ATTR}]`) : null
    const id = row?.dataset.shot ?? row?.dataset.panel
    if (id) this.set(id)
  }

  private row() {
    return this.id ? rowOf(this.id) : null
  }

  follows(element: Element) {
    const row = this.row()
    return Boolean(
      row && !element.contains(row) && element.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING,
    )
  }

  private record() {
    const row = this.row()
    if (row) this.top = row.getBoundingClientRect().top
  }

  private hold() {
    const row = this.row()
    const scroller = row && scrollerOf(row)
    if (!row || !scroller) return
    const moved = row.getBoundingClientRect().top - this.top
    if (Math.abs(moved) >= 1) scroller.scrollTop += moved
    this.top = row.getBoundingClientRect().top
  }

  holdFor(ms: number) {
    if (performance.now() - this.at > ANCHOR_FRESH_MS) this.record()
    this.hold()
    const until = performance.now() + ms
    const step = () => {
      this.hold()
      if (performance.now() < until) requestAnimationFrame(step)
    }
    requestAnimationFrame(step)
  }
}

function grow(element: HTMLElement, from: number, anchor: Anchor) {
  for (const running of element.getAnimations()) if (running.id === 'row-grow') running.cancel()
  const to = element.getBoundingClientRect().height
  if (Math.abs(to - from) < 1) return
  const animation = element.animate(
    [
      { height: `${from}px`, overflow: 'hidden' },
      { height: `${to}px`, overflow: 'hidden' },
    ],
    { duration: GROW_MS, easing: 'ease-out' },
  )
  animation.id = 'row-grow'
  if (anchor.follows(element)) anchor.holdFor(GROW_MS + 40)
}

export function useRowFold(ref: RefObject<HTMLElement | null>, trigger: string, anchor: Anchor) {
  const [more, setMore] = useState(false)
  const height = useRef<number | null>(null)
  const shown = useRef(trigger)

  useLayoutEffect(() => {
    const element = ref.current
    if (!element) return
    height.current = element.getBoundingClientRect().height
    const observer = new ResizeObserver(() => {
      height.current = element.getBoundingClientRect().height
      setMore(hasMore(element))
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [ref])

  useLayoutEffect(() => {
    const element = ref.current
    if (!element) return
    setMore(hasMore(element))
    if (shown.current === trigger) return
    shown.current = trigger
    const from = height.current
    if (from !== null && !reducedMotion()) grow(element, from, anchor)
    height.current = element.getBoundingClientRect().height
  })

  return more
}
