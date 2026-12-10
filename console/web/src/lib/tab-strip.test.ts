import { describe, expect, it } from 'vitest'
import {
  fitTabCap,
  overflows,
  revealDelta,
  TAB_EDGE_MARGIN,
  TAB_EDGE_SOLID,
  TAB_GAP,
  TAB_NAME_FLOOR,
  TAB_NAME_MAX,
  TAB_REVEAL_MARGIN,
  type TabBox,
  type TabWindow,
  tabEdgeMask,
  tabEdges,
  tabWindow,
  WHEEL_LINE,
  WHEEL_PAGE,
  wheelToScroll,
} from './tab-strip'

const view = { left: 100, right: 400 }

describe('当前标签滚进可见范围', () => {
  it('整个看得见时不动', () => {
    expect(revealDelta(view, { left: 170, right: 280 })).toBe(0)
  })

  it('在右边看不见时往右滚，留出渐隐的那一段', () => {
    expect(revealDelta(view, { left: 380, right: 460 })).toBe(460 + TAB_REVEAL_MARGIN - 400)
  })

  it('在左边看不见时往左滚', () => {
    expect(revealDelta(view, { left: 40, right: 120 })).toBe(40 - TAB_REVEAL_MARGIN - 100)
  })

  it('贴着边、被渐隐盖住一点也滚出来', () => {
    expect(revealDelta(view, { left: 300, right: 390 })).toBe(390 + TAB_REVEAL_MARGIN - 400)
  })

  it('标签比可见范围还宽时左边对齐，不来回跳', () => {
    expect(revealDelta(view, { left: 500, right: 900 })).toBe(400)
  })

  it('可见范围只比标签宽一点时两边平分剩下的', () => {
    expect(revealDelta(view, { left: 380, right: 660 })).toBe(660 + 10 - 400)
  })
})

describe('标签栏放不下', () => {
  it('差一个像素以内算放得下', () => {
    expect(overflows(401, 400)).toBe(false)
    expect(overflows(402, 400)).toBe(true)
  })
})

describe('竖着的滚轮横着滚标签栏', () => {
  const wheel = { deltaX: 0, deltaY: 30, deltaMode: 0, ctrlKey: false }

  it('像素', () => {
    expect(wheelToScroll(wheel, 300)).toBe(30)
  })

  it('按行、按页换成像素', () => {
    expect(wheelToScroll({ ...wheel, deltaY: 3, deltaMode: WHEEL_LINE }, 300)).toBe(48)
    expect(wheelToScroll({ ...wheel, deltaY: 1, deltaMode: WHEEL_PAGE }, 300)).toBe(300)
  })

  it('本来就横着的（触控板）和按着 Ctrl 缩放的不管', () => {
    expect(wheelToScroll({ ...wheel, deltaX: 40 }, 300)).toBe(0)
    expect(wheelToScroll({ ...wheel, ctrlKey: true }, 300)).toBe(0)
  })
})

const IDLE = 42
const CURRENT = 64

function chip(name: number, extra = IDLE) {
  return { width: name + extra, name }
}

function roomFor(tabs: readonly { width: number }[]) {
  return tabs.reduce((sum, tab) => sum + tab.width, 0) + TAB_GAP * (tabs.length - 1)
}

describe('放不下时先收窄长的名字，收到下限就横着滚', () => {
  it('放得下时不收', () => {
    const tabs = [chip(28), chip(57), chip(28, CURRENT)]
    expect(fitTabCap(tabs, roomFor(tabs))).toBeNull()
    expect(fitTabCap(tabs, roomFor(tabs) - 1)).toBeNull()
  })

  it('只收最长的，收到刚好放得下，短的不动', () => {
    const tabs = [chip(28), chip(57), chip(150), chip(172)]
    expect(fitTabCap(tabs, roomFor(tabs) - 10)).toBe(162)
  })

  it('几个一样长的一起收', () => {
    const tabs = [chip(28), chip(170), chip(170)]
    expect(fitTabCap(tabs, roomFor(tabs) - 20)).toBe(160)
  })

  it('当前标签给 × 留的地方照实算，别的标签不留', () => {
    const tabs = [chip(150), chip(150, CURRENT)]
    expect(fitTabCap(tabs, 150 + IDLE + 150 + CURRENT + TAB_GAP - 20)).toBe(140)
  })

  it('最窄收到下限，常见长度的文件名放得下', () => {
    expect(TAB_NAME_FLOOR).toBeGreaterThanOrEqual(117)
    const tabs = [chip(28), chip(170), chip(170)]
    const atFloor = roomFor(tabs) - 2 * (170 - TAB_NAME_FLOOR)
    expect(fitTabCap(tabs, atFloor)).toBe(TAB_NAME_FLOOR)
    expect(fitTabCap(tabs, atFloor - 1)).toBe(TAB_NAME_FLOOR)
    expect(fitTabCap(tabs, 200)).toBe(TAB_NAME_FLOOR)
  })

  it('名字都不比下限长时不收，直接横着滚', () => {
    const tabs = [28, 57, 64, 117, 65, 73, 52].map((name) => chip(name)).concat(chip(28, CURRENT))
    expect(fitTabCap(tabs, 500)).toBeNull()
  })

  it('窗口宽的时候，每个名字都不比窗口窄的时候短', () => {
    const tabs = [28, 57, 64, 117, 65, 73, 172, 161, 132].map((name) => chip(name)).concat(chip(28, CURRENT))
    const shown = (room: number) => {
      const cap = fitTabCap(tabs, room) ?? TAB_NAME_MAX
      return tabs.map((tab) => Math.min(tab.name, cap))
    }
    let before = shown(150)
    for (let room = 151; room <= roomFor(tabs) + 50; room++) {
      const now = shown(room)
      now.forEach((width, index) => {
        expect(width).toBeGreaterThanOrEqual(before[index] ?? 0)
      })
      before = now
    }
  })
})

describe('两端还有标签时', () => {
  it('滚到哪一头就那一头没有渐隐', () => {
    expect(tabEdges(0, 900, 300)).toEqual({ start: false, end: true })
    expect(tabEdges(200, 900, 300)).toEqual({ start: true, end: true })
    expect(tabEdges(600, 900, 300)).toEqual({ start: true, end: false })
    expect(tabEdges(0, 300, 300)).toEqual({ start: false, end: false })
  })

  it('只在还有标签的那一头：箭头底下透明，接着渐隐 20px', () => {
    expect(tabEdgeMask({ start: false, end: false })).toBeUndefined()
    expect(tabEdgeMask({ start: true, end: false })).toBe(
      'linear-gradient(to right, transparent 0, transparent 24px, #000 44px, #000 100%)',
    )
    expect(tabEdgeMask({ start: false, end: true })).toBe(
      'linear-gradient(to right, #000 0, #000 calc(100% - 44px), transparent calc(100% - 24px), transparent 100%)',
    )
    expect(tabEdgeMask({ start: true, end: true })).toBe(
      'linear-gradient(to right, transparent 0, transparent 24px, #000 44px, #000 calc(100% - 44px), transparent calc(100% - 24px), transparent 100%)',
    )
  })
})

function boxes(widths: readonly number[], active: number | null = null): TabBox[] {
  let left = 0
  return widths.map((width, index) => {
    const box = { left, right: left + width, start: left + 10, end: left + width - (index === active ? 8 : 10) }
    left += width + TAB_GAP
    return box
  })
}

function expectWhole(tabs: readonly TabBox[], found: TabWindow | null, available: number) {
  if (!found) throw new Error('没有找到停的位置')
  expect(found.width).toBeLessThanOrEqual(available + 1)
  const end = tabs[tabs.length - 1]?.right ?? 0
  const startArrow = found.scroll > 1
  const endArrow = found.scroll + found.width < end - 1
  const crispFrom = found.scroll + (startArrow ? TAB_EDGE_MARGIN : 0)
  const crispTo = found.scroll + found.width - (endArrow ? TAB_EDGE_MARGIN : 0)
  const hiddenBefore = found.scroll + (startArrow ? TAB_EDGE_SOLID : 0)
  const hiddenAfter = found.scroll + found.width - (endArrow ? TAB_EDGE_SOLID : 0)
  for (const tab of tabs) {
    const crisp = tab.start >= crispFrom - 1 && tab.end <= crispTo + 1
    const hidden = tab.end <= hiddenBefore + 1 || tab.start >= hiddenAfter - 1
    expect(crisp || hidden).toBe(true)
  }
}

function shown(tabs: readonly TabBox[], found: TabWindow | null) {
  if (!found) return []
  return tabs.flatMap((tab, index) =>
    tab.start >= found.scroll + (found.scroll > 1 ? TAB_EDGE_SOLID : 0) && tab.end <= found.scroll + found.width
      ? [index]
      : [],
  )
}

describe('放不下时停在整个的标签上，边上不露半截字也不留空白', () => {
  const widths = [88, 88, 131, 133, 150, 176, 147, 119]

  it('放得下时不管', () => {
    expect(tabWindow(boxes([88, 88]), 400, 0, 0)).toBeNull()
  })

  it('在开头时右边停在一个整的标签后面，剩下的宽度不要', () => {
    const tabs = boxes(widths, 0)
    const found = tabWindow(tabs, 500, 0, 0)
    expect(found?.scroll).toBe(0)
    expectWhole(tabs, found, 500)
    expect(shown(tabs, found)).toEqual([0, 1, 2, 3])
    expect(found?.width).toBe((tabs[3]?.end ?? 0) + TAB_EDGE_MARGIN)
  })

  it('当前标签在最后时滚到头，左边从一个整的标签开始', () => {
    const tabs = boxes(widths, 7)
    const found = tabWindow(tabs, 575, 0, 7)
    expectWhole(tabs, found, 575)
    expect(shown(tabs, found)).toEqual([5, 6, 7])
    expect((found?.scroll ?? 0) + (found?.width ?? 0)).toBe(tabs[7]?.right)
  })

  it('只差一点就露全的标签露全，不藏起来', () => {
    const tabs = boxes(widths, null)
    const cutSlightly = (tabs[3]?.start ?? 0) - TAB_EDGE_MARGIN + 10
    const found = tabWindow(tabs, 500, cutSlightly, null)
    expectWhole(tabs, found, 500)
    expect(shown(tabs, found)[0]).toBe(3)
  })

  it('大半已经滚出去的标签藏到箭头底下', () => {
    const tabs = boxes(widths, null)
    const mostlyGone = (tabs[3]?.start ?? 0) - TAB_EDGE_MARGIN + 110
    const found = tabWindow(tabs, 500, mostlyGone, null)
    expectWhole(tabs, found, 500)
    expect(shown(tabs, found)[0]).toBe(4)
  })

  it('当前标签看得见时停下来也还看得见', () => {
    const tabs = boxes(widths, 4)
    for (let scroll = 0; scroll <= 700; scroll += 37) {
      const found = tabWindow(tabs, 480, scroll, 4)
      expectWhole(tabs, found, 480)
      expect(shown(tabs, found)).toContain(4)
    }
  })

  it('哪个位置停下都只露整个的标签', () => {
    for (const available of [330, 400, 541, 575, 700, 863]) {
      const tabs = boxes(widths, 2)
      for (let scroll = 0; scroll <= 1100; scroll += 23)
        expectWhole(tabs, tabWindow(tabs, available, scroll, null), available)
    }
  })

  it('手机上当前标签在最后时，左边也从一个整的标签开始', () => {
    const tabs = boxes([70, 99, 106, 159, 107, 115, 94, 92], 7)
    const found = tabWindow(tabs, 302, 0, 7)
    expectWhole(tabs, found, 302)
    expect(shown(tabs, found)).toEqual([6, 7])
    expect((found?.scroll ?? 0) + (found?.width ?? 0)).toBe(tabs[7]?.right)
  })

  it('当前标签连同两头的箭头都放不下时，它从左边整个露出来', () => {
    const tabs = boxes([70, 99, 240, 106, 159], 2)
    const found = tabWindow(tabs, 260, 0, 2)
    expect(found?.scroll).toBe((tabs[2]?.start ?? 0) - TAB_EDGE_MARGIN)
    expect(found?.width).toBeLessThanOrEqual(260)
  })
})
