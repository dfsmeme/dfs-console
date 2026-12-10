import { describe, expect, it } from 'vitest'
import {
  clampTime,
  hullOf,
  loopTarget,
  percentOf,
  rangeMarks,
  rangesText,
  startOf,
  stepTime,
  timeAt,
  usedSpanText,
} from './solo'

describe('单独预览的区间', () => {
  const ranges = [
    { from: 2, to: 4 },
    { from: 12, to: 12 },
    { from: 15, to: 21 },
  ]

  it('打开时停在用到的第一段开头，循环整个用到的范围', () => {
    expect(startOf(ranges)).toBe(2)
    expect(startOf([])).toBe(0)
    expect(hullOf(ranges)).toEqual({ from: 2, to: 21 })
    expect(hullOf([])).toBeNull()
  })

  it('逐帧走按文件的帧率，不出文件两头', () => {
    expect(stepTime(2, 30, 1, 10)).toBeCloseTo(2 + 1 / 30)
    expect(stepTime(2.01, 25, -1, 10)).toBeCloseTo(1.96)
    expect(stepTime(0, 30, -1, 10)).toBe(0)
    expect(stepTime(10, 30, 1, 10)).toBe(10)
    expect(stepTime(1, 0, 1, null)).toBeCloseTo(1 + 1 / 30)
    expect(clampTime(-1, null)).toBe(0)
  })

  it('循环：放过了结尾或在开头之前就回到开头', () => {
    const loop = { from: 2, to: 4 }
    expect(loopTarget(3, loop)).toBeNull()
    expect(loopTarget(4, loop)).toBe(2)
    expect(loopTarget(1, loop)).toBe(2)
    expect(loopTarget(1.97, loop)).toBeNull()
    expect(loopTarget(5, null)).toBeNull()
    expect(loopTarget(5, { from: 3, to: 3 })).toBeNull()
  })

  it('拖动条上的位置和标出的几段', () => {
    expect(timeAt(0.5, 30)).toBe(15)
    expect(timeAt(2, 30)).toBe(30)
    expect(timeAt(0.5, null)).toBe(0)
    expect(percentOf(15, 30)).toBe(50)
    const marks = rangeMarks(ranges, 40)
    expect(marks[0]).toEqual({ left: 5, width: 5, point: false })
    expect(marks[1]?.point).toBe(true)
    expect(marks[1]?.width).toBeGreaterThan(0)
    expect(rangeMarks(ranges, null)).toEqual([])
    expect(rangesText(ranges)).toBe('2.0 – 4.0 秒、第 12.0 秒（定格）、15.0 – 21.0 秒')
  })

  it('文件放完以后定格：段截到文件长度，后面写定格几秒', () => {
    expect(rangesText([{ from: 0, to: 2, holdFrames: 24 }], 30)).toBe('0.0 – 2.0 秒，之后定格 0.8 秒')
    expect(rangesText([{ from: 2, to: 2, holdFrames: 30 }], 30)).toBe('文件最后一帧（第 2.0 秒），定格 1.0 秒')
    expect(usedSpanText({ from: 0, to: 38.23, holdFrames: 227.1 }, 30)).toBe('0:00.0 – 0:38.2，之后定格 7.6 秒')
    expect(usedSpanText({ from: 38.23, to: 38.23, holdFrames: 30 }, 30)).toBe('文件最后一帧 0:38.2，定格 1.0 秒')
    expect(usedSpanText({ from: 1, to: 3 }, 30)).toBe('0:01.0 – 0:03.0')
  })
})
