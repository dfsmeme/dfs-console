import { describe, expect, it } from 'vitest'
import { columnCount, tableColumns } from './table-columns'

describe('列表视图按宽度留哪几列', () => {
  it('够宽时全有，项目只在要写项目时有', () => {
    expect(tableColumns(1000, true)).toEqual({
      kindLabel: true,
      duration: true,
      resolution: true,
      added: true,
      project: true,
    })
    expect(tableColumns(1000, false).project).toBe(false)
    expect(columnCount(tableColumns(1000, true))).toBe(9)
  })

  it('窄了依次藏项目、分辨率、时长，最窄只留缩略图、名字、种类圆点和大小', () => {
    expect(tableColumns(800, true)).toMatchObject({ project: false, resolution: true })
    expect(tableColumns(700, true)).toMatchObject({ resolution: false, duration: true })
    expect(tableColumns(600, true)).toMatchObject({ duration: false, added: true, kindLabel: true })
    expect(tableColumns(340, true)).toEqual({
      kindLabel: false,
      duration: false,
      resolution: false,
      added: false,
      project: false,
    })
    expect(columnCount(tableColumns(340, true))).toBe(5)
  })
})
