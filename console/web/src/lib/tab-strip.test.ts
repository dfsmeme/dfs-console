import { describe, expect, it } from 'vitest'
import {
  cappedWidths,
  essentialWidth,
  otherRange,
  planStrip,
  planWithMenu,
  SHARED_TABS_MIN,
  type StripSizes,
  sharedBudget,
  sharedCap,
  stepTab,
  TAB_NAME_KEEP,
  TAB_NAME_MAX,
  TAB_NAME_SHORT,
  VIEW_TOOLS_MIN,
  VIEW_TOOLS_ROOM,
  WHEEL_LINE,
  WHEEL_PAGE,
  wheelToScroll,
} from './tab-strip'

const tab = (width: number) => ({ width, name: width - 18 })
const total = (widths: readonly number[], gap = 2) =>
  widths.reduce((sum, width) => sum + width, 0) + gap * (widths.length - 1)
const fixed = 68 + 8

function sizes(others: number[], active: number | null, pinned = true): StripSizes {
  return {
    gap: 4,
    buttons: 32 + 4 + 32,
    pinnedFull: pinned ? 190 : 0,
    pinnedCompact: pinned ? 110 : 0,
    others: others.map(tab),
    otherGap: 2,
    active,
  }
}

describe('滚轮在标签间切换', () => {
  const wheel = { deltaX: 0, deltaY: 30, deltaMode: 0, ctrlKey: false }

  it('像素、行、页', () => {
    expect(wheelToScroll(wheel, 300)).toBe(30)
    expect(wheelToScroll({ ...wheel, deltaY: 3, deltaMode: WHEEL_LINE }, 300)).toBe(48)
    expect(wheelToScroll({ ...wheel, deltaY: 1, deltaMode: WHEEL_PAGE }, 300)).toBe(300)
  })

  it('横着划取横向的，按着 Ctrl 是缩放不动', () => {
    expect(wheelToScroll({ ...wheel, deltaX: -40 }, 300)).toBe(-40)
    expect(wheelToScroll({ ...wheel, ctrlKey: true }, 300)).toBe(0)
  })

  it('一次切一个，到头不绕回', () => {
    expect(stepTab(0, 50, 4)).toBe(1)
    expect(stepTab(0, -50, 4)).toBe(0)
    expect(stepTab(3, 50, 4)).toBe(3)
  })
})

describe('其余标签放得下几个', () => {
  it('从起点往右放，放满为止', () => {
    expect(otherRange([60, 60, 60, 60], 2, 130, null, 0)).toEqual({ first: 0, last: 1 })
  })

  it('当前标签在后面时窗口挪过去，包住它', () => {
    expect(otherRange([60, 60, 60, 60], 2, 130, 3, 0)).toEqual({ first: 2, last: 3 })
  })

  it('当前标签在前面时从它开始', () => {
    expect(otherRange([60, 60, 60, 60], 2, 130, 0, 2)).toEqual({ first: 0, last: 1 })
  })

  it('滚到最后时往左补满', () => {
    expect(otherRange([60, 60, 60, 60], 2, 130, null, 3)).toEqual({ first: 2, last: 3 })
  })

  it('一个都放不下时只留当前的', () => {
    expect(otherRange([60, 300], 2, 100, 1, 0)).toEqual({ first: 1, last: 1 })
    expect(otherRange([60, 300], 2, 0, null, 0)).toEqual({ first: 0, last: -1 })
  })
})

describe('主窗口固定在最左', () => {
  it('放得下时主窗口带名字，其余全看得见', () => {
    const plan = planStrip(sizes([60, 60], 0), 600, 0)
    expect(plan).toMatchObject({ compact: false, first: 0, last: 1, hidden: 0, cap: null, activeCap: null })
    expect(plan.width).toBe(68 + 8 + 190 + 122)
  })

  it('其余标签缩到最短也放不下时收进"⋯"，主窗口不让位', () => {
    const plan = planStrip(sizes([60, 60, 60, 60, 60], null), 268, 0)
    expect(plan.compact).toBe(false)
    expect(plan.hidden).toBe(5)
    expect(plan.view).toBe(0)
  })

  it('当前是被挤的标签时它照样看得见，计数是其余的', () => {
    const plan = planStrip(sizes([60, 60, 60, 60, 60], 4), 340, 0)
    expect(plan.compact).toBe(false)
    expect(plan).toMatchObject({ first: 4, last: 4, hidden: 4 })
  })

  it('主窗口加当前标签放不下时主窗口只显示图标', () => {
    const plan = planStrip(sizes([60, 60, 60, 60, 60], 4), 300, 0)
    expect(plan.compact).toBe(true)
    expect(plan.first).toBeLessThanOrEqual(4)
    expect(plan.last).toBe(4)
    expect(plan.width).toBeLessThanOrEqual(300)
  })

  it('当前标签太长时名字收窄，最窄留一截', () => {
    const plan = planStrip(sizes([60, 190], 1), 280, 0)
    expect(plan.compact).toBe(true)
    expect(plan).toMatchObject({ first: 1, last: 1, hidden: 1 })
    expect(plan.activeCap).toBe(172 - (190 - (280 - 76 - 110)))
    expect(plan.width).toBeLessThanOrEqual(280)
    const tiny = planStrip(sizes([190], 0), 200, 0)
    expect(tiny.activeCap).toBe(TAB_NAME_SHORT)
  })

  it('没有主窗口开着时只有其余标签', () => {
    const plan = planStrip(sizes([60, 60, 60], 2, false), 200, 0)
    expect(plan.compact).toBe(false)
    expect(plan).toMatchObject({ first: 1, last: 2, hidden: 1 })
  })

  it('只有主窗口时没有收起的', () => {
    const plan = planStrip(sizes([], null), 268, 0)
    expect(plan).toMatchObject({ compact: false, hidden: 0, view: 0 })
  })
})

describe('其余标签先缩短名字，缩到最短再收', () => {
  const wide = [120, 120, 120, 120]

  it('地方够时照旧全名', () => {
    const plan = planStrip(sizes(wide, null), fixed + 190 + total(wide), 0)
    expect(plan).toMatchObject({ cap: null, hidden: 0 })
  })

  it('不够时几个标签一起缩到同一个宽度，都看得见', () => {
    const room = total(wide) - 80
    const plan = planStrip(sizes(wide, null), fixed + 190 + room, 0)
    expect(plan).toMatchObject({ compact: false, first: 0, last: 3, hidden: 0 })
    expect(plan.cap).toBe(102 - 20)
    expect(plan.view).toBeLessThanOrEqual(room)
  })

  it('名字短的不缩，长的缩到一样长', () => {
    const tabs = sizes([50, 190, 160], null).others
    const plan = planStrip(sizes([50, 190, 160], null), fixed + 190 + 300, 0)
    expect(plan.hidden).toBe(0)
    expect(plan.cap).toBe(Math.floor((300 - 4 - 50 - 36) / 2))
    const widths = cappedWidths(tabs, null, plan.cap)
    expect(widths[0]).toBe(50)
    expect(widths[1]).toBe(widths[2])
    expect(plan.view).toBeLessThanOrEqual(300)
  })

  it('一起缩的上限怎么算', () => {
    expect(sharedCap([], 2, 0, null)).toBeNull()
    expect(sharedCap(sizes([60, 60], null).others, 2, 200, null)).toBeNull()
    expect(sharedCap(sizes([200], 0).others, 2, 100, 0)).toBe(Number.NEGATIVE_INFINITY)
    expect(sharedCap(sizes([50, 50], null).others, 2, 60, null)).toBeLessThan(TAB_NAME_SHORT)
    expect(sharedCap(sizes([100, 100, 200], 2).others, 2, 200 + 2 + 2 + 2 * 78, 2)).toBe(78 - 18)
  })

  it('"⋯"带上数字的前后也连着变', () => {
    const base = { ...sizes(wide, 1), buttons: 32 + 4 }
    const menu = { plain: 32, counted: 48 }
    let lastCap = 102
    let lastHidden = 0
    for (let budget = 900; budget >= 300; budget--) {
      const plan = planWithMenu(base, menu, () => budget, 0)
      const cap = plan.cap ?? 102
      expect(cap).toBeLessThanOrEqual(lastCap)
      expect(cap).toBeGreaterThanOrEqual(TAB_NAME_SHORT)
      expect(plan.hidden).toBeGreaterThanOrEqual(lastHidden)
      expect(plan.width).toBeLessThanOrEqual(budget + 1)
      lastCap = cap
      lastHidden = plan.hidden
    }
  })

  it('缩到最短还放不下才收，留下的按最短宽度排', () => {
    const short = 18 + TAB_NAME_SHORT
    const room = total([short, short, short, short]) - 1 - 2
    const plan = planStrip(sizes(wide, null), fixed + 190 + room, 0)
    expect(plan.cap).toBe(TAB_NAME_SHORT)
    expect(plan).toMatchObject({ first: 0, last: 2, hidden: 1 })
    expect(plan.view).toBe(total([short, short, short]))
  })

  it('宽度一点点变时缩短是连着的，收起前后最短宽度不跳', () => {
    let last = 102
    for (let room = total(wide); room >= 0; room--) {
      const plan = planStrip(sizes(wide, null), fixed + 190 + room, 0)
      const cap = plan.cap ?? 102
      expect(cap).toBeLessThanOrEqual(last)
      expect(cap).toBeGreaterThanOrEqual(TAB_NAME_SHORT)
      expect(last - cap).toBeLessThanOrEqual(1)
      last = cap
    }
  })

  it('当前标签最后缩：别的缩短、收起时它保持全名', () => {
    const shrinking = planStrip(sizes(wide, 3), fixed + 190 + total(wide) - 60, 0)
    expect(shrinking).toMatchObject({ hidden: 0, activeCap: null })
    expect(shrinking.cap).toBe(102 - 20)
    const hiding = planStrip(sizes(wide, 3), fixed + 190 + 120 + 2 + 18 + TAB_NAME_SHORT, 0)
    expect(hiding).toMatchObject({ first: 2, last: 3, hidden: 2, activeCap: null, cap: TAB_NAME_SHORT })
    const alone = planStrip(sizes(wide, 3), fixed + 190 + 120 - 5, 0)
    expect(alone).toMatchObject({ first: 3, last: 3, hidden: 3, activeCap: 102 - 5, compact: false })
  })

  it('当前标签留得比别的长，先缩到这一截主窗口才改图标', () => {
    const keep = 18 + TAB_NAME_KEEP
    const kept = planStrip(sizes(wide, 3), fixed + 190 + keep, 0)
    expect(kept).toMatchObject({ compact: false, activeCap: TAB_NAME_KEEP })
    expect(TAB_NAME_KEEP).toBeGreaterThan(TAB_NAME_SHORT)
    const compact = planStrip(sizes(wide, 3), fixed + 190 + keep - 2, 0)
    expect(compact).toMatchObject({ compact: true, activeCap: TAB_NAME_KEEP, hidden: 3 })
  })

  it('长名字不管挤不挤都有上限', () => {
    const long = { width: 18 + 600, name: 600 }
    const plan = planStrip({ ...sizes([], null), others: [long] }, 2000, 0)
    expect(plan.view).toBe(18 + TAB_NAME_MAX)
    const active = planStrip({ ...sizes([], null), others: [long], active: 0 }, 2000, 0)
    expect(active.view).toBe(18 + TAB_NAME_MAX)
    expect(essentialWidth({ ...sizes([], null), others: [long], active: 0 }, 'full')).toBe(
      fixed + 190 + 18 + TAB_NAME_MAX,
    )
  })
})

describe('视图在窗口栏放工具时给标签多宽', () => {
  it('窄的照旧最多 268，主窗口、当前标签放不下时再加宽', () => {
    expect(sharedBudget(700, sizes([60], null))).toBe(SHARED_TABS_MIN)
    const longActive = sizes([180], 0)
    expect(sharedBudget(700, longActive)).toBe(essentialWidth(longActive, 'full'))
  })

  it('宽屏给视图留出工具的位置，其余都给标签', () => {
    expect(sharedBudget(1600, sizes([60], null))).toBe(1600 - VIEW_TOOLS_ROOM)
  })

  it('工具放不到最少的宽度时当前标签先缩，缩到留的那一截主窗口才改图标', () => {
    const long = { ...sizes([], null), others: [{ width: 194, name: 176 }], active: 0 }
    expect(sharedBudget(620, long)).toBe(fixed + 190 + 194)
    const squeezed = sharedBudget(600, long)
    expect(squeezed).toBe(600 - VIEW_TOOLS_MIN)
    const plan = planStrip(long, squeezed, 0)
    expect(plan).toMatchObject({ compact: false, activeCap: 176 - 20 })
    const keep = essentialWidth(long, 'keep')
    expect(planStrip(long, sharedBudget(keep + VIEW_TOOLS_MIN, long), 0)).toMatchObject({
      compact: false,
      activeCap: TAB_NAME_KEEP,
    })
    const compact = sharedBudget(keep + VIEW_TOOLS_MIN - 1, long)
    expect(compact).toBe(Math.max(SHARED_TABS_MIN, essentialWidth(long, 'compact')))
    expect(planStrip(long, compact, 0)).toMatchObject({ compact: true, activeCap: TAB_NAME_KEEP })
  })

  it('拖着改宽度时当前标签的名字只变窄不弹回', () => {
    const many = sizes([120, 120, 190, 120], 2)
    let last = Number.POSITIVE_INFINITY
    let wasCompact = false
    for (let available = 1400; available >= 300; available--) {
      const plan = planStrip(many, sharedBudget(available, many), 0)
      const name = plan.activeCap ?? 172
      expect(name).toBeLessThanOrEqual(last)
      if (wasCompact) expect(plan.compact).toBe(true)
      wasCompact = plan.compact
      last = name
    }
    expect(wasCompact).toBe(true)
  })
})

describe('"⋯"带数字时变宽', () => {
  const noMenu = (others: number[], active: number | null) => {
    const base = sizes(others, active)
    return { ...base, buttons: 32 + 4 }
  }

  it('都放得下时按不带数字的宽度排', () => {
    const plan = planWithMenu(noMenu([60], 0), { plain: 32, counted: 48 }, () => 600, 0)
    expect(plan.hidden).toBe(0)
    expect(plan.width).toBe(36 + 32 + 8 + 190 + 60)
  })

  it('有收起的时按带数字的宽度排，和真画出来的一样', () => {
    const menu = { plain: 32, counted: 48 }
    const plan = planWithMenu(noMenu([60, 60, 60], null), menu, () => 300, 0)
    const settled = planStrip({ ...noMenu([60, 60, 60], null), buttons: 36 + 48 }, 300, 0)
    expect(plan).toEqual(settled)
    expect(plan.hidden).toBeGreaterThan(0)
  })
})
