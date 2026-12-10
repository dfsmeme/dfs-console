import { describe, expect, it } from 'vitest'
import { mediaPaths, mergeLengths } from './media-lengths'
import type { ObservedElement } from './observed'

function observed(kind: ObservedElement['element']['kind'], src: string, loops: number | null = null): ObservedElement {
  return {
    element: {
      key: `${kind}|${src}`,
      id: src,
      parentId: null,
      parentKey: null,
      kind,
      name: src,
      from: 0,
      to: 30,
      src,
      media: null,
      loops,
      muted: false,
      at: null,
      outerAt: null,
    },
    spans: [],
    settled: true,
  }
}

describe('文件长度', () => {
  it('音频、视频（循环的也算）都要长度，图片不要，同一个文件只问一次', () => {
    const elements = [
      observed('video', 'b.mp4'),
      observed('audio', 'a.wav', 3),
      observed('audio', 'b.mp4'),
      observed('image', 'c.png'),
    ]
    expect(mediaPaths(elements, (src) => src)).toEqual(['a.wav', 'b.mp4'])
  })

  it('一批到了一起并进去，没变就还是原来那一份（不让时间线重排）', () => {
    const current = new Map([['a.wav', 2]])
    expect(mergeLengths(current, new Map([['a.wav', 2]]))).toBe(current)
    const next = mergeLengths(
      current,
      new Map<string, number | null>([
        ['b.mp4', 38.23],
        ['c.wav', null],
      ]),
    )
    expect([...next]).toEqual([
      ['a.wav', 2],
      ['b.mp4', 38.23],
      ['c.wav', null],
    ])
  })
})
