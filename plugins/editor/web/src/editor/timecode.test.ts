import { describe, expect, it } from 'vitest'
import { clampFrame, clockSeconds, clockSpan, clockTime, durationText, fitContain, timecode } from './timecode'

describe('timecode', () => {
  it('按帧率换算成 HH:MM:SS:FF', () => {
    expect(timecode(0, 30)).toBe('00:00:00:00')
    expect(timecode(29, 30)).toBe('00:00:00:29')
    expect(timecode(30, 30)).toBe('00:00:01:00')
    expect(timecode(9289, 30)).toBe('00:05:09:19')
    expect(timecode(3600 * 25 + 24, 25)).toBe('01:00:00:24')
  })

  it('非整数帧率不出现越界的帧号', () => {
    for (let frame = 0; frame < 200; frame++) {
      const ff = Number(timecode(frame, 29.97).slice(-2))
      expect(ff).toBeLessThan(30)
    }
  })
})

describe('clockTime', () => {
  it('写成 分:秒.十分之一秒', () => {
    expect(clockTime(0, 30)).toBe('0:00.0')
    expect(clockTime(1769, 30)).toBe('0:59.0')
    expect(clockTime(1767, 30)).toBe('0:58.9')
    expect(clockTime(9289, 30)).toBe('5:09.6')
  })

  it('四舍五入进位到下一分钟，不出现 60 秒', () => {
    expect(clockSeconds(59.96)).toBe('1:00.0')
    expect(clockSeconds(119.99)).toBe('2:00.0')
  })

  it('超过一小时写小时', () => {
    expect(clockSeconds(3725.25)).toBe('1:02:05.3')
  })

  it('起止用同一种写法，结束写不含的那一帧', () => {
    expect(clockSpan(1769, 2232, 30)).toBe('0:59.0 – 1:14.4')
  })
})

describe('durationText', () => {
  it('时长写一位小数的秒', () => {
    expect(durationText(15.433)).toBe('15.4 秒')
    expect(durationText(3)).toBe('3.0 秒')
    expect(durationText(38.25)).toBe('38.3 秒')
    expect(durationText(0.05)).toBe('0.1 秒')
    expect(durationText(38.25).replace(' 秒', '')).toBe(clockSeconds(38.25).slice(2))
  })
})

describe('clampFrame', () => {
  it('限制在 0 到最后一帧之间并取整', () => {
    expect(clampFrame(-5, 100)).toBe(0)
    expect(clampFrame(150, 100)).toBe(99)
    expect(clampFrame(12.6, 100)).toBe(13)
    expect(clampFrame(Number.NaN, 100)).toBe(0)
  })
})

describe('fitContain', () => {
  it('横屏放进竖长的区域，按宽缩放，不裁切', () => {
    expect(fitContain(960, 1000, 1920, 1080)).toEqual({ width: 960, height: 540 })
  })

  it('竖屏放进横长的区域，按高缩放，不裁切', () => {
    expect(fitContain(1600, 900, 1080, 1920)).toEqual({ width: 506, height: 900 })
  })

  it('区域为空时返回 0', () => {
    expect(fitContain(0, 500, 1920, 1080)).toEqual({ width: 0, height: 0 })
  })
})
