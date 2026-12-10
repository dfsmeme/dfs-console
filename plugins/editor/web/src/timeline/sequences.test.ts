import { describe, expect, it } from 'vitest'
import { mediaKey, type RegistrationSources } from '@/pick/registrations'
import { elementKey, fileNameOf, flatten, type ObservedSequence } from './sequences'

function seq(id: string, parent: string | null, from: number, duration: number, extra: Partial<ObservedSequence> = {}) {
  return {
    id,
    parent,
    type: 'sequence',
    from,
    duration,
    sequencePlaybackRate: 1,
    trimBefore: null,
    displayName: '',
    showInTimeline: true,
    ...extra,
  } satisfies ObservedSequence
}

function media(id: string, parent: string | null, type: 'audio' | 'video', src: string, extra = {}) {
  return seq(id, parent, 0, Number.POSITIVE_INFINITY, {
    type,
    src,
    displayName: fileNameOf(src),
    startMediaFrom: 0,
    mediaFrameAtSequenceZero: 0,
    playbackRate: 1,
    ...extra,
  })
}

const byName = (items: ReturnType<typeof flatten>) => Object.fromEntries(items.map((item) => [item.name, item]))

describe('换算成绝对帧', () => {
  it('起点加上父级的起点，裁到父级的范围', () => {
    const items = byName(
      flatten(
        [
          seq('a', null, 100, 200, { displayName: '片头' }),
          seq('b', 'a', 50, 400, { displayName: '标题' }),
          seq('c', 'b', -20, 40, { displayName: '前面' }),
        ],
        1000,
        30,
      ),
    )
    expect([items.片头?.from, items.片头?.to]).toEqual([100, 300])
    expect([items.标题?.from, items.标题?.to]).toEqual([150, 300])
    expect([items.前面?.from, items.前面?.to]).toEqual([150, 170])
  })

  it('父级变速时子级的时间按速度换算，速度逐级相乘', () => {
    const items = byName(
      flatten(
        [
          seq('a', null, 0, 600, { displayName: '两倍', sequencePlaybackRate: 2 }),
          seq('b', 'a', 100, 100, { displayName: '里面', sequencePlaybackRate: 2 }),
          seq('c', 'b', 40, 80, { displayName: '最里面' }),
        ],
        1000,
        30,
      ),
    )
    expect([items.两倍?.from, items.两倍?.to]).toEqual([0, 600])
    expect([items.里面?.from, items.里面?.to]).toEqual([50, 100])
    expect([items.最里面?.from, items.最里面?.to]).toEqual([60, 80])
  })

  it('父级 trimBefore 让子级往前挪', () => {
    const items = byName(
      flatten(
        [
          seq('a', null, 300, 100, { displayName: '剪过', trimBefore: 30 }),
          seq('b', 'a', 50, 20, { displayName: '子' }),
        ],
        1000,
        30,
      ),
    )
    expect([items.子?.from, items.子?.to]).toEqual([320, 340])
  })

  it('不限时长的裁到合成结尾，完全在外面的去掉', () => {
    const items = flatten(
      [
        seq('a', null, 900, Number.POSITIVE_INFINITY, { displayName: '尾' }),
        seq('b', null, 1200, 10, { displayName: '外' }),
      ],
      1000,
      30,
    )
    expect(items.map((item) => [item.name, item.from, item.to])).toEqual([['尾', 900, 1000]])
  })
})

describe('层级和名字', () => {
  const sequences = [
    seq('root', null, 0, 9290, { displayName: '<AbsoluteFill>' }),
    seq('wrap', 'root', 150, 7775),
    media('voice', 'wrap', 'audio', '/static/intro/voice/voice.wav?v=2'),
    seq('img', 'root', 0, 9290, { type: 'image', src: '/static/intro/wall/cx_00.jpg', displayName: '<Img>' }),
    seq('hidden', 'root', 0, 100, { displayName: '隐藏', showInTimeline: false }),
    seq('inner', 'hidden', 10, 20, { displayName: '藏里面的' }),
  ]
  const items = flatten(sequences, 9290, 30)

  it('去掉布局容器和 showInTimeline=false，不算一层', () => {
    expect(items.map((item) => item.name).sort()).toEqual(['', 'cx_00.jpg', 'voice.wav', '藏里面的'])
    expect(items.find((item) => item.name === '藏里面的')?.parentKey).toBeNull()
  })

  it('没起名的媒体用文件名，图片的 <Img> 也换成文件名', () => {
    expect(items.find((item) => item.kind === 'image')?.name).toBe('cx_00.jpg')
    expect(fileNameOf('/static/%E5%BD%95%E5%B1%8F/a%20b.mp4?v=3#t=1')).toBe('a b.mp4')
  })

  it('压缩版做好后地址换成带 ?v= 的，名字和 key 不变', () => {
    const before = flatten([media('a', null, 'audio', '/static/fx/room.wav', { displayName: 'room.wav' })], 900, 30)
    const after = flatten(
      [media('b', null, 'audio', '/static/fx/room.wav?v=21', { displayName: 'room.wav?v=21' })],
      900,
      30,
    )
    expect(after[0]?.name).toBe('room.wav')
    expect(after[0]?.key).toBe(before[0]?.key)
    const named = flatten([media('c', null, 'audio', '/static/fx/room.wav?v=2', { displayName: '环境底' })], 900, 30)
    expect(named[0]?.name).toBe('环境底')
  })

  it('稳定的 key：类型 + 父级路径 + 名字 + 起止', () => {
    const voice = items.find((item) => item.name === 'voice.wav')
    expect(voice?.key).toBe(elementKey('audio', [''], 'voice.wav', 150, 7925))
  })

  it('parentKey 指向最近一个看得见的祖先', () => {
    const wrap = items.find((item) => item.kind === 'sequence')
    const voice = items.find((item) => item.name === 'voice.wav')
    expect(voice?.parentKey).toBe(wrap?.key)
    expect(wrap?.parentKey).toBeNull()
  })

  it('每次报上来的 id 不一样，key 一样', () => {
    const again = flatten(
      sequences.map((sequence) => ({
        ...sequence,
        id: `${sequence.id}-2`,
        parent: sequence.parent && `${sequence.parent}-2`,
      })),
      9290,
      30,
    )
    expect(again.map((item) => item.key).sort()).toEqual(items.map((item) => item.key).sort())
  })
})

describe('媒体的时间', () => {
  it('trimBefore 包出来的 OffthreadVideo：块的开头对应剪掉之后的那一秒', () => {
    const items = flatten(
      [
        seq('scene', null, 582, 42),
        seq('trim', 'scene', -315, 357, { showInTimeline: false }),
        media('video', 'trim', 'video', '/static/intro/film/hook.mp4', {
          startMediaFrom: 315,
          mediaFrameAtSequenceZero: 315 * (1 - 0.46),
          playbackRate: 0.46,
        }),
      ],
      9290,
      30,
    )
    const video = items.find((item) => item.kind === 'video')
    expect(video?.from).toBe(582)
    expect(video?.to).toBe(624)
    expect(video?.media?.start).toBeCloseTo(10.5)
    expect(video?.media?.rate).toBeCloseTo(0.46 / 30)
  })

  it('父级变速时媒体走得更快', () => {
    const items = flatten(
      [seq('fast', null, 30, 60, { sequencePlaybackRate: 2 }), media('a', 'fast', 'audio', '/static/a.wav')],
      300,
      30,
    )
    const audio = items.find((item) => item.kind === 'audio')
    expect(audio?.media).toEqual({ start: 0, rate: 2 / 30 })
    expect([audio?.from, audio?.to]).toEqual([30, 90])
  })

  it('Sequence 和图片没有媒体时间', () => {
    const items = flatten([seq('a', null, 0, 10, { displayName: 'x' })], 30, 30)
    expect(items[0]?.media).toBeNull()
  })
})

describe('代码位置', () => {
  const where = (line: number) => ({ fileName: '/work/remotion/src/sound.tsx', lineNumber: line, columnNumber: 9 })
  const sources: RegistrationSources = {
    sequences: new Map([
      ['wrap', where(75)],
      ['trim', where(87)],
    ]),
    media: new Map([
      [mediaKey('wrap', '/static/room.wav'), where(76)],
      [mediaKey('trim', '/static/voice.wav'), where(87)],
    ]),
  }

  it('媒体按外层登记和 src 取位置，外层 Sequence 的位置也带上', () => {
    const items = byName(
      flatten([seq('wrap', null, 0, 300), media('room', 'wrap', 'audio', '/static/room.wav')], 1000, 30, sources),
    )
    expect(items['room.wav']?.at).toEqual(where(76))
    expect(items['room.wav']?.outerAt).toEqual(where(75))
  })

  it('外层和自己是同一行（Remotion 自己包的那层）时往外再找', () => {
    const items = byName(
      flatten(
        [
          seq('wrap', null, 0, 300),
          seq('trim', 'wrap', -30, 300, { showInTimeline: false }),
          media('voice', 'trim', 'audio', '/static/voice.wav'),
        ],
        1000,
        30,
        sources,
      ),
    )
    expect(items['voice.wav']?.at).toEqual(where(87))
    expect(items['voice.wav']?.outerAt).toEqual(where(75))
  })

  it('布局容器（<AbsoluteFill> 这类可交互写法登记的一层）不算外层的 <Sequence>，接着往外找', () => {
    const items = byName(
      flatten(
        [
          seq('fill', null, 0, 1000, { displayName: '<AbsoluteFill>' }),
          seq('cue', 'fill', 0, 300, { displayName: 'cue:example.clip' }),
          media('clip', 'cue', 'video', '/static/clip.mp4'),
        ],
        1000,
        30,
        {
          sequences: new Map([
            ['fill', where(12)],
            ['cue', where(62)],
          ]),
          media: new Map([[mediaKey('cue', '/static/clip.mp4'), where(62)]]),
        },
      ),
    )
    expect(items['clip.mp4']?.at).toEqual(where(62))
    expect(items['clip.mp4']?.outerAt).toBeNull()
  })

  it('认不出来时是 null，带不带声音照登记', () => {
    const items = byName(flatten([media('m', null, 'video', '/static/m.mp4', { muted: true })], 1000, 30, sources))
    expect(items['m.mp4']?.at).toBeNull()
    expect(items['m.mp4']?.outerAt).toBeNull()
    expect(items['m.mp4']?.muted).toBe(true)
  })
})
