import { mediaKey, NO_SOURCES, type RegistrationSources, sameSource } from '@/pick/registrations'
import type { JsxSource } from '@/pick/sources'

export type ItemKind = 'sequence' | 'video' | 'audio' | 'image'

export interface ObservedSequence {
  id: string
  parent: string | null
  type: string
  from: number
  duration: number
  sequencePlaybackRate: number
  trimBefore: number | null
  displayName: string
  showInTimeline: boolean
  loopDisplay?: { numberOfTimes: number } | undefined
  src?: string
  startMediaFrom?: number
  mediaFrameAtSequenceZero?: number | null
  playbackRate?: number
  muted?: boolean
}

export interface MediaSpan {
  start: number
  rate: number
}

export interface TimelineElement {
  key: string
  id: string
  parentId: string | null
  parentKey: string | null
  kind: ItemKind
  name: string
  from: number
  to: number
  src: string | null
  media: MediaSpan | null
  loops: number | null
  muted: boolean
  at: JsxSource | null
  outerAt: JsxSource | null
}

interface Timing {
  cascadedStart: number
  visibleStart: number
  visibleEnd: number
  ownRate: number
  visible: boolean
  path: string[]
  key: string | null
  ancestorKey: string | null
}

const WRAPPER_NAME = /^<[^>]+>$/

export function scanFrames(durationInFrames: number, step: number) {
  const last = Math.max(0, durationInFrames - 1)
  const frames: number[] = []
  const stride = Math.max(1, Math.round(step))
  for (let frame = 0; frame < last; frame += stride) frames.push(frame)
  frames.push(last)
  return frames
}

export function fileNameOf(src: string) {
  const clean = src.split(/[?#]/)[0] ?? src
  const last = clean.split('/').pop() || clean
  try {
    return decodeURIComponent(last)
  } catch {
    return last
  }
}

function kindOf(type: string): ItemKind {
  return type === 'video' || type === 'audio' || type === 'image' ? type : 'sequence'
}

function isVisible(sequence: ObservedSequence) {
  if (sequence.showInTimeline === false) return false
  return !(kindOf(sequence.type) === 'sequence' && WRAPPER_NAME.test(sequence.displayName ?? ''))
}

function nameOf(sequence: ObservedSequence) {
  const kind = kindOf(sequence.type)
  const displayName = sequence.displayName ?? ''
  if (kind === 'sequence') return displayName
  const fileName = sequence.src ? fileNameOf(sequence.src) : null
  if (!displayName || WRAPPER_NAME.test(displayName)) return fileName ?? displayName
  return fileName && fileNameOf(displayName) === fileName ? fileName : displayName
}

export function elementKey(kind: ItemKind, parentPath: string[], name: string, from: number, to: number) {
  return `${kind}|${parentPath.join('/')}|${name}|${Math.round(from)}|${Math.round(to)}`
}

function mediaSpan(sequence: ObservedSequence, timing: Timing, fps: number): MediaSpan | null {
  const kind = kindOf(sequence.type)
  if (kind !== 'audio' && kind !== 'video') return null
  const rate = sequence.playbackRate ?? 1
  const trim = sequence.startMediaFrom ?? 0
  const atZero = sequence.mediaFrameAtSequenceZero ?? trim * (1 - rate)
  const localAtStart = (timing.visibleStart - timing.cascadedStart) * timing.ownRate
  return { start: (atZero + localAtStart * rate) / fps, rate: (timing.ownRate * rate) / fps }
}

function sourceOf(sequence: ObservedSequence, sources: RegistrationSources) {
  if (kindOf(sequence.type) === 'sequence') return sources.sequences.get(sequence.id) ?? null
  return sequence.src ? (sources.media.get(mediaKey(sequence.parent, sequence.src)) ?? null) : null
}

function outerSourceOf(
  sequence: ObservedSequence,
  byId: ReadonlyMap<string, ObservedSequence>,
  sources: RegistrationSources,
  own: JsxSource | null,
) {
  let parentId = sequence.parent
  for (let depth = 0; parentId !== null && depth < byId.size; depth++) {
    const parent = byId.get(parentId)
    const found = parent && isVisible(parent) ? (sources.sequences.get(parentId) ?? null) : null
    if (found && !sameSource(found, own)) return found
    parentId = parent?.parent ?? null
  }
  return null
}

export function flatten(
  sequences: readonly ObservedSequence[],
  total: number,
  fps: number,
  sources: RegistrationSources = NO_SOURCES,
): TimelineElement[] {
  const byId = new Map(sequences.map((sequence) => [sequence.id, sequence]))
  const timings = new Map<string, Timing | null>()
  const visiting = new Set<string>()

  const timingOf = (sequence: ObservedSequence): Timing | null => {
    if (timings.has(sequence.id)) return timings.get(sequence.id) ?? null
    if (visiting.has(sequence.id)) return null
    visiting.add(sequence.id)
    const parent = sequence.parent === null ? null : byId.get(sequence.parent)
    const parentTiming = parent ? timingOf(parent) : null
    visiting.delete(sequence.id)
    if (sequence.parent !== null && !parentTiming) {
      timings.set(sequence.id, null)
      return null
    }
    const parentRate = parentTiming ? parentTiming.ownRate : 1
    const parentTrim = parent?.trimBefore ?? 0
    const cascadedStart = parentTiming
      ? parentTiming.cascadedStart + (sequence.from - parentTrim) / parentRate
      : sequence.from
    const duration = Number.isFinite(sequence.duration) ? sequence.duration / parentRate : Number.POSITIVE_INFINITY
    const visibleStart = Math.max(parentTiming?.visibleStart ?? 0, cascadedStart, 0)
    const visibleEnd = Math.min(parentTiming?.visibleEnd ?? total, cascadedStart + duration, total)
    const visible = isVisible(sequence)
    const name = nameOf(sequence)
    const parentPath = parentTiming?.path ?? []
    const key = visible ? elementKey(kindOf(sequence.type), parentPath, name, visibleStart, visibleEnd) : null
    const timing: Timing = {
      cascadedStart,
      visibleStart,
      visibleEnd,
      ownRate: parentRate * (sequence.sequencePlaybackRate || 1),
      visible,
      path: visible ? [...parentPath, name] : parentPath,
      key,
      ancestorKey: parentTiming ? (parentTiming.key ?? parentTiming.ancestorKey) : null,
    }
    timings.set(sequence.id, timing)
    return timing
  }

  const elements: TimelineElement[] = []
  for (const sequence of sequences) {
    const timing = timingOf(sequence)
    if (!timing?.visible || !timing.key || timing.visibleEnd <= timing.visibleStart) continue
    const loops = sequence.loopDisplay?.numberOfTimes
    const at = sourceOf(sequence, sources)
    elements.push({
      key: timing.key,
      id: sequence.id,
      parentId: sequence.parent,
      parentKey: timing.ancestorKey,
      kind: kindOf(sequence.type),
      name: nameOf(sequence),
      from: timing.visibleStart,
      to: timing.visibleEnd,
      src: sequence.src ?? null,
      media: mediaSpan(sequence, timing, fps),
      loops: loops !== undefined && Number.isFinite(loops) ? loops : null,
      muted: sequence.muted === true,
      at,
      outerAt: outerSourceOf(sequence, byId, sources, at),
    })
  }
  return elements
}
