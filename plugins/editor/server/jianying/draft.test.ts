import { describe, expect, it } from 'vitest'
import { draftRootOf, jianyingPercent } from '../../shared/jianying.ts'
import { type DraftFile, draftContent, fadePoints, type MediaPiece, micros, type TextPiece } from './draft.ts'
import { conversion, safeName } from './files.ts'
import { pictureIn, textSize, tracksOf } from './place.ts'

const canvas = { width: 1080, height: 1920 }
const file: DraftFile = { kind: 'video', file: 'materials/a.mp4', name: 'a.mp4', seconds: 9, width: 1280, height: 720 }
const media = (start: number, duration: number, rest: Partial<MediaPiece> = {}): MediaPiece => ({
  kind: 'media',
  file,
  start,
  duration,
  from: 0,
  speed: 1,
  volume: 0,
  fadeIn: 0,
  fadeOut: 0,
  picture: { opacity: 1, scale: 1, x: 0, y: 0, crop: null },
  ...rest,
})
const words = (start: number, duration: number): TextPiece => ({
  kind: 'text',
  start,
  duration,
  fadeIn: 0.2,
  fadeOut: 0,
  text: '结果',
  size: 8,
  color: '#ff0000',
  bold: true,
  align: 1,
  outline: '#000000',
  background: null,
  opacity: 1,
  lineWidth: 0.8,
  x: 0,
  y: -0.5,
})
const names = { video: '画面', audio: '声音', text: '文字' }

describe('换算到剪映的画面', () => {
  it('放进框里按画面的中心和半宽半高算，向上为正', () => {
    expect(pictureIn({ width: 540, height: 540 }, { x: 0, y: 0, width: 540, height: 960 }, 'contain', canvas)).toEqual({
      scale: 0.5,
      crop: null,
      x: -0.5,
      y: 0.5,
    })
  })

  it('铺满时，多出画面的不裁，多出框的按框裁', () => {
    const wide = { width: 2160, height: 1920 }
    const whole = pictureIn(wide, { x: 0, y: 0, ...canvas }, 'cover', canvas)
    expect(whole).toMatchObject({ scale: 2, crop: null })
    const part = pictureIn(wide, { x: 100, y: 100, width: 540, height: 960 }, 'cover', canvas)
    expect(part.crop).toEqual({ left: 0.25, right: 0.75, top: 0, bottom: 1 })
    expect(part.scale).toBe(0.5)
  })

  it('只取素材一块的，按那一块摆，铺满再裁也算在素材里', () => {
    const screen = { width: 1920, height: 1080 }
    const part = { x: 0.25, y: 0.5, width: 0.5, height: 0.25 }
    const box = { x: 0, y: 0, width: 1080, height: 1920 }
    expect(pictureIn(screen, box, 'contain', canvas, part)).toEqual({
      scale: 1,
      crop: { left: 0.25, right: 0.75, top: 0.5, bottom: 0.75 },
      x: 0,
      y: 0,
    })
    expect(pictureIn(screen, { x: 270, y: 100, width: 270, height: 270 }, 'cover', canvas, part)).toMatchObject({
      scale: 0.25,
      crop: { left: 0.429688, right: 0.570313, top: 0.5, bottom: 0.75 },
    })
  })

  it('字号按画面短边的百分之一算', () => {
    expect(textSize(108, canvas)).toBe(10)
    expect(textSize(108, { width: 1920, height: 1080 })).toBe(10)
  })
})

describe('分轨道', () => {
  it('时间叠着的放上面一条，不叠的接在同一条，文字夹在画面中间时上下顺序不变', () => {
    const [base, low, next, over, title, top] = [
      media(0, 9),
      media(0, 2),
      media(2, 2),
      media(1, 2),
      words(0, 3),
      media(0, 1),
    ]
    const tracks = tracksOf([base, low, next, over, title, top], names)
    expect(tracks.map(({ kind, name, pieces }) => [kind, name, pieces])).toEqual([
      ['video', '画面 1', [base]],
      ['video', '画面 2', [low, next]],
      ['video', '画面 3', [over]],
      ['text', '文字 1', [title]],
      ['video', '画面 4', [top]],
    ])
  })
})

describe('草稿内容', () => {
  it('淡入淡出写成不透明度的关键帧，重叠时到交点为止', () => {
    expect(fadePoints({ start: 0, duration: 4, fadeIn: 1, fadeOut: 1 })).toEqual([
      [0, 0],
      [1, 1],
      [3, 1],
      [4, 0],
    ])
    expect(fadePoints({ start: 0, duration: 2, fadeIn: 2, fadeOut: 2 })).toEqual([
      [0, 0],
      [1, 0.5],
      [2, 0],
    ])
    expect(fadePoints({ start: 0, duration: 2, fadeIn: 0, fadeOut: 0 })).toEqual([])
  })

  it('片段都指到有的素材，变速时取用长度跟着变，声音的淡入淡出另记', () => {
    const voice = media(0, 2, { picture: null, volume: 1, fadeIn: 0.5, file: { ...file, kind: 'audio' } })
    const tracks = tracksOf([media(0, 9), media(1, 2, { speed: 1.5, from: 3 }), words(1, 2), voice], names)
    const content = draftContent({ name: 'x', ...canvas, fps: 30, duration: 9, tracks }, (name) => `D:/d/${name}`)
    const lists = Object.values(content.materials) as { id: string }[][]
    const ids = new Set(lists.flat().map(({ id }) => id))
    const segments = content.tracks.flatMap((track) => (track as { segments: Record<string, unknown>[] }).segments)
    expect(segments).toHaveLength(4)
    for (const segment of segments) {
      expect(ids).toContain(segment.material_id)
      for (const ref of segment.extra_material_refs as string[]) expect(ids).toContain(ref)
    }
    expect(segments[1]).toMatchObject({
      source_timerange: { start: micros(3), duration: micros(3) },
      target_timerange: { start: micros(1), duration: micros(2) },
      render_index: 1,
    })
    expect(content.materials.videos).toMatchObject([{ path: 'D:/d/materials/a.mp4' }, {}])
    expect(content.materials.audio_fades).toMatchObject([{ fade_in_duration: micros(0.5), fade_out_duration: 0 }])
    expect(content.materials.material_animations).toHaveLength(1)
    const [text] = content.materials.texts as { content: string }[]
    expect(JSON.parse(text?.content ?? '')).toMatchObject({ text: '结果', styles: [{ range: [0, 2], size: 8 }] })
  })
})

describe('路径和文件', () => {
  it('草稿目录认 Windows 和 macOS 的完整路径，带变量、相对的不认', () => {
    expect(draftRootOf(' "C:\\Users\\a\\com.lveditor.draft\\" ')).toBe('C:/Users/a/com.lveditor.draft')
    expect(draftRootOf('/Users/a/Movies/com.lveditor.draft/')).toBe('/Users/a/Movies/com.lveditor.draft')
    for (const bad of ['', '~/Movies', 'drafts', '%LOCALAPPDATA%\\JianyingPro', '//host/share'])
      expect(draftRootOf(bad)).toBeNull()
  })

  it('剪映认的格式原样拷，别的转；视频文件当声音用时只取声音', () => {
    expect(conversion('/a.MP4', 'video', true)).toBeNull()
    expect(conversion('/a.webm', 'video', true)?.ext).toBe('.mp4')
    expect(conversion('/a.webp', 'photo', true)?.ext).toBe('.png')
    expect(conversion('/a.m4a', 'audio', false)).toBeNull()
    expect(conversion('/a.m4a', 'audio', true)?.ext).toBe('.wav')
    expect(safeName(' a/b:c?. ')).toBe('a_b_c_')
  })

  it('进度只增不减', () => {
    const at = (step: 'files' | 'motion', done: number) => jianyingPercent({ step, done, total: 2 })
    expect([at('files', 0), at('files', 2), at('motion', 0), at('motion', 5)]).toEqual([5, 15, 15, 60])
  })
})
