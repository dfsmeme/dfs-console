import { describe, expect, it } from 'vitest'
import { moveEdge, rangeBetween, snapFrame } from './time-range'

describe('选一段时间', () => {
  it('离边 6 像素以内吸过去', () => {
    expect(snapFrame(97, [0, 100, 200], 2)).toBe(100)
    expect(snapFrame(96, [0, 100, 200], 2)).toBe(96)
  })

  it('往回拖也行，至少一帧，不出片子', () => {
    expect(rangeBetween(80, 20, 300)).toEqual({ from: 20, to: 80 })
    expect(rangeBetween(50, 50, 300)).toEqual({ from: 50, to: 51 })
    expect(rangeBetween(300, 300, 300)).toEqual({ from: 299, to: 300 })
  })

  it('调一头不越过另一头', () => {
    expect(moveEdge({ from: 10, to: 20 }, 'from', 50, 300)).toEqual({ from: 19, to: 20 })
    expect(moveEdge({ from: 10, to: 20 }, 'to', 900, 300)).toEqual({ from: 10, to: 300 })
  })
})
