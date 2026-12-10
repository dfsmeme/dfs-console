import { describe, expect, it } from 'vitest'
import { stripColumns, stripLayout } from './material-strip'

describe('配图素材一串小图', () => {
  it('竖屏一排七个，横屏一排四个，大小一样', () => {
    expect(stripColumns(1080, 1920)).toBe(7)
    expect(stripColumns(1920, 1080)).toBe(4)
    expect(stripColumns(1080, 1080)).toBe(4)
  })

  it('配图素材这一格变宽了一排多放几张，最窄按 12rem 算', () => {
    expect(stripColumns(1080, 1920, 20)).toBe(11)
    expect(stripColumns(1920, 1080, 20)).toBe(7)
    expect(stripColumns(1080, 1920, 8)).toBe(7)
  })

  it('最多两排，放不下的留一格写 +N', () => {
    expect(stripLayout(14, 7, false)).toEqual({ shown: 14, rest: 0 })
    expect(stripLayout(16, 7, false)).toEqual({ shown: 13, rest: 3 })
    expect(stripLayout(3, 7, false)).toEqual({ shown: 3, rest: 0 })
  })

  it('每行末尾常驻一格"+"，不为它多占一排，放不下时"+N"排在它前面', () => {
    expect(stripLayout(0, 7, true)).toEqual({ shown: 0, rest: 0 })
    expect(stripLayout(6, 7, true)).toEqual({ shown: 6, rest: 0 })
    expect(stripLayout(7, 7, true)).toEqual({ shown: 5, rest: 2 })
    expect(stripLayout(8, 7, true)).toEqual({ shown: 8, rest: 0 })
    expect(stripLayout(13, 7, true)).toEqual({ shown: 13, rest: 0 })
    expect(stripLayout(14, 7, true)).toEqual({ shown: 12, rest: 2 })
    expect(stripLayout(20, 7, true)).toEqual({ shown: 12, rest: 8 })
  })
})
