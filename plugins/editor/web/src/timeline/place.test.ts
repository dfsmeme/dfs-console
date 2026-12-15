import { describe, expect, it } from 'vitest'
import type { PanelSpan } from './panels'
import { anchorFrame, anchorOf, placeParams, rangeFrames, readPlace } from './place'

const fps = 30
const span = (id: string, from: number, to: number) => ({ code: id, from, to, shot: { id } }) as unknown as PanelSpan
const spans = [span('s1', 0, 90), span('s2', 90, 300)]

describe('一段时间记成哪个镜头加几秒', () => {
  it('开头记在所在的镜头，结尾落在镜头边上时记在前一个镜头', () => {
    expect(anchorOf(spans, 105, fps)).toBe('s2+0.5')
    expect(anchorOf(spans, 90, fps)).toBe('s2+0')
    expect(anchorOf(spans, 90, fps, true)).toBe('s1+3')
    expect(anchorOf([], 45, fps)).toBe('1.5')
  })

  it('镜头往后挪了跟着走，变短装不下时停在镜头结尾，镜头没了找不到', () => {
    const moved = [span('s1', 0, 150), span('s2', 150, 180)]
    expect(anchorFrame(moved, 's2+0.5', fps, 180)).toBe(165)
    expect(anchorFrame(moved, 's2+5', fps, 180)).toBe(180)
    expect(anchorFrame(moved, 's9+1', fps, 180)).toBeNull()
    expect(rangeFrames(moved, { kind: 'range', from: 's1+1', to: 's2+5' }, fps, 180)).toEqual({ from: 30, to: 180 })
  })

  it('没有镜头时按秒数，超出片长找不到', () => {
    expect(anchorFrame([], '1.5', fps, 90)).toBe(45)
    expect(anchorFrame([], '9', fps, 90)).toBeNull()
    expect(anchorFrame([], '', fps, 90)).toBeNull()
  })
})

describe('定位参数', () => {
  it('写出去再读回来是同一处', () => {
    for (const place of [
      { kind: 'shot', id: 's1' },
      { kind: 'motion', id: 'm1' },
      { kind: 'clip', path: 'clips/a.mp4', at: 's1+1' },
      { kind: 'range', from: 's1+1', to: 's2+2' },
      { kind: 'moment', at: '3.2' },
    ] as const)
      expect(readPlace(placeParams(place, 'Main'))).toEqual(place)
    expect(placeParams({ kind: 'shot', id: 's1' }, null)).toEqual({ shot: 's1' })
    expect(readPlace({ use: 'x' })).toBeNull()
  })
})
