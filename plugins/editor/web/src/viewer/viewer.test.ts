import { describe, expect, it } from 'vitest'
import type { TimelineItem, Track } from '@/timeline/tracks'
import {
  barMarks,
  channelOfUse,
  editorJumpRequest,
  fileKindOf,
  fileNameOf,
  highlightedUses,
  imageZoomOf,
  isViewerPath,
  kindOfPath,
  loopRangeOf,
  lostFocusText,
  markRanges,
  mediaHold,
  originalBlockedText,
  startOfUses,
  usedRangeText,
  usesOfFile,
  viewerOpenRequest,
  viewerParamsOfSearch,
  withoutOneShotParams,
} from './viewer'

function item(key: string, kind: TimelineItem['kind'], src: string | null, from: number, extra = {}): TimelineItem {
  return {
    key,
    elements: [key],
    kind,
    label: key,
    names: [key],
    from,
    to: from + 60,
    src,
    media: kind === 'image' ? null : { start: 2, rate: 1 / 30 },
    loops: null,
    at: null,
    outerAt: null,
    muted: false,
    sound: false,
    ...extra,
  }
}

const pathOf = (src: string | null) => src
const tracks: Track[] = [
  {
    id: 'video-1',
    kind: 'video',
    label: '视频 1',
    items: [item('b', 'video', 'clips/r01.mp4', 300), item('a', 'video', 'clips/r01.mp4', 30)],
  },
  {
    id: 'audio-1',
    kind: 'audio',
    label: '音频 1',
    items: [item('a#sound', 'audio', 'clips/r01.mp4', 30, { sound: true }), item('m', 'audio', '音乐/配乐 一.mp3', 0)],
  },
  {
    id: 'image-1',
    kind: 'image',
    label: '图片 1',
    items: [
      item('cover', 'image', 'cover.png', 0),
      item('wall', 'image', null, 90, { elements: ['w1', 'w2'], label: 'w1 等 2 张' }),
    ],
  },
]

describe('查看文件：文件是什么', () => {
  it('按扩展名分视频、音频、图片，标签标题是文件名', () => {
    expect(kindOfPath('remotion/public/clips/r01.MP4')).toBe('video')
    expect(kindOfPath('a/配乐.wav')).toBe('audio')
    expect(kindOfPath('cover.webp')).toBe('image')
    expect(kindOfPath('font.woff2')).toBe('other')
    expect(fileNameOf('remotion/public/音乐/配乐 一.mp3')).toBe('配乐 一.mp3')
  })

  it('打开时的图标按文件本身定，不按点的是哪种块；扩展名认不出时才看块', () => {
    const sound = item('s', 'audio', 'film.mp4', 150, { cue: 'film' })
    expect(fileKindOf('example/clip.mp4', sound)).toBe('video')
    expect(fileKindOf('配音_第一句.wav', sound)).toBe('audio')
    expect(fileKindOf('film.bin', item('v', 'video', 'film.bin', 0))).toBe('video')
    expect(fileKindOf('film.bin', item('v#sound', 'audio', 'film.bin', 0, { sound: true }))).toBe('video')
    expect(fileKindOf('voice.bin', item('a', 'audio', 'voice.bin', 0))).toBe('audio')
  })

  it('视图地址是插件前缀下的 viewer', () => {
    expect(isViewerPath('/projects/p/plugins/editor/viewer', '/projects/p/plugins/editor/')).toBe(true)
    expect(isViewerPath('/viewer/', '/')).toBe(true)
    expect(isViewerPath('/projects/p/plugins/editor/', '/projects/p/plugins/editor/')).toBe(false)
  })

  it('窗口键 file 留在地址里，打开时停在哪一处只用一次', () => {
    expect(viewerParamsOfSearch('?file=a.mp4&use=k&at=1.5&owner=o')).toEqual({
      file: 'a.mp4',
      use: 'k',
      at: 1.5,
    })
    expect(viewerParamsOfSearch('?at=-1').at).toBeNull()
    expect(withoutOneShotParams('?file=a.mp4&use=k&at=1&owner=o')).toBe('?file=a.mp4&owner=o')
  })
})

describe('片子里哪几处用了这个文件', () => {
  it('同一处的视频和它的声音算一处，按在片子里的起点排，写用了文件的哪一段', () => {
    const uses = usesOfFile(tracks, 'clips/r01.mp4', pathOf)
    expect(uses.map((use) => use.key)).toEqual(['a', 'b'])
    expect(uses[0]?.item.sound).toBe(false)
    expect(uses[0]?.ranges).toEqual([{ from: 2, to: 4 }])
  })

  it('每一处写是画面还是声音：视频和它自带的声音并起来写"画面和声音"', () => {
    const film: Track[] = [
      {
        id: 'video-1',
        kind: 'video',
        label: '视频 1',
        items: [item('v', 'video', 'film.mp4', 150), item('mute', 'video', 'film.mp4', 900)],
      },
      {
        id: 'audio-1',
        kind: 'audio',
        label: '音频 1',
        items: [item('v#sound', 'audio', 'film.mp4', 150, { sound: true }), item('only', 'audio', 'film.mp4', 600)],
      },
    ]
    const uses = usesOfFile(film, 'film.mp4', pathOf)
    expect(uses.map((use) => [use.key, channelOfUse(use)])).toEqual([
      ['v', '画面和声音'],
      ['only', '声音'],
      ['mute', '画面'],
    ])
    expect(usesOfFile(tracks, 'clips/r01.mp4', pathOf).map(channelOfUse)).toEqual(['画面和声音', '画面'])
  })

  it('中文文件名照样认；图片没有用到哪一段', () => {
    expect(usesOfFile(tracks, '音乐/配乐 一.mp3', pathOf).map((use) => use.key)).toEqual(['m'])
    expect(usesOfFile(tracks, 'cover.png', pathOf)[0]?.ranges).toEqual([])
  })

  it('一组同时挂上的图片里有它时也算一处，选不中单张', () => {
    const srcOf = (key: string) => (key === 'w2' ? 'cover.png' : 'other.png')
    const uses = usesOfFile(tracks, 'cover.png', pathOf, srcOf)
    expect(uses.map((use) => [use.key, use.selectable, use.group])).toEqual([
      ['cover', true, null],
      ['wall', false, 'w1 等 2 张'],
    ])
  })

  it('从哪一处打开的那段突出，打开时停在它的开头；能只循环其中一段', () => {
    const uses = usesOfFile(tracks, 'clips/r01.mp4', pathOf)
    const highlighted = highlightedUses(uses, 'b#sound')
    expect(highlighted.map((use) => use.key)).toEqual(['b'])
    expect(startOfUses(highlighted)).toBeCloseTo(2)
    const marks = markRanges(uses, new Set(['b']), 30)
    expect(marks.map((mark) => [mark.key, mark.highlighted])).toEqual([
      ['a', false],
      ['b', true],
    ])
    expect(marks[0]?.label).toBe('片中使用 0:02.0 – 0:04.0')
    expect(loopRangeOf(uses[0] as (typeof uses)[number])).toEqual({ from: 2, to: 4 })
    expect(highlightedUses(uses, null)).toEqual([])
  })

  it('进度条上用到的段按文件长度换成位置，太短的画成一道细条，突出的那段标出来，悬停写片子用了哪一段；不知道文件多长时不画', () => {
    const marks = [
      { from: 2, to: 4, key: 'a', highlighted: false, label: '片中使用 0:02.0 – 0:04.0' },
      { from: 6, to: 6.01, key: 'b', highlighted: true, label: '片中使用 0:06.0 – 0:06.0' },
    ]
    expect(barMarks(marks, 10)).toEqual([
      { left: 20, width: 20, point: false, key: 'a-2', highlighted: false, label: '片中使用 0:02.0 – 0:04.0' },
      { left: 59.7, width: 0.6, point: true, key: 'b-6', highlighted: true, label: '片中使用 0:06.0 – 0:06.0' },
    ])
    expect(barMarks(marks, null)).toEqual([])
    expect(
      barMarks([{ from: 0, to: 12, key: 'music', highlighted: true, label: '片中使用 0:00.0 – 0:12.0' }], 12),
    ).toEqual([
      { left: 0, width: 100, point: false, key: 'music-0', highlighted: true, label: '片中使用 0:00.0 – 0:12.0' },
    ])
  })
})

describe('打开查看文件、跳回剪辑', () => {
  it('打开：查看文件这种窗口，窗口键是工程路径，标题是文件名，图标按种类', () => {
    expect(viewerOpenRequest('remotion/public/clips/r01.mp4', 'video', { use: 'video|x|1|2@1', at: 2.34567 })).toEqual({
      plugin: 'editor',
      window: 'viewer',
      params: { file: 'remotion/public/clips/r01.mp4', use: 'video|x|1|2@1', at: '2.346' },
      title: 'r01.mp4',
      icon: 'file-play',
    })
    expect(viewerOpenRequest('a.wav', 'audio', { use: 'x'.repeat(1001) }).params).toEqual({ file: 'a.wav' })
  })

  it('跳回剪辑：剪辑的主视图，带上文件和这一处', () => {
    const [use] = usesOfFile(tracks, 'clips/r01.mp4', pathOf)
    expect(use && editorJumpRequest('remotion/public/clips/r01.mp4', use)).toEqual({
      plugin: 'editor',
      params: { file: 'remotion/public/clips/r01.mp4', use: 'a' },
    })
  })

  it('用了文件的哪一段：图片没有这一说，不写；音视频读不出来时才写"未识别"', () => {
    const [cover] = usesOfFile(tracks, 'cover.png', pathOf)
    expect(cover && usedRangeText(cover, 'image', 30)).toBeNull()
    const [clip] = usesOfFile(tracks, 'clips/r01.mp4', pathOf)
    expect(clip && usedRangeText(clip, 'video', 30)).toBe('0:02.0 – 0:04.0')
    expect(clip && usedRangeText({ ...clip, ranges: [] }, 'video', 30)).toBe('未识别')
    expect(clip && usedRangeText({ ...clip, loops: 3 }, 'video', 30)).toBe('0:02.0 – 0:04.0，循环 3 次')
  })

  it('定格：用到的段截到文件长度，后面写定格几秒，进度条上的标记不出文件', () => {
    const film = item('f', 'video', 'film.mp4', 0, { to: 1374, media: { start: 0, rate: 1 / 30 }, fileLength: 38.23 })
    const held: Track[] = [{ id: 'video-1', kind: 'video', label: '视频 1', items: [film] }]
    const [use] = usesOfFile(held, 'film.mp4', pathOf)
    expect(use?.ranges).toEqual([{ from: 0, to: 38.23, holdFrames: 1374 - 38.23 * 30 }])
    expect(use && usedRangeText(use, 'video', 30)).toBe('0:00.0 – 0:38.2，之后定格 7.6 秒')
    const marks = barMarks(markRanges(use ? [use] : [], new Set(), 30), 38.23)
    expect(marks.every((mark) => mark.left + mark.width <= 100)).toBe(true)
    expect(marks[0]?.label).toBe('片中使用 0:00.0 – 0:38.2，之后定格 7.6 秒')
  })

  it('文件信息读到以前不放媒体，文件不在了也不放：浏览器去取不在的文件会在控制台报 404', () => {
    expect(mediaHold('loading')).toBe('正在读取文件信息…')
    expect(mediaHold('missing')).toBe('文件已不存在')
    expect(mediaHold('ready')).toBeNull()
    expect(mediaHold('failed')).toBeNull()
  })
})

describe('打开时要突出的那一处找不到了', () => {
  it('扫完还对不上时写一句找不到，对上了或还没扫完不写', () => {
    expect(lostFocusText('video|x|1|2@1', 0, true)).toBe('未找到打开位置：片中已无此处，代码可能已修改')
    expect(lostFocusText('a', 1, true)).toBeNull()
    expect(lostFocusText('a', 0, false)).toBeNull()
    expect(lostFocusText(null, 0, true)).toBeNull()
  })
})

describe('图片的"原尺寸"按原片的像素', () => {
  it('放的是压缩版、能切原片时，点"原尺寸"先换成原片', () => {
    expect(imageZoomOf({ originalBlocked: null, canToggle: true, original: false })).toMatchObject({
      label: '原尺寸',
      switchesToOriginal: true,
    })
  })

  it('已经在看原片、或者只有原片时不用换', () => {
    expect(imageZoomOf({ originalBlocked: null, canToggle: true, original: true }).switchesToOriginal).toBe(false)
    expect(imageZoomOf({ originalBlocked: null, canToggle: false, original: true })).toMatchObject({
      label: '原尺寸',
      switchesToOriginal: false,
    })
  })

  it('原片浏览器放不了时按钮写"100%（压缩版）"，提示写原因', () => {
    const blocked = originalBlockedText({ originalPlayable: false, ext: '.heic' })
    expect(blocked).toBe('浏览器不支持原片格式（.heic），仅可查看压缩版')
    expect(originalBlockedText({ originalPlayable: true, ext: '.png' })).toBeNull()
    const zoom = imageZoomOf({ originalBlocked: blocked, canToggle: false, original: false })
    expect(zoom).toMatchObject({ label: '100%（压缩版）', switchesToOriginal: false })
    expect(zoom.hint).toContain('浏览器不支持')
  })
})
