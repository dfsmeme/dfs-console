export const TAB_TOLERANCE = 1
export const TAB_NAME_MAX = 176
export const TAB_NAME_SHORT = 40
export const TAB_NAME_KEEP = 96
export const SHARED_TABS_MIN = 268
export const SHARED_TABS_SHARE = 0.56
export const VIEW_TOOLS_ROOM = 520
export const VIEW_TOOLS_MIN = 160
export const TAB_WHEEL_STEP = 40
export const TAB_WHEEL_IDLE_MS = 250
export const MENU_COUNT_EXTRA = 16

export const WHEEL_LINE = 1
export const WHEEL_PAGE = 2
const LINE_PX = 16

export function wheelToScroll(
  event: { deltaX: number; deltaY: number; deltaMode: number; ctrlKey: boolean },
  pageWidth: number,
) {
  if (event.ctrlKey) return 0
  const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY
  if (event.deltaMode === WHEEL_LINE) return delta * LINE_PX
  if (event.deltaMode === WHEEL_PAGE) return delta * pageWidth
  return delta
}

export interface TabWidth {
  width: number
  name: number
}

export interface StripSizes {
  gap: number
  buttons: number
  pinnedFull: number
  pinnedCompact: number
  others: readonly TabWidth[]
  otherGap: number
  active: number | null
}

export interface StripPlan {
  compact: boolean
  first: number
  last: number
  cap: number | null
  activeCap: number | null
  view: number
  width: number
  hidden: number
}

function clampTab(tab: TabWidth): TabWidth {
  const name = Math.min(tab.name, TAB_NAME_MAX)
  return { width: tab.width - tab.name + name, name }
}

function clampSizes(sizes: StripSizes): StripSizes {
  return { ...sizes, others: sizes.others.map(clampTab) }
}

function fixedWidth(sizes: StripSizes) {
  return sizes.buttons + (sizes.pinnedFull > 0 ? sizes.gap : 0) + (sizes.others.length ? sizes.gap : 0)
}

function activeWidth(sizes: StripSizes, keep: boolean) {
  if (sizes.active === null) return 0
  const raw = sizes.others[sizes.active]
  if (!raw) return 0
  const tab = clampTab(raw)
  return keep ? tab.width - tab.name + Math.min(tab.name, TAB_NAME_KEEP) : tab.width
}

export type Essential = 'full' | 'keep' | 'compact'

export function essentialWidth(sizes: StripSizes, essential: Essential) {
  const pinned = essential === 'compact' ? sizes.pinnedCompact : sizes.pinnedFull
  return fixedWidth(sizes) + pinned + activeWidth(sizes, essential !== 'full')
}

export function sharedBudget(available: number, sizes: StripSizes) {
  const base = Math.max(Math.min(SHARED_TABS_MIN, available * SHARED_TABS_SHARE), available - VIEW_TOOLS_ROOM)
  const limit = available - VIEW_TOOLS_MIN
  const full = Math.max(base, essentialWidth(sizes, 'full'))
  if (full <= limit) return full
  if (essentialWidth(sizes, 'keep') <= limit) return Math.max(base, limit)
  return Math.min(available, Math.max(base, essentialWidth(sizes, 'compact')))
}

function span(widths: readonly number[], gap: number, first: number, last: number) {
  let total = 0
  for (let index = first; index <= last; index++) total += widths[index] ?? 0
  return total + gap * Math.max(0, last - first)
}

export function otherRange(
  widths: readonly number[],
  gap: number,
  room: number,
  active: number | null,
  start: number,
): { first: number; last: number } {
  const count = widths.length
  if (!count) return { first: 0, last: -1 }
  const fits = (first: number, last: number) => span(widths, gap, first, last) <= room + TAB_TOLERANCE
  if (active !== null && !fits(active, active)) return { first: active, last: active }
  let first = Math.min(Math.max(0, start), count - 1)
  if (active !== null && active < first) first = active
  let last = first - 1
  while (last + 1 < count && fits(first, last + 1)) last++
  if (active !== null && active > last) {
    last = active
    while (!fits(first, last)) first++
  }
  if (last === count - 1) while (first > 0 && fits(first - 1, last)) first--
  return { first, last }
}

export function cappedWidths(tabs: readonly TabWidth[], active: number | null, cap: number | null) {
  return tabs.map((tab, index) =>
    cap === null || index === active ? tab.width : tab.width - tab.name + Math.min(tab.name, cap),
  )
}

export function sharedCap(tabs: readonly TabWidth[], gap: number, room: number, active: number | null) {
  const over = span(cappedWidths(tabs, active, null), gap, 0, tabs.length - 1) - room
  if (over <= TAB_TOLERANCE) return null
  const names = tabs
    .filter((_, index) => index !== active)
    .map((tab) => tab.name)
    .sort((a, b) => b - a)
  let sum = 0
  for (let index = 0; index < names.length; index++) {
    sum += names[index] ?? 0
    const cap = (sum - over) / (index + 1)
    if (cap >= (names[index + 1] ?? Number.NEGATIVE_INFINITY)) return Math.floor(cap)
  }
  return Number.NEGATIVE_INFINITY
}

export function planStrip(raw: StripSizes, budget: number, start: number): StripPlan {
  const sizes = clampSizes(raw)
  const fixed = fixedWidth(sizes)
  const current = sizes.active === null ? undefined : sizes.others[sizes.active]
  const keep = activeWidth(sizes, true)
  const compact = sizes.pinnedFull > 0 && fixed + sizes.pinnedFull + keep > budget + TAB_TOLERANCE
  const pinned = compact ? sizes.pinnedCompact : sizes.pinnedFull
  const free = Math.max(0, budget - fixed - pinned)
  const room = compact && current ? Math.min(free, keep) : free
  const count = sizes.others.length
  const fitted = sharedCap(sizes.others, sizes.otherGap, room, sizes.active)
  const shrinks = fitted === null || fitted >= TAB_NAME_SHORT
  const cap = shrinks ? fitted : TAB_NAME_SHORT
  const widths = cappedWidths(sizes.others, sizes.active, cap)
  const { first, last } = shrinks
    ? { first: 0, last: count - 1 }
    : otherRange(widths, sizes.otherGap, room, sizes.active, start)
  let view = last < first ? 0 : span(widths, sizes.otherGap, first, last)
  let activeCap: number | null = null
  if (current && view > room + TAB_TOLERANCE) {
    activeCap = Math.max(TAB_NAME_SHORT, Math.floor(current.name - (current.width - room)))
    view = current.width - current.name + activeCap
  }
  return {
    compact,
    first,
    last,
    cap,
    activeCap,
    view,
    width: fixed + pinned + view,
    hidden: count - Math.max(0, last - first + 1),
  }
}

export function stepTab(index: number, delta: number, count: number) {
  return Math.min(Math.max(0, index + Math.sign(delta)), Math.max(0, count - 1))
}

export interface MenuWidths {
  plain: number
  counted: number
}

export function planWithMenu(
  sizes: StripSizes,
  menu: MenuWidths,
  budgetOf: (sizes: StripSizes) => number,
  start: number,
): StripPlan {
  const plain = { ...sizes, buttons: sizes.buttons + menu.plain }
  const plan = planStrip(plain, budgetOf(plain), start)
  if (!plan.hidden) return plan
  const counted = { ...sizes, buttons: sizes.buttons + menu.counted }
  return planStrip(counted, budgetOf(counted), start)
}
