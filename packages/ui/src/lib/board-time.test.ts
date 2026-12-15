import { describe, expect, it } from 'vitest'
import { findMatches, itemCode, timeCode, timeRange } from './board-time'
import { groupHandoff } from './group-handoff'
import { itemTitle, overlapOf } from './shot-span'

describe('两张表共用的编号、时间和定位', () => {
  it('编号至少两位，时间四舍五入到秒，估的带各自的记号', () => {
    expect([itemCode('S', 0), itemCode('P', 99)]).toEqual(['S01', 'P100'])
    expect([timeCode(65.4), timeCode(65.4, '~')]).toEqual(['01:05', '~01:05'])
    expect([timeRange(1, 3, '≈'), timeRange(3, 3)]).toEqual(['≈00:01–00:03', ''])
  })

  it('定位认编号、时间点和字，没有时长的不认时间', () => {
    const target = { letter: 'S', at: 11, start: 60, end: 70, timed: true, texts: ['点开卡片', 'card_2'] }
    for (const query of ['', '12', 's12', 'S12', '1:05', '01:00', '卡片', 'CARD'])
      expect(findMatches(target, query)).toBe(true)
    for (const query of ['1', 'P12', '1:10', '没有']) expect(findMatches(target, query)).toBe(false)
    expect(findMatches({ ...target, timed: false }, '1:05')).toBe(false)
  })

  it('同一组不管勾选先后都是同一张卡', () => {
    expect(groupHandoff('shots', ['a', 'b'])).toBe(groupHandoff('shots', ['b', 'a']))
    expect(groupHandoff('shots', ['a', 'b'])).not.toBe(groupHandoff('shots', ['a', 'c']))
  })

  it('重叠只算选中的分镜，口播开头压成一行，没有口播用分镜名', () => {
    const spans = [
      { panel: 'p1', start: 10, end: 12.04 },
      { panel: 'p2', start: 12.04, end: 13 },
    ]
    expect(overlapOf(spans, new Set(['p1']))).toEqual({ start: 10, end: 12.04, seconds: 2 })
    expect(overlapOf(spans, new Set(['p1', 'p2']))).toEqual({ start: 10, end: 13, seconds: 3 })
    expect(overlapOf(spans, new Set(['p9']))).toBeNull()
    expect([itemTitle('第一句\n第二句', 'x'), itemTitle(' ', '开场')]).toEqual(['第一句 第二句', '开场'])
  })
})
