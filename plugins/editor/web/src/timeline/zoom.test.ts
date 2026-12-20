import { describe, expect, it } from 'vitest'
import {
  clampZoom,
  fitPixelsPerFrame,
  fitRange,
  followScroll,
  MAX_PIXELS_PER_FRAME,
  rulerStep,
  wheelZoomFactor,
  zoomAround,
} from './zoom'

describe('缩放', () => {
  it('全片：整片放进视野', () => {
    expect(fitPixelsPerFrame(929, 9290)).toBeCloseTo(0.1)
  })

  it('不比全片更小，不超过最大', () => {
    expect(clampZoom(0.01, 0.1)).toBe(0.1)
    expect(clampZoom(100, 0.1)).toBe(MAX_PIXELS_PER_FRAME)
  })

  it('以光标为中心：光标下那一帧不动', () => {
    const before = { pixelsPerFrame: 0.5, scrollLeft: 300, anchorX: 200 }
    const frameUnder = (before.scrollLeft + before.anchorX) / before.pixelsPerFrame
    const after = zoomAround({ ...before, nextPixelsPerFrame: 2, fit: 0.1 })
    expect(after.pixelsPerFrame).toBe(2)
    expect((after.scrollLeft + before.anchorX) / after.pixelsPerFrame).toBeCloseTo(frameUnder)
  })

  it('缩到最小时滚动不出负数', () => {
    expect(zoomAround({ pixelsPerFrame: 2, nextPixelsPerFrame: 0.01, fit: 0.1, scrollLeft: 10, anchorX: 500 })).toEqual(
      {
        pixelsPerFrame: 0.1,
        scrollLeft: 0,
      },
    )
  })

  it('滚轮往上放大，往下缩小', () => {
    expect(wheelZoomFactor(-100)).toBeGreaterThan(1)
    expect(wheelZoomFactor(100)).toBeLessThan(1)
    expect(wheelZoomFactor(-100) * wheelZoomFactor(100)).toBeCloseTo(1)
  })

  it('放大到一段：这一段占视野的大部分，居中', () => {
    const view = fitRange(2232, 2415, 1000, 0.1)
    const width = (2415 - 2232) * view.pixelsPerFrame
    expect(width).toBeCloseTo(940)
    expect(2232 * view.pixelsPerFrame - view.scrollLeft).toBeCloseTo(30)
  })
})

describe('播放时视野跟着播放头', () => {
  it('播放头在视野里不动，出了右边或左边就挪到四分之一处', () => {
    expect(followScroll({ x: 500, scrollLeft: 0, viewWidth: 1000 })).toBeNull()
    expect(followScroll({ x: 950, scrollLeft: 0, viewWidth: 1000 })).toBe(700)
    expect(followScroll({ x: 100, scrollLeft: 400, viewWidth: 1000 })).toBe(0)
  })
})

describe('刻度', () => {
  it('刻度之间至少 64 像素', () => {
    expect(rulerStep(0.134, 30)).toBe(30)
    expect(rulerStep(24, 30)).toBe(0.5)
    const fit = fitPixelsPerFrame(660, 1_080_000)
    expect(rulerStep(fit, 30) * 30 * fit).toBeGreaterThanOrEqual(64)
  })
})
