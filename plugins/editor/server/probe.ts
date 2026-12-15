import { execFile } from 'node:child_process'

export interface VideoProbe {
  codec: string
  pixelFormat: string
  width: number
  height: number
  alpha: boolean
}

interface FfprobeStream {
  codec_type?: string
  codec_name?: string
  pix_fmt?: string
  width?: number
  height?: number
  tags?: Record<string, string>
}

export function hasAlphaPixels(pixelFormat: string) {
  return /^(yuva|gbrap|rgba|argb|bgra|abgr|ya\d|ayuv|vuya)/.test(pixelFormat)
}

export function parseFfprobe(json: string): VideoProbe | null {
  let streams: FfprobeStream[]
  try {
    streams = (JSON.parse(json) as { streams?: FfprobeStream[] }).streams ?? []
  } catch {
    return null
  }
  const video = streams.find((stream) => stream.codec_type === 'video')
  if (!video?.codec_name) return null
  const tags = Object.fromEntries(Object.entries(video.tags ?? {}).map(([key, value]) => [key.toLowerCase(), value]))
  const pixelFormat = video.pix_fmt ?? ''
  return {
    codec: video.codec_name,
    pixelFormat,
    width: video.width ?? 0,
    height: video.height ?? 0,
    alpha: tags.alpha_mode === '1' || hasAlphaPixels(pixelFormat),
  }
}

export function ffprobe(file: string): Promise<VideoProbe | null> {
  const args = [
    '-v',
    'error',
    '-print_format',
    'json',
    '-show_entries',
    'stream=codec_type,codec_name,pix_fmt,width,height:stream_tags',
    file,
  ]
  return new Promise((resolve) => {
    execFile('ffprobe', args, { windowsHide: true, maxBuffer: 1 << 20, timeout: 30_000 }, (error, stdout) => {
      resolve(error ? null : parseFfprobe(stdout))
    })
  })
}
