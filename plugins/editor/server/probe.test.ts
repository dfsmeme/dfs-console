import { describe, expect, it } from 'vitest'
import { parseFfprobe } from './probe.ts'

describe('ffprobe 结果', () => {
  it('取第一路视频的编码、像素格式和尺寸', () => {
    const json = JSON.stringify({
      streams: [
        { codec_type: 'audio', codec_name: 'aac' },
        { codec_type: 'video', codec_name: 'h264', pix_fmt: 'yuv444p', width: 1920, height: 1080, tags: {} },
      ],
    })
    expect(parseFfprobe(json)).toEqual({
      codec: 'h264',
      pixelFormat: 'yuv444p',
      width: 1920,
      height: 1080,
      alpha: false,
    })
  })

  it('认出 VP9 的透明通道标记和带透明的像素格式', () => {
    const vp9 = JSON.stringify({
      streams: [{ codec_type: 'video', codec_name: 'vp9', pix_fmt: 'yuv420p', tags: { ALPHA_MODE: '1' } }],
    })
    const prores = JSON.stringify({ streams: [{ codec_type: 'video', codec_name: 'prores', pix_fmt: 'yuva444p10le' }] })
    expect(parseFfprobe(vp9)?.alpha).toBe(true)
    for (const fmt of ['argb', 'bgra', 'gbrap10le', 'ya8'])
      expect(parseFfprobe(prores.replace('yuva444p10le', fmt))?.alpha).toBe(true)
    expect(parseFfprobe(prores)?.alpha).toBe(true)
  })

  it('没有视频流或 JSON 坏了时返回 null', () => {
    expect(parseFfprobe(JSON.stringify({ streams: [{ codec_type: 'audio', codec_name: 'aac' }] }))).toBeNull()
    expect(parseFfprobe('{')).toBeNull()
  })
})
