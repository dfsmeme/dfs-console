import { execFile } from 'node:child_process'
import type { CompressedState, CompressionStatus, MediaInfo } from '../shared/api.ts'
import type { PreviewDecision } from './compression/manager.ts'
import type { SourceFile } from './waveform.ts'

export interface ProbedMedia {
  duration: number | null
  width: number | null
  height: number | null
  fps: number | null
  videoCodec: string | null
  audioCodec: string | null
  hasVideo: boolean
  hasAudio: boolean
}

interface FfprobeStream {
  codec_type?: string
  codec_name?: string
  width?: number
  height?: number
  avg_frame_rate?: string
  r_frame_rate?: string
  disposition?: { attached_pic?: number }
}

const EMPTY_PROBE: ProbedMedia = {
  duration: null,
  width: null,
  height: null,
  fps: null,
  videoCodec: null,
  audioCodec: null,
  hasVideo: false,
  hasAudio: false,
}

export function frameRateOf(value: string | undefined) {
  const match = value ? /^(\d+(?:\.\d+)?)(?:\/(\d+(?:\.\d+)?))?$/.exec(value) : null
  if (!match) return null
  const rate = Number(match[1]) / (match[2] === undefined ? 1 : Number(match[2]))
  return Number.isFinite(rate) && rate > 0 && rate <= 1000 ? Math.round(rate * 1000) / 1000 : null
}

function codecOf(stream: FfprobeStream | undefined) {
  return typeof stream?.codec_name === 'string' && stream.codec_name ? stream.codec_name : null
}
const CACHE_LIMIT = 500

function positive(value: unknown) {
  const number = typeof value === 'string' ? Number(value) : value
  return typeof number === 'number' && Number.isFinite(number) && number > 0 ? number : null
}

export function parseMediaProbe(json: string): ProbedMedia {
  let data: { streams?: FfprobeStream[]; format?: { duration?: unknown } }
  try {
    data = JSON.parse(json) ?? {}
  } catch {
    return EMPTY_PROBE
  }
  const streams = Array.isArray(data.streams) ? data.streams : []
  const video = streams.find((stream) => stream.codec_type === 'video' && stream.disposition?.attached_pic !== 1)
  const audio = streams.find((stream) => stream.codec_type === 'audio')
  return {
    duration: positive(data.format?.duration),
    width: positive(video?.width),
    height: positive(video?.height),
    fps: frameRateOf(video?.avg_frame_rate) ?? frameRateOf(video?.r_frame_rate),
    videoCodec: codecOf(video),
    audioCodec: codecOf(audio),
    hasVideo: video !== undefined,
    hasAudio: audio !== undefined,
  }
}

export type MediaProber = (file: string) => Promise<ProbedMedia>

export const probeMedia: MediaProber = (file) => {
  const args = [
    '-v',
    'error',
    '-print_format',
    'json',
    '-show_entries',
    'format=duration:stream=codec_type,codec_name,width,height,avg_frame_rate,r_frame_rate:stream_disposition=attached_pic',
    file,
  ]
  return new Promise((resolve) => {
    execFile('ffprobe', args, { windowsHide: true, maxBuffer: 1 << 20, timeout: 30_000 }, (error, stdout) => {
      resolve(error ? EMPTY_PROBE : parseMediaProbe(stdout))
    })
  })
}

export function compressedStateOf(
  status: CompressionStatus | null,
  rel: string,
  decided: PreviewDecision,
): CompressedState {
  if (!status?.enabled) return 'off'
  if (decided === 'compressed') return 'ready'
  if (status.failed.some((failure) => failure.path === rel)) return 'failed'
  if (decided === 'waiting' || status.pending.includes(rel)) return 'pending'
  return 'original'
}

export class MediaInfoReader {
  private cache = new Map<string, Promise<ProbedMedia>>()

  private readonly probe: MediaProber

  constructor(probe: MediaProber = probeMedia) {
    this.probe = probe
  }

  async read(source: SourceFile, compressed: CompressedState): Promise<MediaInfo> {
    const key = `${source.rel}|${source.size}|${source.mtimeMs}`
    let probed = this.cache.get(key)
    if (!probed) {
      probed = this.probe(source.file)
      this.cache.set(key, probed)
      if (this.cache.size > CACHE_LIMIT) this.cache.delete(this.cache.keys().next().value as string)
    }
    return { path: source.rel, size: source.size, ...(await probed), compressed }
  }
}
