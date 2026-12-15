import { bothOf, copyOf, type LocalizedText, localized, motionOfMarker, shotOfMarker } from '@dfs/contracts'
import type { JsxSource } from '@/pick/sources'
import { tracksCopy } from '../copy/timeline/tracks'
import type { ObservedElement, Span } from './observed'
import type { ItemKind, MediaSpan, TimelineElement } from './sequences'

export interface TimelineItem {
  key: string
  elements: string[]
  kind: ItemKind
  label: string
  names: string[]
  from: number
  to: number
  src: string | null
  media: MediaSpan | null
  loops: number | null
  at: JsxSource | null
  outerAt: JsxSource | null
  muted: boolean
  sound: boolean
  fileLength?: number
  line?: LineMark
  note?: string[]
}

export interface LineMark {
  id: string
  text: string
  panel: string
  number: number
}

export type MediaLength = (src: string | null) => number | null

export type TrackKind = ItemKind | 'narration'

export interface Track {
  id: string
  kind: TrackKind
  label: string
  items: TimelineItem[]
  jumps?: boolean
}

export interface Spanned {
  key: string
  from: number
  to: number
}

export const DEFAULT_KINDS: readonly ItemKind[] = ['video', 'audio']
export const ALL_KINDS: readonly ItemKind[] = ['video', 'audio', 'image', 'sequence']

export const KIND_NAME: Record<TrackKind, LocalizedText> = {
  narration: bothOf(tracksCopy, 'narration'),
  sequence: bothOf(tracksCopy, 'text'),
  image: bothOf(tracksCopy, 'image'),
  video: bothOf(tracksCopy, 'video'),
  audio: bothOf(tracksCopy, 'audio'),
}

export const UNNAMED_SEQUENCE = 'Sequence'
export const SOUND_SUFFIX = '#sound'
export const SPOKEN_MARK = '#line:'
export const REST_MARK = '#rest:'
const PIECE = /#(?:line|rest):[^#]*$/
const PANEL_EDGE_FRAMES = 1
const OVERLAP_EPSILON = 1e-6

function compareText(a: string, b: string) {
  return a < b ? -1 : a > b ? 1 : 0
}

export function isReference(item: TimelineItem) {
  return item.kind === 'video' || item.kind === 'audio'
}

export function matchesPanel(range: Span, panels: readonly Span[]) {
  return panels.some(
    (panel) =>
      Math.abs(panel.from - range.from) <= PANEL_EDGE_FRAMES && Math.abs(panel.to - range.to) <= PANEL_EDGE_FRAMES,
  )
}

export function isOnTrack(element: TimelineElement, children: readonly TimelineElement[], panels: readonly Span[]) {
  if (element.kind !== 'sequence') return true
  if (shotOfMarker(element.name) || motionOfMarker(element.name)) return false
  if (children.some((child) => child.kind === 'sequence')) return false
  if (element.name === '' && children.length > 0) return false
  return !matchesPanel(element, panels)
}

function pieceOf(element: TimelineElement, span: Span): TimelineItem {
  const label = element.kind === 'sequence' && element.name === '' ? UNNAMED_SEQUENCE : element.name
  const media = element.media
    ? { start: element.media.start + (span.from - element.from) * element.media.rate, rate: element.media.rate }
    : null
  return {
    key: `${element.key}@${span.from}`,
    elements: [element.key],
    kind: element.kind,
    label,
    names: [label],
    from: span.from,
    to: span.to,
    src: element.src,
    media,
    loops: element.loops,
    at: element.at,
    outerAt: element.outerAt,
    muted: element.muted,
    sound: false,
  }
}

export function clipToMedia(item: TimelineItem, length: number | null): TimelineItem {
  if (item.kind !== 'audio' || item.sound || item.loops !== null || !item.media || length === null) return item
  if (!(item.media.rate > 0)) return item
  const end = item.from + Math.ceil((length - Math.max(0, item.media.start)) / item.media.rate - 1e-6)
  const to = Math.max(item.from + 1, Math.min(item.to, end))
  return to === item.to ? item : { ...item, to }
}

function soundOf(video: TimelineItem): TimelineItem {
  return { ...video, key: `${video.key}${SOUND_SUFFIX}`, kind: 'audio', sound: true }
}

export function referenceKey(item: Pick<Spanned, 'key'>) {
  const key = item.key.replace(PIECE, '')
  return key.endsWith(SOUND_SUFFIX) ? key.slice(0, -SOUND_SUFFIX.length) : key
}

function mergeImages(images: readonly { parentKey: string | null; item: TimelineItem }[]): TimelineItem[] {
  const groups = new Map<string, { parentKey: string | null; items: TimelineItem[] }>()
  for (const { parentKey, item } of images) {
    const id = `${parentKey ?? ''}|${item.from}|${item.to}`
    const group = groups.get(id)
    if (group) group.items.push(item)
    else groups.set(id, { parentKey, items: [item] })
  }
  return [...groups.values()].map(({ parentKey, items }) => {
    const first = items[0] as TimelineItem
    if (items.length === 1) return first
    const names = items.map((item) => item.label).sort(compareText)
    return {
      ...first,
      key: `image-group|${parentKey ?? ''}|${first.from}|${first.to}`,
      elements: items.flatMap((item) => item.elements),
      label: copyOf(tracksCopy).andMore(names[0], names.length),
      names,
      src: null,
      at: null,
      outerAt: null,
    }
  })
}

export function itemsOf(
  observed: readonly ObservedElement[],
  panels: readonly Span[],
  mediaLength: MediaLength = () => null,
): TimelineItem[] {
  const children = new Map<string, TimelineElement[]>()
  const keys = new Set(observed.map((entry) => entry.element.key))
  for (const { element } of observed) {
    if (element.parentKey === null || !keys.has(element.parentKey)) continue
    const list = children.get(element.parentKey) ?? []
    list.push(element)
    children.set(element.parentKey, list)
  }
  const items: TimelineItem[] = []
  const images: { parentKey: string | null; item: TimelineItem }[] = []
  for (const { element, spans, settled } of observed) {
    if (element.kind === 'sequence' && !settled) continue
    if (!isOnTrack(element, children.get(element.key) ?? [], panels)) continue
    const length = element.kind === 'audio' || element.kind === 'video' ? mediaLength(element.src) : null
    for (const span of spans) {
      const piece = clipToMedia(pieceOf(element, span), element.kind === 'audio' ? length : null)
      const item = length === null ? piece : { ...piece, fileLength: length }
      if (element.kind === 'image') images.push({ parentKey: element.parentKey, item })
      else items.push(item)
      if (element.kind === 'video' && !element.muted) items.push(soundOf(item))
    }
  }
  return [...items, ...mergeImages(images)]
}

export function compareItems(a: Spanned, b: Spanned) {
  return a.from - b.from || a.to - b.to || compareText(a.key, b.key)
}

export function packLanes<T extends Spanned>(items: readonly T[]): T[][] {
  const lanes: T[][] = []
  for (const item of [...items].sort(compareItems)) {
    const lane = lanes.find((list) => (list[list.length - 1] as T).to <= item.from + OVERLAP_EPSILON)
    if (lane) lane.push(item)
    else lanes.push([item])
  }
  return lanes
}

export function packTracks(items: readonly TimelineItem[], kinds: readonly ItemKind[] = ALL_KINDS): Track[] {
  const tracks: Track[] = []
  for (const kind of kinds) {
    packLanes(items.filter((entry) => entry.kind === kind)).forEach((lane, index) => {
      tracks.push({
        id: `${kind}-${index + 1}`,
        kind,
        label: localized(KIND_NAME[kind]),
        items: lane,
      })
    })
  }
  return tracks
}

export function isDefaultKind(kind: ItemKind) {
  return DEFAULT_KINDS.includes(kind)
}

export function buildTracks(
  observed: readonly ObservedElement[],
  panels: readonly Span[],
  showAll = true,
  mediaLength: MediaLength = () => null,
): Track[] {
  const shown = showAll ? observed : observed.filter((entry) => isDefaultKind(entry.element.kind))
  return packTracks(itemsOf(shown, panels, mediaLength), showAll ? ALL_KINDS : DEFAULT_KINDS)
}

function firstEndingAfter(items: readonly Spanned[], frame: number) {
  let low = 0
  let high = items.length
  while (low < high) {
    const middle = (low + high) >> 1
    if ((items[middle] as Spanned).to <= frame) low = middle + 1
    else high = middle
  }
  return low
}

export function activeItemAt<T extends Spanned>(items: readonly T[], frame: number): T | null {
  const item = items[firstEndingAfter(items, frame)]
  return item && item.from <= frame ? item : null
}

export function itemsInRange<T extends Spanned>(items: readonly T[], from: number, to: number): T[] {
  const shown: T[] = []
  for (let index = firstEndingAfter(items, from); index < items.length; index++) {
    const item = items[index] as T
    if (item.from >= to) break
    shown.push(item)
  }
  return shown
}
