import { describe, expect, it } from 'vitest'
import type { CompressionStatus } from '../shared/api.ts'
import { compressedStateOf, frameRateOf, MediaInfoReader, type ProbedMedia, parseMediaProbe } from './media-info.ts'

function status(overrides: Partial<CompressionStatus> = {}): CompressionStatus {
  const empty = { total: 0, ready: 0 }
  return {
    enabled: true,
    scanning: false,
    total: 3,
    ready: 1,
    running: [],
    queued: 0,
    pending: ['clips/b.mp4'],
    failed: [{ path: 'clips/c.mp4', error: 'ffmpeg 1' }],
    kinds: { font: empty, image: empty, audio: empty, video: empty },
    ...overrides,
  }
}

describe('读素材的时长和分辨率', () => {
  it('视频：时长、宽高、帧率、编码、有没有声音', () => {
    const json = JSON.stringify({
      streams: [
        {
          codec_type: 'video',
          codec_name: 'h264',
          width: 1920,
          height: 1080,
          avg_frame_rate: '30000/1001',
          r_frame_rate: '30000/1001',
          disposition: { attached_pic: 0 },
        },
        { codec_type: 'audio', codec_name: 'aac' },
      ],
      format: { duration: '12.480000' },
    })
    expect(parseMediaProbe(json)).toEqual({
      duration: 12.48,
      width: 1920,
      height: 1080,
      fps: 29.97,
      videoCodec: 'h264',
      audioCodec: 'aac',
      hasVideo: true,
      hasAudio: true,
    })
  })

  it('帧率按分数算，平均帧率读不出来时用基准帧率，0/0 这类算读不出来', () => {
    expect(frameRateOf('60/1')).toBe(60)
    expect(frameRateOf('25')).toBe(25)
    expect(frameRateOf('0/0')).toBeNull()
    expect(frameRateOf('N/A')).toBeNull()
    expect(frameRateOf(undefined)).toBeNull()
    const json = JSON.stringify({ streams: [{ codec_type: 'video', avg_frame_rate: '0/0', r_frame_rate: '24/1' }] })
    expect(parseMediaProbe(json).fps).toBe(24)
  })

  it('音频里的封面图不算画面', () => {
    const json = JSON.stringify({
      streams: [
        { codec_type: 'audio' },
        { codec_type: 'video', width: 600, height: 600, disposition: { attached_pic: 1 } },
      ],
      format: { duration: '3.2' },
    })
    expect(parseMediaProbe(json)).toMatchObject({
      duration: 3.2,
      width: null,
      height: null,
      fps: null,
      hasVideo: false,
    })
  })

  it('读不出来时都是空的', () => {
    expect(parseMediaProbe('{')).toEqual({
      duration: null,
      width: null,
      height: null,
      fps: null,
      videoCodec: null,
      audioCodec: null,
      hasVideo: false,
      hasAudio: false,
    })
    expect(parseMediaProbe(JSON.stringify({ format: { duration: 'N/A' } })).duration).toBeNull()
  })
})

describe('压缩版做好没有', () => {
  it('按压缩的进度分成做好了、还没做好、失败、用原文件、没开压缩', () => {
    expect(compressedStateOf(status(), 'clips/a.mp4', 'compressed')).toBe('ready')
    expect(compressedStateOf(status(), 'clips/b.mp4', 'original')).toBe('pending')
    expect(compressedStateOf(status(), 'clips/c.mp4', 'original')).toBe('failed')
    expect(compressedStateOf(status(), 'clips/alpha.mov', 'original')).toBe('original')
    expect(compressedStateOf(status({ enabled: false }), 'clips/a.mp4', 'original')).toBe('off')
    expect(compressedStateOf(null, 'clips/a.mp4', 'original')).toBe('off')
  })

  it('刚拉进项目、压缩还没扫到的文件算还没做好，不说成"不做压缩版"', () => {
    expect(compressedStateOf(status(), 'assets/实拍_4K_桌面空镜.mp4', 'waiting')).toBe('pending')
  })
})

describe('同一个文件只探一次', () => {
  it('路径、大小、修改时间都一样时用缓存，文件变了重新探', async () => {
    const probed: string[] = []
    const result: ProbedMedia = {
      duration: 2,
      width: null,
      height: null,
      fps: null,
      videoCodec: null,
      audioCodec: 'pcm_s16le',
      hasVideo: false,
      hasAudio: true,
    }
    const reader = new MediaInfoReader(async (file) => {
      probed.push(file)
      return result
    })
    const source = { rel: 'fx/a.wav', file: '/p/fx/a.wav', size: 10, mtimeMs: 1 }
    expect(await reader.read(source, 'ready')).toEqual({ path: 'fx/a.wav', size: 10, compressed: 'ready', ...result })
    await reader.read(source, 'pending')
    await reader.read({ ...source, mtimeMs: 2 }, 'ready')
    expect(probed).toEqual(['/p/fx/a.wav', '/p/fx/a.wav'])
  })
})
