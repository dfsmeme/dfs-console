import { useEffect, useState } from 'react'
import { mediaApiUrl } from '@/lib/media-site'
import { MAX_THUMBNAIL_TILES, THUMBNAIL_TILE_HEIGHT, THUMBNAIL_TILE_WIDTH } from '../../../shared/api'
import type { MediaSpan } from './sequences'

export interface PublicMedia {
  path: string
  version: string | null
}

export function publicMediaOf(src: string | null, bases: readonly string[], origin: string): PublicMedia | null {
  if (!src) return null
  let url: URL
  try {
    url = new URL(src, origin)
  } catch {
    return null
  }
  if (url.origin !== new URL(origin).origin) return null
  for (const base of bases) {
    const prefix = base.endsWith('/') ? base : `${base}/`
    if (url.pathname.startsWith(prefix) && url.pathname.length > prefix.length) {
      return { path: url.pathname.slice(prefix.length), version: url.searchParams.get('v') }
    }
  }
  return null
}

export function decodePublicPath(path: string) {
  try {
    return path.split('/').map(decodeURIComponent).join('/')
  } catch {
    return path
  }
}

export function publicPathFromSrc(src: string | null, bases: readonly string[], origin: string) {
  const media = publicMediaOf(src, bases, origin)
  return media ? decodePublicPath(media.path) : null
}

function mediaQuery(media: PublicMedia, extra: Record<string, string> = {}) {
  const params = new URLSearchParams({ path: media.path, ...extra })
  if (media.version) params.set('v', media.version)
  return params.toString()
}

export function posterUrl(media: PublicMedia) {
  return mediaApiUrl(`thumbnails?${mediaQuery(media, { from: '1', to: '2', count: '1' })}`)
}

export function waveformUrl(media: PublicMedia) {
  return mediaApiUrl(`waveform?${mediaQuery(media)}`)
}

const peaksCache = new Map<string, Promise<Float32Array | null>>()

export function loadPeaks(url: string) {
  let entry = peaksCache.get(url)
  if (!entry) {
    entry = fetch(url)
      .then((res) => (res.ok && res.status !== 204 ? res.arrayBuffer() : null))
      .then((buffer) => (buffer && buffer.byteLength >= 4 ? new Float32Array(buffer) : null))
      .catch(() => null)
    peaksCache.set(url, entry)
  }
  return entry
}

export function usePeaks(url: string | null) {
  const [peaks, setPeaks] = useState<{ url: string; data: Float32Array | null } | null>(null)
  useEffect(() => {
    if (!url) return
    let active = true
    loadPeaks(url).then((data) => {
      if (active) setPeaks({ url, data })
    })
    return () => {
      active = false
    }
  }, [url])
  return peaks && peaks.url === url ? peaks.data : null
}

export function peakBetween(peaks: Float32Array, peaksPerSecond: number, fromSeconds: number, toSeconds: number) {
  const start = Math.max(0, Math.floor(fromSeconds * peaksPerSecond))
  const end = Math.min(peaks.length, Math.max(start + 1, Math.ceil(toSeconds * peaksPerSecond)))
  let max = 0
  for (let index = start; index < end; index++) {
    const value = peaks[index] ?? 0
    if (value > max) max = value
  }
  return max
}

export const TILES_PER_PAGE = 16
export const TILE_ASPECT = THUMBNAIL_TILE_WIDTH / THUMBNAIL_TILE_HEIGHT

export function tileFrames(pixelsPerFrame: number, tileWidth: number) {
  if (pixelsPerFrame <= 0) return Number.POSITIVE_INFINITY
  const steps = Math.ceil(2 * Math.log2(tileWidth / pixelsPerFrame))
  return 2 ** (steps / 2)
}

export interface ThumbnailTile {
  index: number
  from: number
  to: number
  page: number
  slot: number
}

export function visibleTiles(
  block: { from: number; to: number },
  frames: number,
  visible: { from: number; to: number },
): ThumbnailTile[] {
  if (!Number.isFinite(frames) || frames <= 0) return []
  const first = Math.max(0, Math.floor((visible.from - block.from) / frames))
  const last = Math.ceil((Math.min(block.to, visible.to) - block.from) / frames)
  const tiles: ThumbnailTile[] = []
  for (let index = first; index < last; index++) {
    const from = block.from + index * frames
    if (from >= block.to) break
    tiles.push({
      index,
      from,
      to: Math.min(block.to, from + frames),
      page: Math.floor(index / TILES_PER_PAGE),
      slot: index % TILES_PER_PAGE,
    })
  }
  return tiles
}

function roundSeconds(value: number) {
  return Number(Math.max(0, value).toFixed(3))
}

export function thumbnailPageUrl(media: PublicMedia, span: MediaSpan, frames: number, page: number) {
  const startTile = page * TILES_PER_PAGE
  const from = roundSeconds(span.start + startTile * frames * span.rate)
  let to = roundSeconds(span.start + (startTile + TILES_PER_PAGE) * frames * span.rate)
  if (to <= from) to = from + 0.001
  const count = Math.min(TILES_PER_PAGE, MAX_THUMBNAIL_TILES)
  return mediaApiUrl(`thumbnails?${mediaQuery(media, { from: String(from), to: String(to), count: String(count) })}`)
}
