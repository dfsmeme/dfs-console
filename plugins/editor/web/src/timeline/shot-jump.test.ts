import { describe, expect, it } from 'vitest'
import type { FrameTimeline } from '@/hyperframes/timeline-message'
import type { ObservedElement } from './observed'
import { compositionStarts, sequenceStarts, shotMissText, shotStart } from './shot-jump'

function sequence(name: string, spans: { from: number; to: number }[], kind = 'sequence'): ObservedElement {
  return {
    element: {
      key: `${kind}:${name}`,
      id: name,
      parentId: null,
      parentKey: null,
      kind: kind as ObservedElement['element']['kind'],
      name,
      from: spans[0]?.from ?? 0,
      to: spans[0]?.to ?? 0,
      src: null,
      media: null,
      loops: null,
      muted: false,
      at: null,
      outerAt: null,
    },
    spans,
    settled: true,
  }
}

describe('跳到镜头的开头', () => {
  it('Remotion：任意一层名字等于镜头 ID 的 Sequence，取最早实际挂着的那一段', () => {
    const observed = [
      sequence('p1', [{ from: 0, to: 120 }]),
      sequence('p1_s2', [
        { from: 150, to: 180 },
        { from: 60, to: 90 },
      ]),
      sequence('', [{ from: 0, to: 30 }]),
      sequence('p1_s3', [{ from: 10, to: 20 }], 'video'),
    ]
    const starts = sequenceStarts(observed)
    expect(shotStart(starts, 'p1_s2')).toBe(60)
    expect(shotStart(starts, 'p1')).toBe(0)
    expect(shotStart(starts, 'p1_s3')).toBeNull()
  })

  it('HyperFrames：场和子合成的 data-composition-id 都认，秒数换成帧', () => {
    const timeline: FrameTimeline = {
      fps: 30,
      width: 1080,
      height: 1920,
      durationInFrames: 300,
      scenes: [{ id: 'p1_s1', label: 'p1_s1', start: 0, duration: 2 }],
      clips: [
        {
          id: 'card',
          label: 'card',
          start: 2.5,
          duration: 1,
          kind: 'composition',
          compositionId: 'p1_s2',
          parentCompositionId: 'main',
          assetUrl: null,
          tagName: null,
          playbackStart: 0,
          playbackRate: 1,
        },
      ],
    }
    const starts = compositionStarts(timeline)
    expect(shotStart(starts, 'p1_s1')).toBe(0)
    expect(shotStart(starts, 'p1_s2')).toBe(75)
    expect(shotStart(starts, 'p2_s1')).toBeNull()
  })

  it('镜头的标记：Remotion 的 shot: Sequence 和 HyperFrames 主时间线的 shot: 标签', () => {
    const starts = sequenceStarts([sequence('shot:p1_s2', [{ from: 90, to: 200 }])])
    expect(shotStart(starts, 'p1_s2')).toBe(90)
    const timeline: FrameTimeline = { fps: 30, width: 1080, height: 1920, durationInFrames: 300, scenes: [], clips: [] }
    const marked = compositionStarts(timeline, [{ name: 'shot:p2_s1', time: 3.5 }])
    expect(shotStart(marked, 'p2_s1')).toBe(105)
  })

  it('对不上时写明在样片里找不到这个镜头', () => {
    expect(shotMissText('p4_s2').title).toBe('样片中未找到镜头 p4_s2')
    expect(shotMissText('p4_s2').description).toContain('shot:p4_s2')
  })
})
