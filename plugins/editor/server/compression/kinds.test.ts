import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { MEDIA_KINDS } from '../../shared/api.ts'
import { ffmpegArgs } from './encoders.ts'
import {
  type CompressionConfig,
  isFresh,
  isSmaller,
  keepOriginalMarkerFor,
  kindOf,
  outputFileFor,
  profileKey,
  profileOf,
} from './kinds.ts'

const config: CompressionConfig = {
  enabled: true,
  videoWidth: 1280,
  videoBitrate: 1500,
  audioBitrate: 96,
  imageMaxSide: 1920,
  concurrency: 2,
}

function keys(next: CompressionConfig) {
  return Object.fromEntries(MEDIA_KINDS.map((kind) => [kind, profileKey(profileOf(kind, next))]))
}

describe('哪些文件做压缩版', () => {
  it('视频、音频、图片、字体按扩展名认，不分大小写', () => {
    expect(['a.mp4', 'b.MOV', 'c.webm', 'd.mkv'].map(kindOf)).toEqual(['video', 'video', 'video', 'video'])
    expect(['a.wav', 'b.mp3', 'c.m4a', 'd.aac', 'e.flac', 'f.ogg', 'g.opus'].map(kindOf)).toEqual(
      Array(7).fill('audio'),
    )
    expect(['a.jpg', 'b.JPEG', 'c.png', 'd.webp'].map(kindOf)).toEqual(Array(4).fill('image'))
    expect(['a.ttf', 'b.OTF'].map(kindOf)).toEqual(['font', 'font'])
  })

  it('gif、svg、已经是 WOFF2 的字体和别的文件不做', () => {
    expect(['a.gif', 'b.svg', 'c.woff2', 'd.woff', 'e.json', 'f.txt', 'mp4'].map(kindOf)).toEqual(Array(7).fill(null))
  })
})

describe('档', () => {
  it('每类只看自己相关的设置', () => {
    const base = keys(config)
    expect(keys({ ...config, videoWidth: 1920 })).toEqual({ ...base, video: expect.not.stringMatching(base.video) })
    expect(keys({ ...config, videoBitrate: 800 })).toEqual({ ...base, video: expect.not.stringMatching(base.video) })
    const audioChanged = keys({ ...config, audioBitrate: 128 })
    expect(audioChanged.audio).not.toBe(base.audio)
    expect(audioChanged.video).not.toBe(base.video)
    expect([audioChanged.image, audioChanged.font]).toEqual([base.image, base.font])
    expect(keys({ ...config, imageMaxSide: 1080 })).toEqual({ ...base, image: expect.not.stringMatching(base.image) })
    expect(keys({ ...config, concurrency: 8, enabled: false })).toEqual(base)
  })

  it('各类的档互不相同，是短的十六进制', () => {
    const base = Object.values(keys(config))
    expect(new Set(base).size).toBe(4)
    for (const key of base) expect(key).toMatch(/^[0-9a-f]{10}$/)
  })

  it('放在 compressed/<档>/<public 里的路径>.<扩展名>，"用原文件"的记号放在旁边', () => {
    expect(outputFileFor('/cache/compressed', 'intro/clips/a.mov', 'video', 'abc')).toBe(
      path.join('/cache/compressed', 'abc', 'intro', 'clips', 'a.mov.mp4'),
    )
    expect(outputFileFor('/c', 'voice.wav', 'audio', 'k')).toBe(path.join('/c', 'k', 'voice.wav.m4a'))
    expect(outputFileFor('/c', 'a.png', 'image', 'k')).toBe(path.join('/c', 'k', 'a.png.webp'))
    expect(outputFileFor('/c', 'fonts/x.ttf', 'font', 'k')).toBe(path.join('/c', 'k', 'fonts', 'x.ttf.woff2'))
    expect(keepOriginalMarkerFor('/c', 'fonts/x.ttf', 'k')).toBe(path.join('/c', 'k', 'fonts', 'x.ttf.use-original'))
  })
})

describe('是否有效', () => {
  it('比原文件新才有效', () => {
    expect(isFresh(null, 100)).toBe(false)
    expect(isFresh(99, 100)).toBe(false)
    expect(isFresh(100, 100)).toBe(false)
    expect(isFresh(101, 100)).toBe(true)
  })

  it('不比原文件小就用原文件', () => {
    expect(isSmaller(99, 100)).toBe(true)
    expect(isSmaller(100, 100)).toBe(false)
    expect(isSmaller(101, 100)).toBe(false)
  })
})

describe('ffmpeg 参数', () => {
  it('视频：H.264 CRF 28，码率上限和两倍的缓冲，宽度不放大，-g 10，AAC，faststart', () => {
    const args = ffmpegArgs(
      { kind: 'video', width: 1280, videoBitrate: 1500, audioBitrate: 96 },
      '/in.mov',
      '/out.part',
    )
    const joined = args.join(' ')
    expect(joined).toContain("-vf scale='min(1280,trunc(iw/2)*2)':-2")
    expect(joined).toContain(
      '-c:v libx264 -preset veryfast -crf 28 -maxrate 1500k -bufsize 3000k -g 10 -pix_fmt yuv420p',
    )
    expect(joined).toContain('-c:a aac -b:a 96k -movflags +faststart -f mp4')
    expect(args.at(-1)).toBe('/out.part')
  })

  it('音频：只取第一路声音转 AAC', () => {
    const joined = ffmpegArgs({ kind: 'audio', audioBitrate: 64 }, '/in.wav', '/out.part').join(' ')
    expect(joined).toContain('-map 0:a:0 -vn -c:a aac -b:a 64k -movflags +faststart -f mp4 /out.part')
  })

  it('图片：长边超过才缩小，转 WebP 质量 80', () => {
    const joined = ffmpegArgs({ kind: 'image', maxSide: 1920 }, '/in.png', '/out.part').join(' ')
    expect(joined).toContain(
      "-frames:v 1 -vf scale='min(iw,1920)':'min(ih,1920)':force_original_aspect_ratio=decrease -c:v libwebp -quality 80 -f webp",
    )
  })
})
