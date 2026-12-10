import { describe, expect, it } from 'vitest'
import { publicPathFromSrc } from '@/timeline/media'
import type { TimelineItem, Track } from '@/timeline/tracks'
import { findFileUse, findJumpTarget, jumpMissNote, publicPathOf, readJumpParams, usesOf } from './jump'

function item(key: string, kind: TimelineItem['kind'], src: string, from: number, sound = false): TimelineItem {
  return {
    key,
    elements: [],
    kind,
    label: key,
    names: [key],
    from,
    to: from + 30,
    src,
    media: null,
    loops: null,
    at: null,
    outerAt: null,
    muted: false,
    sound,
  }
}

const tracks: Track[] = [
  {
    id: 'video-1',
    kind: 'video',
    label: '视频 1',
    items: [item('late', 'video', 'assets/r01.mp4', 300)],
  },
  { id: 'audio-1', kind: 'audio', label: '音频 1', items: [item('sound', 'audio', 'assets/r01.mp4', 10, true)] },
  { id: 'image-1', kind: 'image', label: '图片 1', items: [item('cover', 'image', 'assets/cover.png', 0)] },
]
const pathOf = (src: string | null) => src
describe('从素材库跳回工程里用它的地方', () => {
  it('public 里的文件找用它的块，画面先于声音、早的先', () => {
    const files = usesOf('remotion/public', 'remotion/public/assets/r01.mp4')
    expect([...files]).toEqual(['assets/r01.mp4'])
    expect(findFileUse(tracks, files, pathOf)?.key).toBe('late')
    expect(findFileUse(tracks, usesOf('remotion/public', 'remotion/public/assets/cover.png'), pathOf)?.key).toBe(
      'cover',
    )
  })

  it('中文文件名：时间线上的地址是编码过的，按解码后的路径对上素材清单里的那一行', () => {
    const base = '/projects/p/plugins/editor/static'
    const encoded = `${base}/assets/%E5%AE%9E%E6%8B%8D_4K_%E6%A1%8C%E9%9D%A2%E7%A9%BA%E9%95%9C.mp4?v=3`
    const chineseTracks: Track[] = [
      { id: 'video-1', kind: 'video', label: '视频 1', items: [item('cn', 'video', encoded, 12)] },
    ]
    const decoded = (src: string | null) => publicPathFromSrc(src, [base], 'http://127.0.0.1:4851')
    const files = usesOf('remotion/public', 'remotion/public/assets/实拍_4K_桌面空镜.mp4')
    expect(findFileUse(chineseTracks, files, decoded)?.key).toBe('cn')
  })

  it('public 的位置按工程算', () => {
    expect(publicPathOf('public', 'public/a.mp4')).toBe('a.mp4')
    expect(publicPathOf('remotion/public', 'resources/rec/a.mov')).toBeNull()
  })
})

describe('从查看文件跳回剪辑', () => {
  it('带了是哪一处时选中那一块；点的是视频的声音也对到同一处；找不到时照文件找', () => {
    const twice: Track[] = [
      ...tracks,
      {
        id: 'video-2',
        kind: 'video',
        label: '视频 2',
        items: [item('early', 'video', 'assets/r01.mp4', 5)],
      },
      {
        id: 'audio-2',
        kind: 'audio',
        label: '音频 2',
        items: [item('early#sound', 'audio', 'assets/r01.mp4', 5, true)],
      },
    ]
    const files = usesOf('remotion/public', 'remotion/public/assets/r01.mp4')
    expect(findJumpTarget(twice, files, pathOf, 'late')?.key).toBe('late')
    expect(findJumpTarget(twice, files, pathOf, 'early#sound')?.key).toBe('early#sound')
    expect(findJumpTarget(twice, files, pathOf, 'gone')?.key).toBe('early')
    expect(findJumpTarget(twice, files, pathOf, null)?.key).toBe('early')
  })
})

describe('定位的文件在时间线上找不到', () => {
  it('工程里没有这个文件时说找不到它，有文件只是没用上时说时间线上没有用到它', () => {
    expect(jumpMissNote('remotion/public/assets/不存在的.mp4', false)).toBe(
      '未找到 remotion/public/assets/不存在的.mp4：工程中不存在此文件，可能已删除或重命名',
    )
    expect(jumpMissNote('remotion/public/assets/a.mp4', true)).toBe(
      '时间线上没有使用 remotion/public/assets/a.mp4 的片段：代码中尚未引用此文件',
    )
    expect(jumpMissNote('remotion/src/a.tsx', null)).toContain('时间线上没有使用')
  })
})

describe('剪辑收到的定位参数', () => {
  const address = new Set(['owner', 'token', 'theme', 'c'])

  it('file 和 use 交给定位；地址里工作台和剪辑自己的参数不算', () => {
    expect(readJumpParams({ file: 'remotion/public/a.mp4', use: 'k', owner: 'o', c: 'Main' }, address)).toEqual({
      jump: { file: 'remotion/public/a.mp4', use: 'k' },
      note: null,
      consumed: ['file', 'use'],
    })
    expect(readJumpParams({ owner: 'o', theme: 'dark' }, address)).toEqual({ jump: null, note: null, consumed: [] })
  })

  it('跳到镜头的 shot 由别处处理，不算认不出', () => {
    expect(readJumpParams({ shot: 'p4_s2', owner: 'o' }, address)).toEqual({
      jump: null,
      note: null,
      consumed: [],
    })
  })

  it('指向代码文件时写剪辑里打不开它，行号不算进文件名；只给了路径（没写 file=）也认得出', () => {
    const note = '剪辑无法打开代码文件 Main.tsx：剪辑仅定位片中的视频、音频和图片，代码请在对话中交给助手'
    expect(readJumpParams({ file: 'remotion/src/Main.tsx:1' })).toEqual({ jump: null, note, consumed: ['file'] })
    expect(readJumpParams({ 'remotion/src/Main.tsx:1': '', owner: 'o' }, address)).toEqual({
      jump: null,
      note,
      consumed: ['remotion/src/Main.tsx:1'],
    })
    expect(readJumpParams({ file: 'remotion/src/cues.json' }).note).toContain('代码文件 cues.json')
  })

  it('认不出的参数写出来是哪几个、剪辑认哪几个；只有 use 时写缺 file', () => {
    expect(readJumpParams({ line: '12' }).note).toBe(
      '无法识别定位参数 line=12：剪辑仅支持 file（工程内文件路径）、use（时间线片段）和 shot（分镜镜头 ID）',
    )
    expect(readJumpParams({ a: '1', b: '2', d: '3', e: '4' }).note).toContain('a=1、b=2、d=3 等 4 个')
    expect(readJumpParams({ use: 'k' }).note).toBe('定位参数缺少 file：无法确定要查找的文件')
  })
})
