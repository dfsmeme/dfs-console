import { describe, expect, it } from 'vitest'
import { NAME_MIN_WIDTH, NARROW_TABLE, nameWidth, projectTableLayout, showsHeader } from './project-table'

describe('全部项目的表格放不下时藏哪几列', () => {
  it('宽的时候几列都在，名字一列不少于 200', () => {
    const layout = projectTableLayout(1200, false)
    expect(layout).toEqual({ dir: true, threads: true, opened: true })
    expect(nameWidth(1200, layout)).toBeGreaterThanOrEqual(NAME_MIN_WIDTH)
  })

  it('先藏目录，再藏对话，最后藏最近打开', () => {
    expect(projectTableLayout(700, false)).toEqual({ dir: false, threads: true, opened: true })
    expect(projectTableLayout(536, false)).toEqual({ dir: false, threads: true, opened: true })
    expect(projectTableLayout(535, false)).toEqual({ dir: false, threads: false, opened: true })
    expect(projectTableLayout(440, false)).toEqual({ dir: false, threads: false, opened: true })
    expect(projectTableLayout(439, false)).toEqual(NARROW_TABLE)
  })

  it('按量出来的宽度定，名字一列放得下 200 就不藏', () => {
    for (const width of [400, 500, 640, 712, 800, 900, 1000, 1400]) {
      const layout = projectTableLayout(width, false)
      if (layout !== NARROW_TABLE) expect(nameWidth(width, layout)).toBeGreaterThanOrEqual(NAME_MIN_WIDTH)
    }
    const edge = 958
    expect(projectTableLayout(edge, false).dir).toBe(true)
    expect(projectTableLayout(edge - 1, false).dir).toBe(false)
  })

  it('手机布局只剩名字一列，不要表头', () => {
    expect(projectTableLayout(700, true)).toBe(NARROW_TABLE)
    expect(showsHeader(NARROW_TABLE)).toBe(false)
    expect(showsHeader({ dir: false, threads: false, opened: true })).toBe(true)
  })

  it('还没量出宽度时先当几列都在', () => {
    expect(projectTableLayout(null, false)).toEqual({ dir: true, threads: true, opened: true })
  })
})
