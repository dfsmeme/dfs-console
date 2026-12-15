import type { PanelSpan, RulerLayer, RulerRow } from './panels'
import { anchorFrame, type Place, rangeFrames } from './place'
import { isSelectable, type PathOf, type Selected } from './references'
import { type NamedStart, shotStart } from './shot-jump'
import type { FrameRange } from './time-range'
import type { TimelineItem, Track } from './tracks'

export interface LocateFacts {
  spans: readonly PanelSpan[]
  rows: readonly RulerRow[]
  tracks: readonly Track[]
  starts: readonly NamedStart[]
  fps: number
  total: number
  pathOf: PathOf
}

export type Target = FrameRange & { selected?: Selected; segment?: string; range?: boolean }

function clipAt(tracks: readonly Track[], path: string, frame: number | null, pathOf: PathOf): TimelineItem | null {
  const items = tracks.flatMap((track) => track.items).filter((item) => isSelectable(item) && pathOf(item.src) === path)
  const away = (item: TimelineItem) => (frame === null ? item.from : Math.abs(item.from - frame))
  return items.sort((a, b) => away(a) - away(b) || Number(a.sound) - Number(b.sound))[0] ?? null
}

export function locatePlace(
  place: Place,
  { spans, rows, tracks, starts, fps, total, pathOf }: LocateFacts,
): Target | null {
  const itemTarget = (item: TimelineItem | undefined | null): Target | null =>
    item ? { from: item.from, to: item.to, selected: { kind: 'reference', item } } : null
  if (place.kind === 'range') {
    const range = rangeFrames(spans, place, fps, total)
    return range && { ...range, range: true }
  }
  if (place.kind === 'moment') {
    const frame = anchorFrame(spans, place.at, fps, total)
    return frame === null ? null : { from: Math.min(frame, total - 1), to: Math.min(frame + 1, total) }
  }
  if (place.kind === 'line')
    return itemTarget(tracks.flatMap((track) => track.items).find((item) => item.line?.id === place.id))
  if (place.kind === 'clip')
    return itemTarget(clipAt(tracks, place.path, anchorFrame(spans, place.at, fps, total), pathOf))
  const layer: RulerLayer = place.kind
  const segment = rows
    .filter((row) => row.layer === layer)
    .flatMap((row) => row.segments)
    .find((entry) => (layer === 'motion' ? entry.motion?.id === place.id : entry.open === place.id))
  if (segment) return { from: segment.from, to: segment.to, segment: segment.key }
  const from = layer === 'motion' ? null : shotStart(starts, place.id)
  return from === null ? null : { from, to: from + 1 }
}
