import type { SourceLocation } from '@dfs/contracts'
import { copyOf } from '@dfs/contracts'
import { relativeLocation } from '@/pick/layers'
import { sourceKey } from '@/pick/registrations'
import type { JsxSource } from '@/pick/sources'
import { holdSeconds, type UsedRange } from '@/solo/solo'
import { referencesCopy } from '../copy/timeline/references'
import { type PanelSpan, panelsOverlapping } from './panels'
import { isReference, referenceKey, type TimelineItem, type Track } from './tracks'

export type PathOf = (src: string | null) => string | null

export function codeLocationOf(source: JsxSource | null, roots: readonly string[]): SourceLocation | null {
  return source ? relativeLocation(source, roots) : null
}

export function locationText(location: SourceLocation) {
  return `${location.file}:${location.line}`
}

export function shortLocationText(location: SourceLocation) {
  return `${location.file.slice(location.file.lastIndexOf('/') + 1)}:${location.line}`
}

export function occurrenceText(occurrence: { index: number; total: number }) {
  return copyOf(referencesCopy).occurrence(occurrence.total, occurrence.index)
}

export function referenceItems(tracks: readonly Track[]): TimelineItem[] {
  return tracks.flatMap((track) => track.items.filter(isReference))
}

export function groupByFile(items: readonly TimelineItem[], pathOf: PathOf) {
  const groups = new Map<string, TimelineItem[]>()
  const seen = new Set<string>()
  const ordered = [...items].sort((a, b) => a.from - b.from || Number(a.sound) - Number(b.sound))
  for (const item of ordered) {
    if (!isReference(item)) continue
    const path = pathOf(item.src)
    const reference = referenceKey(item)
    if (!path || seen.has(reference)) continue
    seen.add(reference)
    const list = groups.get(path) ?? []
    list.push(item)
    groups.set(path, list)
  }
  return groups
}

export function otherReferences(groups: ReadonlyMap<string, TimelineItem[]>, path: string, item: TimelineItem) {
  return (groups.get(path) ?? []).filter((entry) => referenceKey(entry) !== referenceKey(item))
}

export function occurrenceAmong(items: readonly TimelineItem[], item: TimelineItem) {
  const key = sourceKey(item.at)
  if (!key) return null
  const seen = new Set<string>()
  const same = items
    .filter((entry) => !entry.sound && sourceKey(entry.at) === key)
    .sort((a, b) => a.from - b.from || a.to - b.to)
    .filter((entry) => !seen.has(referenceKey(entry)) && seen.add(referenceKey(entry)))
  if (same.length < 2) return null
  const index = same.findIndex((entry) => referenceKey(entry) === referenceKey(item))
  return index < 0 ? null : { index: index + 1, total: same.length }
}

export function occurrenceOf(items: readonly TimelineItem[], item: TimelineItem) {
  return occurrenceAmong(items.filter(isReference), item)
}

export type Selected = { kind: 'reference'; item: TimelineItem }

export function isSelectable(item: TimelineItem) {
  return isReference(item) || (item.kind === 'image' && item.names.length === 1)
}

function laneOf(item: TimelineItem) {
  if (item.line) return 'narration'
  return item.kind === 'video' ? 'video' : item.kind === 'image' ? 'image' : 'audio'
}

export function findSelected(tracks: readonly Track[], key: string): Selected | null {
  for (const track of tracks) {
    const item = track.items.find((entry) => entry.key === key)
    if (item && isSelectable(item)) return { kind: 'reference', item }
  }
  return null
}

function byStart<T extends { from: number; to: number; key: string }>(items: readonly T[]) {
  return [...items].sort((a, b) => a.from - b.from || a.to - b.to || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
}

export function adjacentSelected(tracks: readonly Track[], current: Selected, direction: 1 | -1): Selected | null {
  const lane = laneOf(current.item)
  const items = byStart(
    tracks.flatMap((track) => track.items.filter(isSelectable)).filter((item) => laneOf(item) === lane),
  )
  const index = items.findIndex((item) => item.key === current.item.key)
  const item = index < 0 ? undefined : items[index + direction]
  return item ? { kind: 'reference', item } : null
}

export function reselect(tracks: readonly Track[], previous: Selected, settled = true): Selected | null {
  const same = findSelected(tracks, previous.item.key)
  if (same) return same
  const before = previous.item
  const candidates = referenceItems(tracks).filter(
    (item) =>
      item.sound === before.sound &&
      item.kind === before.kind &&
      item.src === before.src &&
      sourceKey(item.at) === sourceKey(before.at),
  )
  const sameLine = before.line ? candidates.filter((item) => item.line?.id === before.line?.id) : []
  if (!settled && !sameLine.length) return previous
  const nearest = (sameLine.length ? sameLine : candidates).sort(
    (a, b) => Math.abs(a.from - before.from) - Math.abs(b.from - before.from),
  )[0]
  return nearest ? { kind: 'reference', item: nearest } : null
}

export interface ReferenceContext {
  kind: 'video' | 'audio'
  sound: boolean
  path: string
  filesIn: string
  at: SourceLocation | null
  outerAt: SourceLocation | null
  from: number
  to: number
  fps: number
  fileFrom: number | null
  fileTo: number | null
  fileHold: number
  loops: number | null
  panels: PanelSpan[]
  occurrence: { index: number; total: number } | null
  others: number
  asset: AssetMention | null
}

export interface AssetMention {
  id: string
  name: string | null
  path: string
  manifest: string | null
}

const HOLD_EPSILON_FRAMES = 0.5

export function fileRangeOf(item: TimelineItem): UsedRange | null {
  if (!item.media) return null
  const start = Math.max(0, item.media.start)
  const frames = item.to - item.from
  const to = start + frames * item.media.rate
  const length = item.fileLength
  if (length === undefined || !(length > 0) || to <= length) return { from: start, to }
  const from = Math.min(start, length)
  const played = item.media.rate > 0 ? (length - from) / item.media.rate : frames
  const held = item.loops !== null ? 0 : frames - played
  return held > HOLD_EPSILON_FRAMES ? { from, to: length, holdFrames: held } : { from, to: length }
}

export function referenceContext(
  item: TimelineItem,
  options: {
    path: string
    filesIn?: string
    fps: number
    panels: readonly PanelSpan[]
    roots: readonly string[]
    items: readonly TimelineItem[]
    others: number
    asset?: AssetMention | null
  },
): ReferenceContext {
  const range = fileRangeOf(item)
  return {
    kind: item.kind === 'video' ? 'video' : 'audio',
    sound: item.sound,
    path: options.path,
    filesIn: options.filesIn ?? 'public',
    at: codeLocationOf(item.at, options.roots),
    outerAt: item.at ? codeLocationOf(item.outerAt, options.roots) : null,
    from: item.from,
    to: item.to,
    fps: options.fps,
    fileFrom: range?.from ?? null,
    fileTo: range?.to ?? null,
    fileHold: range ? holdSeconds(range, options.fps) : 0,
    loops: item.loops,
    panels: panelsOverlapping(options.panels, item.from, item.to),
    occurrence: occurrenceOf(options.items, item),
    others: options.others,
    asset: options.asset ?? null,
  }
}
