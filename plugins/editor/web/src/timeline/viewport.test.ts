import { describe, expect, it } from 'vitest'
import { rowOffsets, rowWindow, scrollWindow } from './viewport'

describe('只渲染看得见的部分', () => {
  it('横向：视野两边各留四分之一到半屏，滚动不到四分之一屏时窗口不变', () => {
    expect(scrollWindow(0, 1000)).toEqual({ left: -250, right: 1500 })
    expect(scrollWindow(240, 1000)).toEqual({ left: -250, right: 1500 })
    expect(scrollWindow(260, 1000)).toEqual({ left: 0, right: 1750 })
    for (const scrollLeft of [0, 130, 499, 501, 3333]) {
      const window = scrollWindow(scrollLeft, 1000)
      expect(window.left).toBeLessThanOrEqual(scrollLeft - 250)
      expect(window.right).toBeGreaterThanOrEqual(scrollLeft + 1000 + 250)
    }
  })

  it('纵向：只取和视野相交的轨道', () => {
    const offsets = rowOffsets([22, 22, 36, 28, 28])
    expect(offsets).toEqual([0, 22, 44, 80, 108, 136])
    expect(rowWindow(offsets, 0, 30)).toEqual({ first: 0, end: 2 })
    expect(rowWindow(offsets, 50, 90)).toEqual({ first: 2, end: 4 })
    expect(rowWindow(offsets, -100, 1000)).toEqual({ first: 0, end: 5 })
    expect(rowWindow(offsets, 200, 300)).toEqual({ first: 5, end: 5 })
  })
})
