export const FRAME_SECONDS = 1 / 30
export const SEEK_STEP = 1
export const SEEK_STEP_LONG = 10

function finite(duration: number | null) {
  return duration !== null && Number.isFinite(duration) && duration > 0 ? duration : null
}

export function clampTime(time: number, duration: number | null) {
  const upper = finite(duration) ?? Number.POSITIVE_INFINITY
  return Math.min(Math.max(0, time), upper)
}

export interface ScrubRange {
  from: number
  to: number | null
}

export function timeAt(fraction: number, range: ScrubRange) {
  if (range.to === null) return range.from
  return Math.min(Math.max(range.from, range.from + fraction * (range.to - range.from)), range.to)
}

export function fractionOf(time: number, range: ScrubRange) {
  if (range.to === null || range.to <= range.from) return 0
  return Math.min(1, Math.max(0, (time - range.from) / (range.to - range.from)))
}

export function seekKeyTarget(key: string, shift: boolean, time: number, range: ScrubRange) {
  const step = shift ? SEEK_STEP_LONG : SEEK_STEP
  const moves: Record<string, number> = {
    ArrowLeft: time - step,
    ArrowRight: time + step,
    ',': time - FRAME_SECONDS,
    '.': time + FRAME_SECONDS,
    Home: range.from,
    End: range.to ?? time,
  }
  const next = moves[key]
  if (next === undefined) return null
  return Math.min(Math.max(range.from, next), range.to ?? Number.POSITIVE_INFINITY)
}

export interface FittedSegment {
  start: number
  end: number
  outside: boolean
}

export function fitSegment(segment: { start: number; end: number }, duration: number | null): FittedSegment {
  const total = finite(duration)
  if (total === null) return { ...segment, outside: false }
  if (segment.start >= total) return { ...segment, outside: true }
  return { start: segment.start, end: Math.min(segment.end, total), outside: false }
}

export function loopTarget(previous: number, now: number, segment: { start: number; end: number } | null) {
  return segment && previous < segment.end && now >= segment.end ? segment.start : null
}

export function stepThrough<T>(items: readonly T[], at: number, step: 1 | -1) {
  if (items.length === 0) return at
  return (at + step + items.length) % items.length
}

export const SEGMENT_MARGIN = 2

export function scrubRange(span: FittedSegment | null, duration: number | null, whole: boolean): ScrubRange {
  const total = finite(duration)
  if (!span || span.outside || whole) return { from: 0, to: total }
  return {
    from: Math.max(0, span.start - SEGMENT_MARGIN),
    to: Math.min(span.end + SEGMENT_MARGIN, total ?? Number.POSITIVE_INFINITY),
  }
}

export function pastRange(previous: number, now: number, range: ScrubRange) {
  return range.to !== null && previous < range.to && now >= range.to
}
