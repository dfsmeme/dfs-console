import { describe, expect, it } from 'vitest'
import { blockHeight, rowTop, scrollToShow, visibleRows } from './row-window'

const blocks = [
  { head: 40, rows: 100, rowHeight: 50, tail: 10 },
  { head: 40, rows: 0, rowHeight: 50, tail: 0 },
  { head: 40, rows: 20, rowHeight: 50, tail: 10 },
]

describe('只画看得到的行', () => {
  it('每一段各画露出来的那几行', () => {
    expect(blockHeight(blocks[0] as (typeof blocks)[0])).toBe(5050)
    expect(visibleRows(blocks, { top: 0, bottom: 500 })).toEqual([
      { from: 0, to: 10 },
      { from: 0, to: 0 },
      { from: 0, to: 0 },
    ])
    expect(visibleRows(blocks, { top: 4900, bottom: 5400 })).toEqual([
      { from: 97, to: 100 },
      { from: 0, to: 0 },
      { from: 0, to: 6 },
    ])
  })

  it('滚过头也不越界', () => {
    const ranges = visibleRows(blocks, { top: 9000, bottom: 9500 })
    expect(ranges.every(({ from, to }) => from === to)).toBe(true)
  })

  it('跳到一行：看得到就不动，看不到时滚到边上或中间', () => {
    const top = rowTop(blocks, { block: 2, row: 3 })
    expect(top).toBe(5050 + 40 + 40 + 150)
    expect(scrollToShow({ top: 5000, bottom: 5500 }, { top, height: 50 }, true)).toBeNull()
    expect(scrollToShow({ top: 0, bottom: 500 }, { top, height: 50 }, false)).toBe(top + 50 - 500)
    expect(scrollToShow({ top: 6000, bottom: 6500 }, { top, height: 50 }, false)).toBe(top)
    expect(scrollToShow({ top: 0, bottom: 500 }, { top, height: 50 }, true)).toBe(top - 225)
  })
})
