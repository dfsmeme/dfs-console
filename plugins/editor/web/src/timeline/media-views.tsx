import { useMemo } from 'react'
import { PEAKS_PER_SECOND } from '../../../shared/api'
import {
  type PublicMedia,
  peakBetween,
  TILE_ASPECT,
  TILES_PER_PAGE,
  thumbnailPageUrl,
  tileFrames,
  usePeaks,
  visibleTiles,
  waveformUrl,
} from './media'
import type { TimelineItem } from './tracks'

export interface VisibleRange {
  from: number
  to: number
}

interface MediaViewProps {
  item: TimelineItem
  media: PublicMedia
  pixelsPerFrame: number
  visible: VisibleRange
  height: number
}

export function WaveformView({ item, media, pixelsPerFrame, visible, height }: MediaViewProps) {
  const span = item.media
  const peaks = usePeaks(span ? waveformUrl(media) : null)
  const start = Math.max(item.from, visible.from)
  const end = Math.min(item.to, visible.to)
  const left = Math.floor((start - item.from) * pixelsPerFrame)
  const right = Math.ceil((end - item.from) * pixelsPerFrame)
  const path = useMemo(() => {
    if (!peaks || !span || right <= left) return ''
    const middle = height / 2
    const reach = middle - 1
    const parts: string[] = []
    for (let x = left; x < right; x++) {
      const frame = item.from + x / pixelsPerFrame
      const seconds = span.start + (frame - item.from) * span.rate
      const peak = peakBetween(peaks, PEAKS_PER_SECOND, seconds, seconds + span.rate / pixelsPerFrame)
      const amplitude = Math.max(0.5, Math.sqrt(peak) * reach)
      parts.push(`M${x - left + 0.5} ${(middle - amplitude).toFixed(1)}V${(middle + amplitude).toFixed(1)}`)
    }
    return parts.join('')
  }, [peaks, span, left, right, height, item.from, pixelsPerFrame])
  if (!path) return null
  return (
    <svg
      className="pointer-events-none absolute top-0 text-muted-foreground"
      style={{ left, width: right - left, height }}
      width={right - left}
      height={height}
      aria-hidden="true"
      data-testid="waveform"
    >
      <path d={path} stroke="currentColor" strokeWidth={1} strokeOpacity={0.45} />
    </svg>
  )
}

export function ThumbnailTiles({
  item,
  media,
  pixelsPerFrame,
  settledPixelsPerFrame,
  visible,
  height,
}: MediaViewProps & { settledPixelsPerFrame: number }) {
  const span = item.media
  if (!span) return null
  const tileWidth = height * TILE_ASPECT
  const frames = tileFrames(settledPixelsPerFrame, tileWidth)
  const tiles = visibleTiles(item, frames, {
    from: Math.max(item.from, visible.from),
    to: Math.min(item.to, visible.to),
  })
  const slot = frames * pixelsPerFrame
  const scale = Math.max(1, slot / tileWidth)
  const scaledWidth = tileWidth * scale
  const scaledHeight = height * scale
  return (
    <>
      {tiles.map((tile) => (
        <div
          key={tile.index}
          className="pointer-events-none absolute top-0 bg-no-repeat"
          data-testid="thumbnail-tile"
          style={{
            left: (tile.from - item.from) * pixelsPerFrame,
            width: Math.max(1, (tile.to - tile.from) * pixelsPerFrame),
            height,
            backgroundImage: `url("${thumbnailPageUrl(media, span, frames, tile.page)}")`,
            backgroundSize: `${TILES_PER_PAGE * scaledWidth}px ${scaledHeight}px`,
            backgroundPosition: `${-tile.slot * scaledWidth}px ${-(scaledHeight - height) / 2}px`,
          }}
        />
      ))}
    </>
  )
}
