import { execFile } from 'node:child_process'
import path from 'node:path'
import type { AssetKind } from '@dfs/contracts'
import type { MediaClass, MediaInfo } from '../shared/api.ts'

export const VIDEO_EXTENSIONS = [
  '.mp4',
  '.m4v',
  '.mov',
  '.mkv',
  '.flv',
  '.webm',
  '.avi',
  '.mts',
  '.m2ts',
  '.mpg',
  '.mpeg',
  '.3gp',
]
export const AUDIO_EXTENSIONS = [
  '.mp3',
  '.wav',
  '.m4a',
  '.aac',
  '.flac',
  '.ogg',
  '.oga',
  '.opus',
  '.aif',
  '.aiff',
  '.caf',
  '.wma',
  '.amr',
]
export const IMAGE_EXTENSIONS = [
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.avif',
  '.heic',
  '.heif',
  '.tif',
  '.tiff',
  '.bmp',
  '.svg',
]
export const MEDIA_EXTENSIONS = [...VIDEO_EXTENSIONS, ...AUDIO_EXTENSIONS, ...IMAGE_EXTENSIONS]

const MIME: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.mov': 'video/quicktime',
  '.mkv': 'video/x-matroska',
  '.flv': 'video/x-flv',
  '.webm': 'video/webm',
  '.avi': 'video/x-msvideo',
  '.mts': 'video/mp2t',
  '.m2ts': 'video/mp2t',
  '.mpg': 'video/mpeg',
  '.mpeg': 'video/mpeg',
  '.3gp': 'video/3gpp',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.flac': 'audio/flac',
  '.ogg': 'audio/ogg',
  '.oga': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.aif': 'audio/aiff',
  '.aiff': 'audio/aiff',
  '.caf': 'audio/x-caf',
  '.wma': 'audio/x-ms-wma',
  '.amr': 'audio/amr',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.avif': 'image/avif',
  '.heic': 'image/heic',
  '.heif': 'image/heif',
  '.tif': 'image/tiff',
  '.tiff': 'image/tiff',
  '.bmp': 'image/bmp',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.txt': 'text/plain; charset=utf-8',
  '.srt': 'text/plain; charset=utf-8',
  '.pdf': 'application/pdf',
  '.zip': 'application/zip',
}

export function extensionOf(name: string) {
  const ext = path.extname(name).toLowerCase()
  return /^\.[a-z0-9]{1,8}$/.test(ext) ? ext : ''
}

export function mimeOf(ext: string) {
  return MIME[ext] ?? 'application/octet-stream'
}

export function isMediaExtension(ext: string) {
  return MEDIA_EXTENSIONS.includes(ext)
}

export const EMPTY_INFO: MediaInfo = {
  format: null,
  duration: null,
  width: null,
  height: null,
  fps: null,
  videoCodec: null,
  audioCodec: null,
  pixelFormat: null,
  bitrate: null,
  audioChannels: null,
  sampleRate: null,
  rotation: 0,
  hasVideo: false,
  hasAudio: false,
  tags: { make: null, model: null, encoder: null, software: null, android: false },
}

interface FfprobeStream {
  codec_type?: string
  codec_name?: string
  pix_fmt?: string
  width?: number
  height?: number
  avg_frame_rate?: string
  r_frame_rate?: string
  channels?: number
  sample_rate?: string
  disposition?: { attached_pic?: number }
  tags?: Record<string, string>
  side_data_list?: { rotation?: number }[]
}

interface FfprobeOutput {
  streams?: FfprobeStream[]
  format?: { format_name?: string; duration?: string; bit_rate?: string; tags?: Record<string, string> }
}

function positive(value: unknown) {
  const number = Number(value)
  return Number.isFinite(number) && number > 0 ? number : null
}

function frameRate(raw: string | undefined) {
  if (!raw) return null
  const [num, den] = raw.split('/').map(Number)
  if (!num || !den) return null
  const fps = num / den
  return fps > 0 && fps < 1000 ? Math.round(fps * 1000) / 1000 : null
}

function lowerKeys(tags: Record<string, string> | undefined) {
  return Object.fromEntries(Object.entries(tags ?? {}).map(([key, value]) => [key.toLowerCase(), value]))
}

function rotationOf(stream: FfprobeStream) {
  const fromSide = stream.side_data_list?.find((entry) => typeof entry.rotation === 'number')?.rotation
  const fromTag = Number(lowerKeys(stream.tags).rotate)
  const value = fromSide ?? (Number.isFinite(fromTag) ? fromTag : 0)
  return (((Math.round(value / 90) * 90) % 360) + 360) % 360
}

export function parseFfprobe(json: string): MediaInfo | null {
  let parsed: FfprobeOutput
  try {
    parsed = JSON.parse(json) as FfprobeOutput
  } catch {
    return null
  }
  const streams = parsed.streams ?? []
  const video = streams.find((stream) => stream.codec_type === 'video' && !stream.disposition?.attached_pic)
  const audio = streams.find((stream) => stream.codec_type === 'audio')
  if (!video && !audio) return null
  const formatTags = lowerKeys(parsed.format?.tags)
  const videoTags = lowerKeys(video?.tags)
  const audioTags = lowerKeys(audio?.tags)
  const tag = (...keys: string[]) => {
    for (const key of keys) {
      const value = formatTags[key] ?? videoTags[key] ?? audioTags[key]
      if (value?.trim()) return value.trim()
    }
    return null
  }
  const rotation = video ? rotationOf(video) : 0
  const swap = rotation === 90 || rotation === 270
  const width = positive(video?.width)
  const height = positive(video?.height)
  return {
    format: parsed.format?.format_name ?? null,
    duration: positive(parsed.format?.duration),
    width: swap ? height : width,
    height: swap ? width : height,
    fps: video ? (frameRate(video.avg_frame_rate) ?? frameRate(video.r_frame_rate)) : null,
    videoCodec: video?.codec_name ?? null,
    audioCodec: audio?.codec_name ?? null,
    pixelFormat: video?.pix_fmt ?? null,
    bitrate: positive(parsed.format?.bit_rate),
    audioChannels: positive(audio?.channels),
    sampleRate: positive(audio?.sample_rate),
    rotation,
    hasVideo: Boolean(video),
    hasAudio: Boolean(audio),
    tags: {
      make: tag('com.apple.quicktime.make', 'make'),
      model: tag('com.apple.quicktime.model', 'model'),
      encoder: tag('encoder'),
      software: tag('com.apple.quicktime.software', 'software'),
      android: Boolean(tag('com.android.version', 'com.android.manufacturer')),
    },
  }
}

export type Prober = (file: string) => Promise<MediaInfo | null>

export const ffprobe: Prober = (file) => {
  const args = ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file]
  return new Promise((resolve) => {
    execFile('ffprobe', args, { windowsHide: true, maxBuffer: 4 << 20, timeout: 60_000 }, (error, stdout) => {
      resolve(error ? null : parseFfprobe(stdout))
    })
  })
}

const TEXT_CODECS = ['ansi', 'bintext', 'xbin', 'idf']
const IMAGE_CODECS = ['png', 'apng', 'mjpeg', 'jpegls', 'webp', 'gif', 'bmp', 'tiff', 'jpeg2000', 'jpegxl', 'qoi']

function isStill(info: MediaInfo) {
  return info.duration === null || info.duration < 0.05
}

export function mediaClassOf(ext: string, info: MediaInfo | null): MediaClass {
  if (IMAGE_EXTENSIONS.includes(ext)) return 'image'
  if (!info) return 'other'
  const picture = info.hasVideo && !TEXT_CODECS.includes(info.videoCodec ?? '')
  if (picture && isStill(info) && !VIDEO_EXTENSIONS.includes(ext)) {
    const decoded = Boolean(info.width && info.height)
    return decoded && IMAGE_CODECS.includes(info.videoCodec ?? '') ? 'image' : 'other'
  }
  if (picture) return 'video'
  if (info.hasAudio) return 'audio'
  return 'other'
}

const WORD = (words: string) => new RegExp(`(?<![a-z])(?:${words})(?![a-z])`, 'i')

const NAME_HINTS: { kind: AssetKind; pattern: RegExp }[] = [
  { kind: 'screen', pattern: /\u5c4f\u5e55\u5f55\u5236|\u5f55\u5c4f|screen ?record|screencast/i },
  { kind: 'screen', pattern: WORD('rec|screen|screens') },
  { kind: 'render', pattern: /\u6210\u7247/ },
  { kind: 'render', pattern: WORD('final|renders?|rendered|exports?|exported|out') },
  { kind: 'footage', pattern: /\u5b9e\u62cd|footage|b-?roll/i },
  { kind: 'footage', pattern: WORD('camera|cam|dji|gopro') },
  { kind: 'footage', pattern: /^(img|mvi|dsc|vid|pxl)_?\d+/i },
  { kind: 'screen', pattern: /^\d{4}-\d{2}-\d{2}[ _]\d{2}-\d{2}-\d{2}/ },
]

const RECORDER_EXTENSIONS = ['.mkv', '.flv']
const RECORDER_TAG = /(?<![a-z])obs(?![a-z])/i

const SCREEN_ASPECTS = [16 / 10, 3 / 2, 1.539, 1.547, 1.5455]

function looksLikeScreen(info: MediaInfo) {
  if (!info.width || !info.height) return false
  const ratio = info.width / info.height
  if (info.width >= 2560 && SCREEN_ASPECTS.some((aspect) => Math.abs(ratio - aspect) < 0.01)) return true
  return false
}

function fromScreenRecorder(fileName: string, info: MediaInfo) {
  if (RECORDER_EXTENSIONS.includes(extensionOf(fileName))) return true
  return [info.tags.encoder, info.tags.software].some((tag) => tag !== null && RECORDER_TAG.test(tag))
}

export function guessKind(fileName: string, relativePath: string | null, info: MediaInfo | null, media: MediaClass) {
  if (media === 'image') return 'image'
  if (media === 'audio') return 'audio'
  if (media !== 'video' || !info) return 'other'
  const haystacks = [path.basename(fileName), ...(relativePath ? relativePath.split(/[\\/]/).slice(0, -1) : [])]
  for (const hint of NAME_HINTS) {
    if (haystacks.some((text) => hint.pattern.test(text))) return hint.kind
  }
  if (info.tags.make || info.tags.model || info.tags.android) return 'footage'
  if (fromScreenRecorder(fileName, info)) return 'screen'
  if (looksLikeScreen(info)) return 'screen'
  if (info.tags.encoder?.startsWith('Lavf') && !info.tags.software) return 'render'
  return 'screen'
}

const PLAYABLE_VIDEO = ['h264', 'vp8', 'vp9', 'av1']
const PLAYABLE_AUDIO = ['aac', 'mp3', 'opus', 'vorbis', 'flac', 'pcm_s16le', 'pcm_s24le', 'pcm_f32le', 'pcm_u8']
const VIEWABLE_IMAGES = ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.avif', '.svg', '.bmp']

export function originalPlayable(media: MediaClass, ext: string, info: MediaInfo | null) {
  if (media === 'image') return VIEWABLE_IMAGES.includes(ext)
  if (!info) return false
  const audioOk = !info.audioCodec || PLAYABLE_AUDIO.includes(info.audioCodec)
  if (media === 'audio') return audioOk && ext !== '.aif' && ext !== '.aiff' && ext !== '.caf'
  if (media === 'video') {
    return Boolean(info.videoCodec && PLAYABLE_VIDEO.includes(info.videoCodec)) && audioOk && ext !== '.flv'
  }
  return false
}
