import { describe, expect, it } from 'vitest'
import { elementKeysFor } from './items-source'
import { LiveObservations, observedSpans, ScanObservations } from './observed'
import { elementKey, type TimelineElement } from './sequences'

const samples = [0, 15, 30, 45, 60, 75, 90, 105, 120]

function element(name: string, from: number, to: number, kind: TimelineElement['kind'] = 'image'): TimelineElement {
  return {
    key: elementKey(kind, [], name, from, to),
    id: name,
    parentId: null,
    parentKey: null,
    kind,
    name,
    from,
    to,
    src: null,
    media: null,
    loops: null,
    muted: false,
    at: null,
    outerAt: null,
  }
}

describe('从扫到的帧算出实际挂着的时间', () => {
  it('一直挂着的就是报上来的起止', () => {
    expect(observedSpans({ from: 20, to: 70 }, samples, samples)).toEqual([{ from: 20, to: 70 }])
  })

  it('只在报上来的范围里挂着时，两头对齐到报上来的起止', () => {
    expect(observedSpans({ from: 20, to: 70 }, [30, 45, 60], samples)).toEqual([{ from: 20, to: 70 }])
  })

  it('按条件挂上的：从第一次扫到的帧，到第一次没扫到的帧', () => {
    expect(observedSpans({ from: 0, to: 121 }, [45, 60, 75], samples)).toEqual([{ from: 45, to: 90 }])
  })

  it('中间有没扫到的帧就分成几段', () => {
    expect(observedSpans({ from: 0, to: 121 }, [0, 15, 75, 90], samples)).toEqual([
      { from: 0, to: 30 },
      { from: 75, to: 105 },
    ])
  })

  it('扫到结尾还挂着的，到报上来的结尾', () => {
    expect(observedSpans({ from: 0, to: 121 }, [105, 120], samples)).toEqual([{ from: 105, to: 121 }])
  })

  it('还没扫到后面时只画到扫到的地方', () => {
    expect(observedSpans({ from: 0, to: 121 }, [15, 30], [0, 15, 30])).toEqual([{ from: 15, to: 31 }])
    expect(observedSpans({ from: 0, to: 31 }, [15, 30], [0, 15, 30])).toEqual([{ from: 15, to: 31 }])
  })
})

describe('扫描收集', () => {
  it('按帧记下每个元素在哪些帧挂着，没变时返回同一份', () => {
    const scan = new ScanObservations()
    const wall = element('wall.jpg', 0, 121)
    for (const frame of samples) scan.add(frame, frame >= 30 && frame <= 60 ? [wall] : [])
    const first = scan.observed()
    expect(first.map((entry) => [entry.spans, entry.settled])).toEqual([[[{ from: 30, to: 75 }], true]])
    expect(scan.add(60, [wall])).toBe(false)
    expect(scan.observed()).toBe(first)
    expect(scan.has(wall.key)).toBe(true)
    expect(scan.size).toBe(1)
  })
})

describe('扫描到哪了', () => {
  it('扫描过了元素的结尾才算定下来', () => {
    const scan = new ScanObservations()
    const early = element('early', 0, 40, 'sequence')
    const late = element('late', 30, 100, 'sequence')
    for (const frame of [0, 15, 30, 45]) scan.add(frame, [early, late])
    expect(scan.observed().map((entry) => [entry.element.name, entry.settled])).toEqual([
      ['early', true],
      ['late', false],
    ])
  })
})

describe('播放时补上扫描漏掉的', () => {
  it('短的按报上来的起止，长的按播放时看到的帧，扫描见过的不管', () => {
    const live = new LiveObservations(15)
    const flash = element('flash', 40, 48, 'sequence')
    const popup = element('popup.jpg', 0, 900)
    const known = element('known.jpg', 0, 900)
    const isKnown = (key: string) => key === known.key
    expect(live.add(42, [flash, popup, known], isKnown)).toBe(true)
    live.add(44, [popup], isKnown)
    expect(live.add(44, [popup], isKnown)).toBe(false)
    const spans = Object.fromEntries(live.observed(isKnown).map((entry) => [entry.element.name, entry.spans]))
    expect(spans).toEqual({ flash: [{ from: 40, to: 48 }], 'popup.jpg': [{ from: 42, to: 45 }] })
    expect(live.observed((key) => key === flash.key).map((entry) => entry.element.name)).toEqual(['popup.jpg'])
  })
})

describe('选中的东西对应的元素', () => {
  const sequence = { ...element('卡片', 0, 100, 'sequence'), id: 's1' }
  const image = { ...element('wall.jpg', 0, 100), id: 'i1', parentId: 's1', src: '/static/wall.jpg' }
  const audio = { ...element('voice.wav', 0, 100, 'audio'), id: 'a1', parentId: 's1', src: '/static/voice.wav' }

  it('按登记的 ID 和 src 换成元素的 key，从里到外、不重复', () => {
    expect(
      elementKeysFor([sequence, image, audio], {
        own: 'i1',
        media: { src: '/static/voice.wav', parent: 's1' },
        ancestors: ['s1', 'missing'],
      }),
    ).toEqual({ inner: [image.key, audio.key], outer: [sequence.key] })
  })

  it('src 一样但父级不同的媒体不算', () => {
    expect(
      elementKeysFor([audio], { own: null, media: { src: '/static/voice.wav', parent: 'x' }, ancestors: [] }),
    ).toEqual({ inner: [], outer: [] })
  })
})
