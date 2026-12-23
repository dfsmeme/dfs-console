import { bothOf, copyOf, type LocalizedText, localized, shotOfMarker } from '@dfs/contracts'
import type { CodeSpan } from '@/timeline/panels'
import type { TimelineItem, Track } from '@/timeline/tracks'
import type { MediaTag, MediaTagName } from '../../../shared/api'
import { timelineMessageCopy } from '../copy/hyperframes/timeline-message'

export interface FrameClip {
  id: string | null
  label: string
  start: number
  duration: number
  kind: string
  compositionId: string | null
  parentCompositionId: string | null
  assetUrl: string | null
  tagName: string | null
  playbackStart: number
  playbackRate: number
  muted?: boolean
}

export interface FrameScene {
  id: string
  label: string
  start: number
  duration: number
}

export interface FrameTimeline {
  fps: number
  width: number
  height: number
  durationInFrames: number
  clips: FrameClip[]
  scenes: FrameScene[]
}

export interface ClipFacts {
  text: string
  track: string | null
}

export interface FrameMarker {
  name: string
  time: number
}

export interface FrameFacts {
  clips: ReadonlyMap<string, ClipFacts>
  markers: readonly FrameMarker[]
}

export interface ShotMarker {
  shot: string
  time: number
}

export type RowKind = 'captions' | 'video' | 'image' | 'element' | 'audio'

export interface RowItem {
  key: string
  label: string
  parent: string | null
  detail: string[]
  from: number
  to: number
  item: TimelineItem | null
}

export interface FrameRow {
  key: string
  kind: RowKind
  label: string
  items: RowItem[]
}

export interface FrameTracks {
  panels: CodeSpan[]
  tracks: Track[]
  all: Track[]
}

export interface FrameSources {
  relOf: (assetUrl: string | null) => string | null
  tags: readonly MediaTag[]
  lengthOf: (path: string | null) => number | null
}

const NO_SOURCES: FrameSources = { relOf: () => null, tags: [], lengthOf: () => null }
const MEDIA_ROWS: ReadonlySet<RowKind> = new Set<RowKind>(['video', 'audio', 'image'])
const TAG_OF_KIND: Record<string, MediaTagName> = { video: 'video', audio: 'audio', image: 'img' }

const CAPTIONS = /caption|subtitle|\u5b57\u5e55/i
const ROW_LABELS: Record<RowKind, LocalizedText> = {
  captions: bothOf(timelineMessageCopy, 'caption'),
  video: bothOf(timelineMessageCopy, 'video'),
  image: bothOf(timelineMessageCopy, 'image'),
  element: bothOf(timelineMessageCopy, 'element'),
  audio: bothOf(timelineMessageCopy, 'sound'),
}
const ROW_ORDER: readonly RowKind[] = ['video', 'audio', 'captions', 'image', 'element']
const TEXT_LIMIT = 60

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function number(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function text(value: unknown) {
  return typeof value === 'string' && value ? value : null
}

function listOf<T>(value: unknown, read: (entry: Record<string, unknown>) => T | null): T[] {
  return (Array.isArray(value) ? value : []).flatMap((entry) => {
    const parsed = isRecord(entry) ? read(entry) : null
    return parsed ? [parsed] : []
  })
}

function spanOf(entry: Record<string, unknown>) {
  const start = number(entry.start)
  const duration = number(entry.duration)
  return start !== null && duration !== null && duration > 0 ? { start, duration } : null
}

export function parseTimeline(data: Record<string, unknown>): FrameTimeline | null {
  const rate = isRecord(data.fps) ? data.fps : {}
  const numerator = number(rate.numerator)
  const denominator = number(rate.denominator)
  const fps = numerator && denominator ? numerator / denominator : 30
  const width = number(data.compositionWidth)
  const height = number(data.compositionHeight)
  const durationInFrames = number(data.durationInFrames)
  if (!width || !height || !durationInFrames || durationInFrames <= 0) return null
  return {
    fps,
    width,
    height,
    durationInFrames: Math.round(durationInFrames),
    clips: listOf(data.clips, (entry) => {
      const span = spanOf(entry)
      return span
        ? {
            ...span,
            id: text(entry.id),
            label: text(entry.label) ?? text(entry.id) ?? '',
            kind: text(entry.kind) ?? 'element',
            compositionId: text(entry.compositionId),
            parentCompositionId: text(entry.parentCompositionId),
            assetUrl: text(entry.assetUrl),
            tagName: text(entry.tagName),
            playbackStart: Math.max(0, number(entry.playbackStart) ?? 0),
            playbackRate: (number(entry.playbackRate) ?? 0) > 0 ? (entry.playbackRate as number) : 1,
            ...(typeof entry.muted === 'boolean' ? { muted: entry.muted } : {}),
          }
        : null
    }),
    scenes: listOf(data.scenes, (entry) => {
      const span = spanOf(entry)
      const id = text(entry.id)
      return span && id ? { ...span, id, label: text(entry.label) ?? id } : null
    }),
  }
}

export function sameTimeline(a: FrameTimeline | null, b: FrameTimeline) {
  return a !== null && JSON.stringify(a) === JSON.stringify(b)
}

function shorten(value: string) {
  const line = value.replace(/\s+/g, ' ').trim()
  return line.length > TEXT_LIMIT ? `${line.slice(0, TEXT_LIMIT)}…` : line
}

function fileName(url: string | null) {
  const path = url?.split(/[?#]/, 1)[0]
  const name = path?.slice(path.lastIndexOf('/') + 1)
  try {
    return name ? decodeURIComponent(name) : null
  } catch {
    return name ?? null
  }
}

function lanes(items: RowItem[]): RowItem[][] {
  const rows: RowItem[][] = []
  for (const item of [...items].sort((a, b) => a.from - b.from || b.to - a.to)) {
    const free = rows.find((row) => (row.at(-1) as RowItem).to <= item.from)
    if (free) free.push(item)
    else rows.push([item])
  }
  return rows
}

function captionCompositions(timeline: FrameTimeline, facts: ReadonlyMap<string, ClipFacts>) {
  return new Set(
    timeline.clips.flatMap(({ kind, id, compositionId }) =>
      kind === 'composition' && compositionId && (facts.get(id ?? '')?.track ?? compositionId).match(CAPTIONS)
        ? [compositionId]
        : [],
    ),
  )
}

function kindOf(clip: FrameClip, captions: ReadonlySet<string>): RowKind {
  if (clip.parentCompositionId && captions.has(clip.parentCompositionId)) return 'captions'
  return clip.kind === 'video' || clip.kind === 'audio' || clip.kind === 'image' ? clip.kind : 'element'
}

export function shotMarkers(markers: readonly FrameMarker[]): ShotMarker[] {
  return markers
    .flatMap(({ name, time }) => {
      const shot = shotOfMarker(name)
      return shot && time >= 0 ? [{ shot, time }] : []
    })
    .sort((a, b) => a.time - b.time)
}

function markerSpans(markers: readonly ShotMarker[], fps: number, total: number): CodeSpan[] {
  const frameAt = (seconds: number) => Math.min(total, Math.max(0, Math.round(seconds * fps)))
  return markers.flatMap(({ shot, time }, index) => {
    const from = frameAt(time)
    const next = markers[index + 1]
    const to = next ? frameAt(next.time) : total
    return from < total ? [{ code: shot, note: null, from, to: Math.max(from + 1, to) }] : []
  })
}

function tagNameOf(clip: FrameClip): MediaTagName | null {
  const tag = clip.tagName?.toLowerCase()
  return tag === 'video' || tag === 'audio' || tag === 'img' ? tag : (TAG_OF_KIND[clip.kind] ?? null)
}

function sameKey(clip: FrameClip, rel: string | null) {
  return `${tagNameOf(clip)}|${rel ?? ''}`
}

export function locateClips(
  clips: readonly FrameClip[],
  rels: readonly (string | null)[],
  tags: readonly MediaTag[],
): (MediaTag | null)[] {
  const unnamed = new Map<string, number>()
  const order = clips.map((clip, index) => {
    if (clip.id) return 0
    const key = sameKey(clip, rels[index] ?? null)
    const seen = unnamed.get(key) ?? 0
    unnamed.set(key, seen + 1)
    return seen
  })
  return clips.map((clip, index) => {
    const tag = tagNameOf(clip)
    const rel = rels[index] ?? null
    if (!tag) return null
    const kind = tags.filter((entry) => entry.tag === tag)
    if (clip.id) {
      const named = kind.filter((entry) => entry.id === clip.id)
      return named.find((entry) => entry.src === rel) ?? named[0] ?? null
    }
    if (rel === null) return null
    const same = kind.filter((entry) => entry.id === null && entry.src === rel)
    if (same.length === 1) return same[0] as MediaTag
    return same.length === unnamed.get(sameKey(clip, rel)) ? (same[order[index] as number] ?? null) : null
  })
}

function fileNameOfPath(path: string | null) {
  return path ? path.slice(path.lastIndexOf('/') + 1) || path : null
}

function mediaItem(
  clip: FrameClip,
  kind: RowKind,
  key: string,
  span: { from: number; to: number },
  rel: string | null,
  tag: MediaTag | null,
  sources: FrameSources,
  fps: number,
): TimelineItem {
  const label = clip.id ?? fileNameOfPath(rel) ?? clip.label
  const length = kind === 'image' ? null : sources.lengthOf(rel)
  return {
    key,
    elements: [key],
    kind: kind === 'video' ? 'video' : kind === 'audio' ? 'audio' : 'image',
    label,
    names: [label],
    from: span.from,
    to: span.to,
    src: rel,
    media: kind === 'image' ? null : { start: clip.playbackStart, rate: clip.playbackRate / fps },
    loops: null,
    at: tag ? { fileName: tag.file, lineNumber: tag.line, columnNumber: tag.column } : null,
    outerAt: null,
    muted: clip.muted ?? tag?.muted ?? false,
    sound: false,
    ...(length === null ? {} : { fileLength: length }),
  }
}

function plainItem({ key, label, detail, from, to }: RowItem): TimelineItem {
  return {
    key,
    elements: [key],
    kind: 'sequence',
    label,
    names: [label],
    from,
    to,
    src: null,
    media: null,
    loops: null,
    at: null,
    outerAt: null,
    muted: false,
    sound: false,
    note: detail,
  }
}

export function frameTracks(
  timeline: FrameTimeline,
  facts: ReadonlyMap<string, ClipFacts> = new Map(),
  markers: readonly FrameMarker[] = [],
  sources: FrameSources = NO_SOURCES,
): FrameTracks {
  const { fps, durationInFrames: total } = timeline
  const frameAt = (seconds: number) => Math.min(total, Math.max(0, Math.round(seconds * fps)))
  const captions = captionCompositions(timeline, facts)
  const shots = shotMarkers(markers)
  const listed = timeline.scenes
    .filter(({ id }) => shots.length === 0 && !captions.has(id))
    .sort((a, b) => a.start - b.start || b.duration - a.duration)
  const sceneIds = new Set(listed.map(({ id }) => id))
  const small = new Map<string, number>()
  const byKind = new Map<RowKind, RowItem[]>()
  const rels = timeline.clips.map((clip) => sources.relOf(clip.assetUrl))
  const tags = locateClips(timeline.clips, rels, sources.tags)
  const keys = new Set<string>()
  timeline.clips.forEach((clip, index) => {
    const { id, compositionId, parentCompositionId: parent } = clip
    if (compositionId && (sceneIds.has(compositionId) || captions.has(compositionId))) return
    const kind = kindOf(clip, captions)
    const media = MEDIA_ROWS.has(kind)
    if (!id && (kind === 'image' || !media)) {
      small.set(parent ?? '', (small.get(parent ?? '') ?? 0) + 1)
      return
    }
    const rel = rels[index] ?? null
    const from = frameAt(clip.start)
    const span = { from, to: Math.max(from + 1, frameAt(clip.start + clip.duration)) }
    const base = id ? `${parent ?? ''}/${id}` : `${parent ?? ''}/${tagNameOf(clip)}:${rel ?? ''}@${span.from}`
    let key = base
    for (let copy = 2; keys.has(key); copy++) key = `${base}#${copy}`
    keys.add(key)
    const known = facts.get(id ?? '')
    const file = rel ?? fileName(clip.assetUrl)
    const item = media ? mediaItem(clip, kind, key, span, rel, tags[index] ?? null, sources, fps) : null
    const entry: RowItem = {
      key,
      label: kind === 'captions' && known?.text ? shorten(known.text) : (item?.label ?? id ?? ''),
      parent,
      detail: [
        ...(file ? [copyOf(timelineMessageCopy).file(file)] : []),
        ...(id ? [copyOf(timelineMessageCopy).id(id)] : []),
      ],
      ...span,
      item,
    }
    byKind.set(kind, [...(byKind.get(kind) ?? []), entry])
  })
  const scenePanels = listed.map(({ id, label, start, duration }, index): CodeSpan => {
    const from = frameAt(start)
    const next = listed[index + 1]
    const end = frameAt(start + duration)
    const count = small.get(id) ?? 0
    const note = [
      label === id ? null : copyOf(timelineMessageCopy).label(label),
      count ? copyOf(timelineMessageCopy).more(count) : null,
    ]
      .filter(Boolean)
      .join(' · ')
    return {
      code: id,
      note: note || null,
      from,
      to: Math.max(from + 1, next ? Math.min(end, frameAt(next.start)) : end),
    }
  })
  const panels = shots.length ? markerSpans(shots, fps, total) : scenePanels
  const rows = ROW_ORDER.flatMap((kind) =>
    lanes(byKind.get(kind) ?? []).map((items, index) => ({
      key: `${kind}:${index}`,
      kind,
      label: localized(ROW_LABELS[kind]),
      items,
    })),
  )
  const all = rows.map((row): Track => {
    const media = MEDIA_ROWS.has(row.kind)
    return {
      id: row.key,
      kind: media ? (row.kind as 'video' | 'audio' | 'image') : 'sequence',
      label: row.label,
      items: row.items.map((entry) => entry.item ?? plainItem(entry)),
      ...(media ? {} : { jumps: true }),
    }
  })
  return { panels, tracks: all.filter((track) => track.kind !== 'sequence'), all }
}

export function clipIds(timeline: FrameTimeline) {
  return [...new Set(timeline.clips.flatMap(({ id }) => (id ? [id] : [])))]
}

export function parseMarkers(value: unknown): FrameMarker[] {
  return listOf(value, (entry) => {
    const name = text(entry.name)
    const time = number(entry.time)
    return name && time !== null ? { name, time } : null
  })
}

export function parseFacts(value: unknown): Map<string, ClipFacts> {
  const facts = new Map<string, ClipFacts>()
  for (const [id, entry] of Object.entries(isRecord(value) ? value : {})) {
    if (isRecord(entry)) facts.set(id, { text: text(entry.text) ?? '', track: text(entry.track) })
  }
  return facts
}
