import { createHash } from 'node:crypto'
import path from 'node:path'
import type { MediaKind } from '../../shared/api.ts'

export interface CompressionConfig {
  enabled: boolean
  videoWidth: number
  videoBitrate: number
  audioBitrate: number
  imageMaxSide: number
  concurrency: number
}

export type Profile =
  | { kind: 'video'; width: number; videoBitrate: number; audioBitrate: number }
  | { kind: 'audio'; audioBitrate: number }
  | { kind: 'image'; maxSide: number }
  | { kind: 'font' }

export const PROFILE_VERSION = 1
export const KEEP_ORIGINAL_SUFFIX = '.use-original'
export const PART_SUFFIX = '.part'

const SOURCE_EXTENSIONS: Record<MediaKind, readonly string[]> = {
  font: ['.ttf', '.otf'],
  image: ['.jpg', '.jpeg', '.png', '.webp'],
  audio: ['.wav', '.mp3', '.m4a', '.aac', '.flac', '.ogg', '.opus'],
  video: ['.mp4', '.mov', '.webm', '.mkv'],
}

export const OUTPUT_EXTENSIONS: Record<MediaKind, string> = {
  font: '.woff2',
  image: '.webp',
  audio: '.m4a',
  video: '.mp4',
}

const KIND_BY_EXTENSION = new Map(
  Object.entries(SOURCE_EXTENSIONS).flatMap(([kind, extensions]) =>
    extensions.map((extension) => [extension, kind as MediaKind] as const),
  ),
)

export function kindOf(rel: string): MediaKind | null {
  return KIND_BY_EXTENSION.get(path.extname(rel).toLowerCase()) ?? null
}

export function profileOf(kind: MediaKind, config: CompressionConfig): Profile {
  switch (kind) {
    case 'video':
      return {
        kind,
        width: config.videoWidth,
        videoBitrate: config.videoBitrate,
        audioBitrate: config.audioBitrate,
      }
    case 'audio':
      return { kind, audioBitrate: config.audioBitrate }
    case 'image':
      return { kind, maxSide: config.imageMaxSide }
    case 'font':
      return { kind }
  }
}

export function profileKey(profile: Profile) {
  return createHash('sha256')
    .update(JSON.stringify({ version: PROFILE_VERSION, ...profile }))
    .digest('hex')
    .slice(0, 10)
}

export function outputFileFor(compressedDir: string, rel: string, kind: MediaKind, key: string) {
  return `${path.join(compressedDir, key, ...rel.split('/'))}${OUTPUT_EXTENSIONS[kind]}`
}

export function keepOriginalMarkerFor(compressedDir: string, rel: string, key: string) {
  return `${path.join(compressedDir, key, ...rel.split('/'))}${KEEP_ORIGINAL_SUFFIX}`
}

export function isFresh(derivedMtimeMs: number | null, sourceMtimeMs: number) {
  return derivedMtimeMs !== null && derivedMtimeMs > sourceMtimeMs
}

export function isSmaller(compressedBytes: number, originalBytes: number) {
  return compressedBytes < originalBytes
}
