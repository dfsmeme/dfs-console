import { describe, expect, it } from 'vitest'
import { clampTime, clock, fitSegment, fractionOf, loopTarget, seekKeyTarget, timeAt } from './player-time'

describe('播放控件的时间', () => {
  it('拖到哪就是哪，超出两头的夹回来，不知道时长时停在开头', () => {
    expect(timeAt(0.25, 8)).toBe(2)
    expect(timeAt(1.5, 8)).toBe(8)
    expect(timeAt(0.5, null)).toBe(0)
    expect(clampTime(-1, 8)).toBe(0)
    expect(clampTime(12, null)).toBe(12)
    expect(fractionOf(2, 8)).toBe(0.25)
    expect(fractionOf(9, 8)).toBe(1)
    expect(fractionOf(3, Number.NaN)).toBe(0)
  })

  it('时间写到十分之一秒，过一小时带小时', () => {
    expect(clock(0)).toBe('0:00.0')
    expect(clock(8.04)).toBe('0:08.0')
    expect(clock(65.25)).toBe('1:05.3')
    expect(clock(3723.4)).toBe('1:02:03.4')
  })

  it('←→ 走一秒，Shift 走十秒，Home、End 到两头；别的键不管', () => {
    expect(seekKeyTarget('ArrowRight', false, 2, 8)).toBe(3)
    expect(seekKeyTarget('ArrowLeft', true, 2, 8)).toBe(0)
    expect(seekKeyTarget('ArrowRight', true, 2, 8)).toBe(8)
    expect(seekKeyTarget('Home', false, 5, 8)).toBe(0)
    expect(seekKeyTarget('End', false, 5, 8)).toBe(8)
    expect(seekKeyTarget('End', false, 5, null)).toBe(5)
    expect(seekKeyTarget('a', false, 5, 8)).toBeNull()
  })
})

describe('循环一段', () => {
  it('超出时长的截到时长，整段在外面的标出来', () => {
    expect(fitSegment({ start: 10, end: 20 }, 100)).toEqual({ start: 10, end: 20, cut: false, outside: false })
    expect(fitSegment({ start: 90, end: 120 }, 100)).toEqual({ start: 90, end: 100, cut: true, outside: false })
    expect(fitSegment({ start: 110, end: 120 }, 100)).toMatchObject({ outside: true })
    expect(fitSegment({ start: 1, end: 2 }, null)).toMatchObject({ start: 1, end: 2, cut: false })
  })

  it('从这一段里播到末尾才回到开头，拖到后面接着放', () => {
    const segment = { start: 10, end: 20 }
    expect(loopTarget(19.9, 20.01, segment)).toBe(10)
    expect(loopTarget(15, 16, segment)).toBeNull()
    expect(loopTarget(25, 25.1, segment)).toBeNull()
    expect(loopTarget(19.9, 20.01, null)).toBeNull()
  })
})
