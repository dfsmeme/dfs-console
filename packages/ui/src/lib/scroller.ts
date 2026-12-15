import { insetOf } from './view-layout'

const CLEARANCE = 16

export function scrollerOf(element: Element) {
  for (let node = element.parentElement; node; node = node.parentElement)
    if (/(auto|scroll)/.test(getComputedStyle(node).overflowY)) return node
  return null
}

export function uncover(element: Element, bottom = element.getBoundingClientRect().bottom) {
  const scroller = scrollerOf(element)
  if (!scroller) return
  const inset = insetOf(scroller)
  if (!inset) return
  const coverTop = scroller.getBoundingClientRect().bottom - inset
  const covered = bottom + CLEARANCE - coverTop
  const room = element.getBoundingClientRect().top - scroller.getBoundingClientRect().top
  if (covered > 0 && room > 0) scroller.scrollTop += Math.min(covered, room)
}
