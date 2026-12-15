import { describe, expect, it } from 'vitest'
import { type GridPart, shelfGrid } from './shelf-grid'

const styles = (count: number): GridPart => ({ type: 'style', count, titled: false })
const columnsAt = (width: number, height: number, count: number) =>
  shelfGrid(width, height, [styles(count)])[0]?.columns

describe('卡片排几列', () => {
  it('条数少时放大到刚好铺得下', () => {
    expect(columnsAt(760, 790, 3)).toBe(2)
    expect(columnsAt(1180, 960, 3)).toBe(2)
    expect(columnsAt(760, 790, 1)).toBe(1)
  })

  it('条数多时一屏看得到十几条', () => {
    expect(columnsAt(760, 790, 40)).toBe(3)
    expect(columnsAt(1180, 960, 40)).toBe(5)
  })

  it('手机上照样两列，再窄一列', () => {
    expect(columnsAt(390, 600, 40)).toBe(2)
    expect(columnsAt(240, 600, 40)).toBe(1)
  })

  it('手机上几条时占满一列，容许滚一点', () => {
    expect(columnsAt(390, 736, 3)).toBe(1)
    expect(columnsAt(390, 736, 5)).toBe(2)
  })

  it('两段一起放得下才放大，效果比风格窄', () => {
    const [style, effect] = shelfGrid(760, 790, [styles(8), { type: 'effect', count: 8, titled: true }])
    expect(effect?.columns).toBeGreaterThan(style?.columns ?? 0)
  })
})
