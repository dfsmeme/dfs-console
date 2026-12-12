import { describe, expect, it } from 'vitest'
import { fitHeader, headerFits, rowWidth } from './header-fit'

const widths = { title: 60, counts: 90, fixed: [100], actions: [150, 110, 80], icon: 28 }

describe('顶栏放不下时一样样收', () => {
  it('先去掉计数，再从后往前收成图标，最后收进菜单', () => {
    expect(headerFits(3).map(({ counts, labels, inline }) => [counts, labels, inline])).toEqual([
      [true, 3, 3],
      [false, 3, 3],
      [false, 2, 3],
      [false, 1, 3],
      [false, 0, 3],
      [false, 0, 1],
    ])
  })

  it('每一步的宽度是各块加上 6px 的间距', () => {
    expect(headerFits(3).map((fit) => rowWidth(fit, widths))).toEqual([654, 558, 506, 424, 302, 268])
  })

  it('挑放得下的第一步，都放不下用最后一步', () => {
    expect(fitHeader(654, widths)).toMatchObject({ counts: true })
    expect(fitHeader(557, widths)).toMatchObject({ counts: false, labels: 2 })
    expect(fitHeader(100, widths)).toMatchObject({ labels: 0, inline: 1 })
  })

  it('顶栏常备菜单时，“⋯”一直占一格', () => {
    expect(rowWidth({ counts: true, labels: 3, inline: 3 }, { ...widths, menu: true })).toBe(688)
    expect(rowWidth({ counts: false, labels: 0, inline: 1 }, { ...widths, menu: true })).toBe(268)
  })
})
