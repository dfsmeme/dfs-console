import { describe, expect, it } from 'vitest'
import {
  FRAME_SECONDS,
  fitSegment,
  fractionOf,
  loopTarget,
  pastRange,
  scrubRange,
  seekKeyTarget,
  stepThrough,
  timeAt,
} from './player-time'

const whole = (to: number | null) => ({ from: 0, to })

describe('弹层里播素材的时间', () => {
  it('拖到哪就是哪，超出两头的夹回来，不知道时长时停在开头', () => {
    expect(timeAt(0.25, whole(8))).toBe(2)
    expect(timeAt(1.5, whole(8))).toBe(8)
    expect(timeAt(0.5, whole(null))).toBe(0)
    expect(fractionOf(9, whole(8))).toBe(1)
  })

  it('←→ 走一秒、Shift 十秒，逗号句号走一帧；别的键不管', () => {
    expect(seekKeyTarget('ArrowRight', false, 2, whole(8))).toBe(3)
    expect(seekKeyTarget('ArrowLeft', true, 2, whole(8))).toBe(0)
    expect(seekKeyTarget('.', false, 2, whole(8))).toBeCloseTo(2 + FRAME_SECONDS)
    expect(seekKeyTarget(',', false, 0, whole(8))).toBe(0)
    expect(seekKeyTarget('a', false, 5, whole(8))).toBeNull()
  })

  it('这一段放到结尾回到开头，超出素材的截到结尾、整段在外的写明', () => {
    expect(loopTarget(9.9, 10.02, { start: 4, end: 10 })).toBe(4)
    expect(loopTarget(10.2, 11, { start: 4, end: 10 })).toBeNull()
    expect(fitSegment({ start: 4, end: 20 }, 12)).toEqual({ start: 4, end: 12, outside: false })
    expect(fitSegment({ start: 14, end: 20 }, 12).outside).toBe(true)
  })

  it('左右换这一条的别的素材，两头接上', () => {
    expect(stepThrough(['a', 'b', 'c'], 2, 1)).toBe(0)
    expect(stepThrough(['a', 'b', 'c'], 0, -1)).toBe(2)
  })

  it('片段的进度条铺这一段、前后各多 2 秒，到素材头尾为止；整段时铺满素材', () => {
    const span = fitSegment({ start: 13.2, end: 16.9 }, 708)
    expect(scrubRange(span, 708, false)).toEqual({ from: 11.2, to: 18.9 })
    expect(scrubRange(span, 708, true)).toEqual({ from: 0, to: 708 })
    expect(scrubRange(fitSegment({ start: 1, end: 7 }, 8), 8, false)).toEqual({ from: 0, to: 8 })
    expect(scrubRange(span, null, false)).toEqual({ from: 11.2, to: 18.9 })
    expect(scrubRange(null, 708, false)).toEqual({ from: 0, to: 708 })
    expect(scrubRange(fitSegment({ start: 20, end: 30 }, 12), 12, false)).toEqual({ from: 0, to: 12 })
  })

  it('这一段的进度条上拖、按键不出这一段前后的范围，时间写素材里的真实时间', () => {
    const range = { from: 11.2, to: 18.9 }
    expect(timeAt(0, range)).toBe(11.2)
    expect(timeAt(1, range)).toBe(18.9)
    expect(timeAt(0.5, range)).toBeCloseTo(15.05)
    expect(fractionOf(13.2, range)).toBeCloseTo(2 / 7.7)
    expect(fractionOf(5, range)).toBe(0)
    expect(seekKeyTarget('ArrowLeft', true, 13, range)).toBe(11.2)
    expect(seekKeyTarget('End', false, 13, range)).toBe(18.9)
    expect(seekKeyTarget('Home', false, 13, range)).toBe(11.2)
  })

  it('放过这一段后面多出的 2 秒时算到头', () => {
    expect(pastRange(18.85, 18.92, { from: 11.2, to: 18.9 })).toBe(true)
    expect(pastRange(18.95, 19.1, { from: 11.2, to: 18.9 })).toBe(false)
    expect(pastRange(0, 5, { from: 0, to: null })).toBe(false)
  })
})
