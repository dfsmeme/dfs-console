import { describe, expect, it } from 'vitest'
import type { MediaInfo } from '../shared/api.ts'
import {
  EMPTY_INFO,
  extensionOf,
  guessKind,
  isMediaExtension,
  mediaClassOf,
  mimeOf,
  originalPlayable,
  parseFfprobe,
} from './probe.ts'

function probeJson(streams: unknown[], format: Record<string, unknown> = {}) {
  return JSON.stringify({ streams, format: { format_name: 'mov,mp4', duration: '12.5', bit_rate: '9000', ...format } })
}

const video = (info: Partial<MediaInfo> = {}): MediaInfo => ({
  ...EMPTY_INFO,
  duration: 60,
  width: 1920,
  height: 1080,
  videoCodec: 'h264',
  hasVideo: true,
  ...info,
})

describe('读 ffprobe 的输出', () => {
  it('取时长、分辨率、帧率、编码和标签', () => {
    const info = parseFfprobe(
      probeJson(
        [
          { codec_type: 'video', codec_name: 'hevc', width: 3840, height: 2160, avg_frame_rate: '60000/1001' },
          { codec_type: 'audio', codec_name: 'aac', channels: 2, sample_rate: '48000' },
        ],
        { tags: { 'com.apple.quicktime.make': 'Apple', 'com.apple.quicktime.model': 'iPhone 17' } },
      ),
    )
    expect(info).toMatchObject({
      duration: 12.5,
      width: 3840,
      height: 2160,
      fps: 59.94,
      videoCodec: 'hevc',
      audioCodec: 'aac',
      audioChannels: 2,
      sampleRate: 48000,
      hasVideo: true,
      hasAudio: true,
      tags: { make: 'Apple', model: 'iPhone 17' },
    })
  })

  it('手机竖着拍的（旋转 90 度）按看到的宽高记', () => {
    const info = parseFfprobe(
      probeJson([
        { codec_type: 'video', codec_name: 'h264', width: 1920, height: 1080, side_data_list: [{ rotation: -90 }] },
      ]),
    )
    expect(info).toMatchObject({ width: 1080, height: 1920, rotation: 270 })
  })

  it('音频里的封面图不算画面', () => {
    const info = parseFfprobe(
      probeJson([
        { codec_type: 'audio', codec_name: 'mp3' },
        { codec_type: 'video', codec_name: 'mjpeg', width: 500, height: 500, disposition: { attached_pic: 1 } },
      ]),
    )
    expect(info).toMatchObject({ hasVideo: false, hasAudio: true, width: null })
  })

  it('读不出来或没有音视频时回 null', () => {
    expect(parseFfprobe('nope')).toBeNull()
    expect(parseFfprobe(probeJson([{ codec_type: 'data' }]))).toBeNull()
  })
})

describe('文件的种类', () => {
  it('扩展名、MIME', () => {
    expect(extensionOf('录屏 01.MOV')).toBe('.mov')
    expect(extensionOf('noext')).toBe('')
    expect(mimeOf('.mov')).toBe('video/quicktime')
    expect(mimeOf('.xyz')).toBe('application/octet-stream')
    expect(isMediaExtension('.heic')).toBe(true)
    expect(isMediaExtension('.json')).toBe(false)
  })

  it('图片按扩展名，单帧的视频流不算视频', () => {
    expect(mediaClassOf('.png', video({ duration: null }))).toBe('image')
    expect(mediaClassOf('.mov', video())).toBe('video')
    expect(mediaClassOf('.wav', { ...EMPTY_INFO, hasAudio: true })).toBe('audio')
    expect(mediaClassOf('.zip', null)).toBe('other')
  })

  it('扩展名不是图片的单帧：认得的图片编码、解得出宽高才算图片', () => {
    expect(mediaClassOf('', video({ duration: null, videoCodec: 'png' }))).toBe('image')
    expect(mediaClassOf('.dat', video({ duration: null, videoCodec: 'mjpeg' }))).toBe('image')
    expect(mediaClassOf('.dat', video({ duration: null, videoCodec: 'png', width: null, height: null }))).toBe('other')
    expect(mediaClassOf('.dat', video({ duration: null, videoCodec: 'h264' }))).toBe('other')
  })

  it('随机内容的 .bin（ffprobe 当成 bintext 画面）不算图片也不算视频', () => {
    const bin = parseFfprobe(
      JSON.stringify({
        streams: [{ codec_type: 'video', codec_name: 'bintext', width: 1280, height: 10000, r_frame_rate: '25/1' }],
        format: { format_name: 'bin' },
      }),
    )
    expect(mediaClassOf('.bin', bin)).toBe('other')
    expect(mediaClassOf('.txt', video({ videoCodec: 'ansi', duration: 3 }))).toBe('other')
  })
})

const lavf = { ...EMPTY_INFO.tags, encoder: 'Lavf61.7.100' }

describe('按文件猜素材的种类', () => {
  it.each([
    ['Screen Recording 2026-11-03 at 10.11.12.mov', null, video(), 'screen'],
    ['屏幕录制2026-11-03.mov', null, video(), 'screen'],
    ['r01.mov', 'rec/r01.mov', video(), 'screen'],
    ['002_final.mp4', null, video(), 'render'],
    ['clip.mp4', 'out/clip.mp4', video(), 'render'],
    ['IMG_0423.MOV', null, video(), 'footage'],
    ['a.mov', null, video({ tags: { ...EMPTY_INFO.tags, make: 'Apple', model: 'iPhone 17' } }), 'footage'],
    ['a.mp4', null, video({ tags: { ...EMPTY_INFO.tags, android: true } }), 'footage'],
    ['a.mov', null, video({ width: 3024, height: 1964 }), 'screen'],
    ['a.mp4', null, video({ tags: { ...EMPTY_INFO.tags, encoder: 'Lavf61.7.100' } }), 'render'],
    ['a.mov', null, video(), 'screen'],
    ['2025-10-02 14-31-07.mkv', null, video({ width: 3840, height: 2160, tags: lavf }), 'screen'],
    ['2025-10-02 14-31-07.mp4', null, video({ width: 3840, height: 2160, tags: lavf }), 'screen'],
    ['2025-10-02_14-31-07.mp4', null, video({ tags: lavf }), 'screen'],
    ['2025-10-02 14-31-07 final.mp4', null, video({ tags: lavf }), 'render'],
    ['take.mkv', null, video({ width: 3840, height: 2160, tags: lavf }), 'screen'],
    ['take.flv', null, video({ tags: lavf }), 'screen'],
    ['take.mp4', null, video({ tags: { ...lavf, encoder: 'OBS Studio (31.0.2)' } }), 'screen'],
    ['take.webm', null, video({ tags: lavf }), 'render'],
    ['20251002_143107.mp4', null, video({ tags: { ...EMPTY_INFO.tags, android: true } }), 'footage'],
  ] as const)('%s → %s', (name, rel, info, kind) => {
    expect(guessKind(name, rel, info, 'video')).toBe(kind)
  })

  it('音频是录音，图片是图片，别的是其他', () => {
    expect(guessKind('x.wav', null, null, 'audio')).toBe('audio')
    expect(guessKind('x.png', null, null, 'image')).toBe('image')
    expect(guessKind('x.zip', null, null, 'other')).toBe('other')
  })
})

describe('浏览器能不能直接放原文件', () => {
  it('H.264 能放，ProRes、HEVC 不能', () => {
    expect(originalPlayable('video', '.mp4', video())).toBe(true)
    expect(originalPlayable('video', '.mov', video({ videoCodec: 'prores' }))).toBe(false)
    expect(originalPlayable('video', '.mov', video({ videoCodec: 'hevc' }))).toBe(false)
    expect(originalPlayable('video', '.mov', video({ audioCodec: 'pcm_s24be' }))).toBe(false)
    expect(originalPlayable('video', '.flv', video())).toBe(false)
  })

  it('WAV、MP3 能放，AIFF 不能；HEIC、TIFF 看不了', () => {
    const audio = { ...EMPTY_INFO, hasAudio: true }
    expect(originalPlayable('audio', '.wav', { ...audio, audioCodec: 'pcm_s16le' })).toBe(true)
    expect(originalPlayable('audio', '.aiff', { ...audio, audioCodec: 'pcm_s16be' })).toBe(false)
    expect(originalPlayable('image', '.png', null)).toBe(true)
    expect(originalPlayable('image', '.heic', null)).toBe(false)
  })
})
