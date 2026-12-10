import { describe, expect, it } from 'vitest'
import { encodePublicPath } from '@/remotion/static-files'
import {
  decodePublicPath,
  peakBetween,
  publicMediaOf,
  publicPathFromSrc,
  TILES_PER_PAGE,
  thumbnailPageUrl,
  tileFrames,
  visibleTiles,
} from './media'
import { scanFrames } from './sequences'

const origin = 'http://127.0.0.1:9011'
const bases = ['/projects/p/plugins/editor/static', '/projects/p/plugins/editor/static-orig']

describe('媒体在 public 里的路径', () => {
  it('去掉 static 前缀，保留编码，带上换过的版本', () => {
    expect(
      publicMediaOf('/projects/p/plugins/editor/static/intro/%E5%BD%95%E5%B1%8F/a.mp4?v=3', bases, origin),
    ).toEqual({
      path: 'intro/%E5%BD%95%E5%B1%8F/a.mp4',
      version: '3',
    })
    expect(publicMediaOf('/projects/p/plugins/editor/static-orig/voice.wav', bases, origin)).toEqual({
      path: 'voice.wav',
      version: null,
    })
  })

  it('不在 public 下的（别的地址、别的站、data:）没有路径', () => {
    expect(publicMediaOf('/@fs/home/x/a.mp4', bases, origin)).toBeNull()
    expect(publicMediaOf('https://cdn.example.com/static/a.mp4', ['/static'], origin)).toBeNull()
    expect(publicMediaOf('data:audio/wav;base64,AAAA', bases, origin)).toBeNull()
    expect(publicMediaOf(null, bases, origin)).toBeNull()
    expect(publicMediaOf('/projects/p/plugins/editor/static/', bases, origin)).toBeNull()
  })
})

describe('显示、比对用的 public 路径（中文文件名）', () => {
  const chinese =
    '/projects/p/plugins/editor/static/assets/%E5%AE%9E%E6%8B%8D_4K_%E6%A1%8C%E9%9D%A2%E7%A9%BA%E9%95%9C.mp4?v=2'

  it('解码成文件名：片段面板显示、对素材清单、单独预览和打开原文件都用它', () => {
    expect(publicPathFromSrc(chinese, bases, origin)).toBe('assets/实拍_4K_桌面空镜.mp4')
    expect(publicPathFromSrc('/projects/p/plugins/editor/static-orig/voice.wav', bases, origin)).toBe('voice.wav')
    expect(publicPathFromSrc('/@fs/home/x/a.mp4', bases, origin)).toBeNull()
  })

  it('拼地址时再逐段编码回去，和 Player 用的地址一样，不会编两次', () => {
    const path = publicPathFromSrc(chinese, bases, origin) ?? ''
    expect(encodePublicPath(path)).toBe(publicMediaOf(chinese, bases, origin)?.path)
    expect(encodePublicPath('assets/50%off #1.mp4')).toBe('assets/50%25off%20%231.mp4')
    expect(decodePublicPath(encodePublicPath('assets/50%off #1.mp4'))).toBe('assets/50%off #1.mp4')
  })

  it('编码坏了的照原样留着', () => {
    expect(decodePublicPath('assets/%E5%AE.mp4')).toBe('assets/%E5%AE.mp4')
  })
})

describe('波形取峰值', () => {
  it('取这段时间里最大的峰值，每秒 100 个', () => {
    const peaks = Float32Array.from([0.1, 0.5, 0.2, 0.9, 0.3])
    expect(peakBetween(peaks, 100, 0, 0.02)).toBeCloseTo(0.5)
    expect(peakBetween(peaks, 100, 0.02, 0.05)).toBeCloseTo(0.9)
    expect(peakBetween(peaks, 100, 0.021, 0.022)).toBeCloseTo(0.2)
    expect(peakBetween(peaks, 100, 1, 2)).toBe(0)
  })
})

describe('缩略图按缩放取间隔', () => {
  it('每格占 1 到 √2 张图宽，间隔是 2 的半次幂帧', () => {
    for (const pixelsPerFrame of [0.05, 0.13, 1, 3.7, 24]) {
      const frames = tileFrames(pixelsPerFrame, 64)
      const slot = frames * pixelsPerFrame
      expect(slot).toBeGreaterThanOrEqual(64 - 1e-9)
      expect(slot).toBeLessThan(64 * Math.SQRT2 + 1e-9)
      expect(Math.log2(frames) * 2).toBeCloseTo(Math.round(Math.log2(frames) * 2))
    }
  })

  it('只列出看得见的格子，按页分组', () => {
    const tiles = visibleTiles({ from: 100, to: 500 }, 10, { from: 245, to: 300 })
    expect(tiles.map((tile) => tile.index)).toEqual([14, 15, 16, 17, 18, 19])
    expect(tiles.map((tile) => [tile.page, tile.slot])[0]).toEqual([0, 14])
    expect(tiles.at(-1)).toMatchObject({ from: 290, to: 300, page: 1, slot: 3 })
  })

  it('最后一格裁到块的结尾', () => {
    expect(visibleTiles({ from: 0, to: 25 }, 10, { from: 0, to: 1000 }).at(-1)).toMatchObject({ from: 20, to: 25 })
    expect(visibleTiles({ from: 0, to: 25 }, Number.POSITIVE_INFINITY, { from: 0, to: 1000 })).toEqual([])
  })

  it('一页的地址：媒体时间从这一页第一格开始，16 格', () => {
    const url = new URL(
      thumbnailPageUrl({ path: 'clips/m01.mp4', version: '2' }, { start: 1.5, rate: 1 / 30 }, 15, 1),
      origin,
    )
    expect(url.pathname).toBe('/api/thumbnails')
    expect(Object.fromEntries(url.searchParams)).toEqual({
      path: 'clips/m01.mp4',
      from: String(1.5 + (TILES_PER_PAGE * 15) / 30),
      to: String(1.5 + (2 * TILES_PER_PAGE * 15) / 30),
      count: String(TILES_PER_PAGE),
      v: '2',
    })
  })

  it('媒体不动（冻结）时也给出合法的时间段', () => {
    const url = new URL(thumbnailPageUrl({ path: 'a.mp4', version: null }, { start: 3, rate: 0 }, 8, 0), origin)
    expect(Number(url.searchParams.get('to'))).toBeGreaterThan(Number(url.searchParams.get('from')))
  })
})

describe('全片扫描取哪些帧', () => {
  it('每隔 step 帧取一帧，最后一帧也取', () => {
    expect(scanFrames(100, 15)).toEqual([0, 15, 30, 45, 60, 75, 90, 99])
    expect(scanFrames(1, 15)).toEqual([0])
    expect(scanFrames(31, 15)).toEqual([0, 15, 30])
  })
})
