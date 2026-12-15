import { describe, expect, it } from 'vitest'
import { cardGrid } from './card-grid'
import { thumbFit } from './thumb-fit'

describe('卡片墙', () => {
  it('越宽列越多，手机上放两列，没有宽度时不出错', () => {
    expect(cardGrid(390).columns).toBe(2)
    expect(cardGrid(1200).columns).toBeGreaterThan(cardGrid(700).columns)
    expect(cardGrid(2400).columns).toBeGreaterThan(cardGrid(1200).columns)
    expect(cardGrid(0)).toMatchObject({ columns: 1, imageHeight: 0 })
  })

  it('横图铺满，方图和竖图完整放下，长截图从顶上看起', () => {
    expect(thumbFit(1920, 1080)).toBe('cover')
    expect(thumbFit(1080, 1080)).toBe('contain')
    expect(thumbFit(1080, 1920)).toBe('contain')
    expect(thumbFit(3440, 1080)).toBe('contain')
    expect(thumbFit(1080, 9000)).toBe('top')
    expect(thumbFit(null, null)).toBe('cover')
  })
})
