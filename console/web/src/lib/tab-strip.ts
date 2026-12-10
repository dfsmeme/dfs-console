export const TAB_EDGE_SOLID = 24
export const TAB_EDGE_FADE = 20
export const TAB_EDGE_MARGIN = TAB_EDGE_SOLID + TAB_EDGE_FADE
export const TAB_REVEAL_MARGIN = TAB_EDGE_MARGIN
export const TAB_OVERFLOW_TOLERANCE = 1
export const TAB_PAGE_SHARE = 0.75
export const TAB_NAME_MAX = 176
export const TAB_NAME_FLOOR = 120
export const TAB_GAP = 2

export interface Span {
  left: number
  right: number
}

export function revealDelta(view: Span, item: Span, margin = TAB_REVEAL_MARGIN) {
  const room = view.right - view.left
  if (item.right - item.left >= room) return item.left - view.left
  const pad = Math.max(0, Math.min(margin, (room - (item.right - item.left)) / 2))
  if (item.left - pad < view.left) return item.left - pad - view.left
  if (item.right + pad > view.right) return item.right + pad - view.right
  return 0
}

export function overflows(scrollWidth: number, clientWidth: number) {
  return scrollWidth - clientWidth > TAB_OVERFLOW_TOLERANCE
}

export interface TabWidth {
  width: number
  name: number
}

export function fitTabCap(tabs: readonly TabWidth[], room: number, floor = TAB_NAME_FLOOR, gap = TAB_GAP) {
  const names = tabs.map((tab) => tab.name)
  const fixed = tabs.reduce((sum, tab) => sum + tab.width - tab.name, 0) + gap * Math.max(0, tabs.length - 1)
  const space = room - fixed
  const total = names.reduce((sum, name) => sum + name, 0)
  if (total <= space + TAB_OVERFLOW_TOLERANCE) return null
  const sorted = [...names].sort((a, b) => a - b)
  let rest = space
  for (const [index, name] of sorted.entries()) {
    const level = rest / (sorted.length - index)
    if (name >= level) {
      const cap = Math.max(floor, Math.floor(level))
      return cap < (sorted[sorted.length - 1] ?? 0) ? cap : null
    }
    rest -= name
  }
  return null
}

export const WHEEL_LINE = 1
export const WHEEL_PAGE = 2
const LINE_PX = 16

export function wheelToScroll(
  event: { deltaX: number; deltaY: number; deltaMode: number; ctrlKey: boolean },
  pageWidth: number,
) {
  if (event.ctrlKey || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return 0
  if (event.deltaMode === WHEEL_LINE) return event.deltaY * LINE_PX
  if (event.deltaMode === WHEEL_PAGE) return event.deltaY * pageWidth
  return event.deltaY
}

export interface TabEdges {
  start: boolean
  end: boolean
}

export function tabEdges(scrollLeft: number, scrollWidth: number, clientWidth: number): TabEdges {
  return {
    start: scrollLeft > TAB_OVERFLOW_TOLERANCE,
    end: scrollWidth - clientWidth - scrollLeft > TAB_OVERFLOW_TOLERANCE,
  }
}

export function tabEdgeMask(edges: TabEdges) {
  if (!edges.start && !edges.end) return undefined
  const start = edges.start ? `transparent 0, transparent ${TAB_EDGE_SOLID}px, #000 ${TAB_EDGE_MARGIN}px` : '#000 0'
  const end = edges.end
    ? `#000 calc(100% - ${TAB_EDGE_MARGIN}px), transparent calc(100% - ${TAB_EDGE_SOLID}px), transparent 100%`
    : '#000 100%'
  return `linear-gradient(to right, ${start}, ${end})`
}

export const TAB_SETTLE_MS = 150

export interface TabBox extends Span {
  start: number
  end: number
}

export interface TabWindow {
  scroll: number
  width: number
}

function clear(before: TabBox, after: TabBox) {
  return after.start - before.end >= TAB_EDGE_FADE - TAB_OVERFLOW_TOLERANCE
}

function windowFrom(tabs: readonly TabBox[], first: number, scroll: number, available: number) {
  const last = tabs.length - 1
  const end = tabs[last]?.right ?? 0
  if (end - scroll <= available + TAB_OVERFLOW_TOLERANCE) return { width: end - scroll, through: last }
  for (let through = last - 1; through >= first; through--) {
    const tab = tabs[through]
    const next = tabs[through + 1]
    if (!tab || !next || !clear(tab, next)) continue
    const width = tab.end - scroll + TAB_EDGE_MARGIN
    if (width <= available + TAB_OVERFLOW_TOLERANCE) return { width, through }
  }
  return null
}

export function tabWindow(
  tabs: readonly TabBox[],
  available: number,
  scroll: number,
  keep: number | null,
): TabWindow | null {
  const end = tabs[tabs.length - 1]?.right ?? 0
  if (end <= available + TAB_OVERFLOW_TOLERANCE) return null
  const candidates: (TabWindow & { first: number })[] = []
  tabs.forEach((tab, first) => {
    const previous = tabs[first - 1]
    const at = first === 0 ? 0 : tab.start - TAB_EDGE_MARGIN
    if (first > 0 && (at <= TAB_OVERFLOW_TOLERANCE || !previous || !clear(previous, tab))) return
    const found = windowFrom(tabs, first, at, available)
    if (!found || (keep !== null && (keep < first || keep > found.through))) return
    candidates.push({ scroll: at, width: found.width, first })
  })
  const best = candidates.sort(
    (a, b) => Math.abs(a.scroll - scroll) - Math.abs(b.scroll - scroll) || b.width - a.width,
  )[0]
  if (best) return { scroll: best.scroll, width: best.width }
  const kept = keep === null ? undefined : tabs[keep]
  if (!kept) return null
  const at = keep === 0 ? 0 : Math.max(0, kept.start - TAB_EDGE_MARGIN)
  return { scroll: at, width: Math.min(available, end - at) }
}
