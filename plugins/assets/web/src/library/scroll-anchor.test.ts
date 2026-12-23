import { describe, expect, it } from 'vitest'
import { anchoredTop, type CardLayout } from './scroll-anchor'

const names = Array.from({ length: 60 }, (_, at) => `a${at}`)
const layout = (columns: number): CardLayout => ({
  columns,
  ids: [names],
  blocks: [{ head: 0, rows: Math.ceil(names.length / columns), rowHeight: 100, tail: 0 }],
})
const span = { top: 500, bottom: 1000 }

describe('列数变了以后的滚动位置', () => {
  it('选中的卡片看得到时，它在屏幕上的位置不变', () => {
    expect(anchoredTop(layout(5), layout(3), span, 'a30')).toBe(900)
  })

  it('没有选中或选中的不在屏幕上时，按第一张看得到的', () => {
    expect(anchoredTop(layout(5), layout(3), span, null)).toBe(800)
    expect(anchoredTop(layout(5), layout(3), span, 'a0')).toBe(800)
  })

  it('在顶上或卡片已不在时不动', () => {
    expect(anchoredTop(layout(5), layout(3), { top: 0, bottom: 500 }, 'a1')).toBeNull()
    expect(anchoredTop(layout(5), { ...layout(3), ids: [[]] }, span, 'a30')).toBeNull()
  })
})
