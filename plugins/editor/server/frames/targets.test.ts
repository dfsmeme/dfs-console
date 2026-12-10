import { describe, expect, it } from 'vitest'
import { describeTarget, frameOf, pickComposition, stillScale, stillSize } from './targets.ts'

const main = { id: 'Main', width: 1080, height: 1920, fps: 30, durationInFrames: 900 }

describe('选合成', () => {
  it('没指定时用 Main，没有 Main 用第一个', () => {
    expect(pickComposition(['Intro', 'Main'], null)).toEqual({ ok: true, id: 'Main' })
    expect(pickComposition(['Long', 'LongFxTest'], null)).toEqual({ ok: true, id: 'Long' })
  })

  it('指定的合成不存在时列出现有的', () => {
    expect(pickComposition(['A', 'B'], 'C')).toEqual({ ok: false, message: '没有合成 C，现有的合成：A、B' })
  })

  it('一个合成都没有时说明', () => {
    expect(pickComposition([], null).ok).toBe(false)
  })
})

describe('帧号和秒数换成帧', () => {
  it('帧号原样用，范围是 0 到时长减一', () => {
    expect(frameOf({ frame: 0 }, main)).toEqual({ ok: true, frame: 0 })
    expect(frameOf({ frame: 899 }, main)).toEqual({ ok: true, frame: 899 })
    expect(frameOf({ frame: 900 }, main)).toEqual({ ok: false, frame: 900, error: '帧 900 超出合成范围（0–899）' })
  })

  it('秒数按 fps 换成帧号、向下取整', () => {
    expect(frameOf({ seconds: 4 }, main)).toEqual({ ok: true, frame: 120 })
    expect(frameOf({ seconds: 4.0499 }, main)).toEqual({ ok: true, frame: 121 })
    expect(frameOf({ seconds: 0.1 }, { fps: 30, durationInFrames: 900 })).toEqual({ ok: true, frame: 3 })
    expect(frameOf({ seconds: 2.5 }, { fps: 29.97, durationInFrames: 900 })).toEqual({ ok: true, frame: 74 })
  })

  it('浮点误差不会让整秒落到前一帧', () => {
    expect(frameOf({ seconds: 0.7 }, { fps: 30, durationInFrames: 900 })).toEqual({ ok: true, frame: 21 })
  })

  it('超出时长的秒数报错并写出总时长', () => {
    const result = frameOf({ seconds: 30 }, main)
    expect(result.ok).toBe(false)
    expect(!result.ok && result.error).toBe('第 30 秒超出合成时长（共 30 秒，最后一帧是 899）')
  })

  it('负数、小数帧号、非数字都报错', () => {
    expect(frameOf({ frame: -1 }, main).ok).toBe(false)
    expect(frameOf({ frame: 1.5 }, main).ok).toBe(false)
    expect(frameOf({ seconds: Number.NaN }, main).ok).toBe(false)
    expect(frameOf({ seconds: -0.5 }, main).ok).toBe(false)
  })

  it('描述请求的那一帧', () => {
    expect(describeTarget({ frame: 12 })).toBe('帧 12')
    expect(describeTarget({ seconds: 1.5 })).toBe('第 1.5 秒')
  })
})

describe('图片尺寸', () => {
  it('长边缩到 960，不放大', () => {
    expect(stillSize(main, stillScale(main, 960))).toEqual({ width: 540, height: 960 })
    expect(stillSize({ width: 1920, height: 1080 }, stillScale({ width: 1920, height: 1080 }, 960))).toEqual({
      width: 960,
      height: 540,
    })
    expect(stillScale({ width: 640, height: 360 }, 960)).toBe(1)
  })
})
