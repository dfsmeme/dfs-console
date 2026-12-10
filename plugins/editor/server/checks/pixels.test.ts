import { describe, expect, it } from 'vitest'
import { analysisSize, deadStretches, FrameAnalyzer, flashes } from './pixels.ts'
import type { FrameStat } from './types.ts'

function frame(width: number, height: number, value: number, corner = value) {
  const pixels = new Uint8Array(width * height).fill(value)
  pixels[0] = corner
  return pixels
}

function stats(means: number[], fps = 30, anchors?: number[]): FrameStat[] {
  return means.map((mean, index) => ({
    t: index / fps,
    mean,
    corners: [mean, mean, mean, mean],
    anchor: (anchors?.[index] ?? index) / fps,
  }))
}

describe('画面', () => {
  it('分析尺寸长边 256、两边都是偶数', () => {
    expect(analysisSize(1080, 1920)).toEqual({ width: 144, height: 256 })
    expect(analysisSize(1920, 1080)).toEqual({ width: 256, height: 144 })
  })

  it('算整体和四角（各边 20%）的平均亮度', () => {
    const size = { width: 10, height: 10 }
    const pixels = new Uint8Array(100).fill(100)
    for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) pixels[y * 10 + x] = 0
    const stat = new FrameAnalyzer(size).push(pixels, 0)
    expect(stat.corners).toEqual([0, 100, 100, 100])
    expect(stat.mean).toBeCloseTo(96, 5)
  })

  it('和这一段第一帧比，变了的像素不到千分之一算没动', () => {
    const size = { width: 100, height: 100 }
    const analyzer = new FrameAnalyzer(size)
    expect(analyzer.push(frame(100, 100, 50), 0).anchor).toBe(0)
    expect(analyzer.push(frame(100, 100, 50, 60), 0.1).anchor).toBe(0)
    const moved = frame(100, 100, 50)
    moved.fill(90, 0, 20)
    expect(analyzer.push(moved, 0.2).anchor).toBe(0.2)
  })

  it('死帧：同一个起点连着够久才算，按帧连续', () => {
    const anchors = [0, 0, 0, 0, 0, 0, 6, 7]
    expect(deadStretches(stats([1, 1, 1, 1, 1, 1, 1, 1], 3, anchors), 3, 2)).toEqual([{ from: 0, to: 2 }])
    expect(deadStretches(stats([1, 1, 1, 1, 1, 1, 1, 1], 3, anchors), 3, 2.5)).toEqual([])
  })

  it('闪是亮度突跳后很快变回来；只跳过去不回来的是切换', () => {
    const spike = flashes(stats([40, 40, 255, 40, 40]), 30, 40)
    expect(spike).toEqual([{ t: 2 / 30, delta: 215, back: expect.closeTo(1 / 30, 6) }])
    expect(flashes(stats([40, 40, 200, 200, 200, 200, 200, 200, 200, 200, 200]), 30, 40)).toEqual([])
    expect(flashes(stats([40, 60, 40]), 30, 40)).toEqual([])
  })
})
