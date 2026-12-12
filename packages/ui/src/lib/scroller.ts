import { insetOf } from './view-layout'

export const PICKED_BAR_ATTR = 'data-picked-bar'
const CLEARANCE = 16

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
