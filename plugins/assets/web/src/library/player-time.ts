export const SEEK_STEP = 1
export const SEEK_STEP_LONG = 10

function finite(duration: number | null) {
  return duration !== null && Number.isFinite(duration) && duration > 0 ? duration : null
}

export function clampTime(time: number, duration: number | null) {
  const upper = finite(duration) ?? Number.POSITIVE_INFINITY
  return Math.min(Math.max(0, time), upper)
}

export function timeAt(fraction: number, duration: number | null) {
  const total = finite(duration)
  return total === null ? 0 : clampTime(fraction * total, total)
}

export function fractionOf(time: number, duration: number | null) {
  const total = finite(duration)
  return total === null ? 0 : Math.min(1, Math.max(0, time / total))
}

export function clock(seconds: number) {
  const tenths = Math.max(0, Math.round(seconds * 10 + 1e-6))
  const hours = Math.floor(tenths / 36000)
  const minutes = Math.floor((tenths % 36000) / 600)
  const rest = ((tenths % 600) / 10).toFixed(1).padStart(4, '0')
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`
}

export function seekKeyTarget(key: string, shift: boolean, time: number, duration: number | null) {
  const step = shift ? SEEK_STEP_LONG : SEEK_STEP
  const next =
    key === 'ArrowLeft'
      ? time - step
      : key === 'ArrowRight'
        ? time + step
        : key === 'Home'
          ? 0
          : key === 'End'
            ? (finite(duration) ?? time)
            : null
  return next === null ? null : clampTime(next, duration)
}

export interface FittedSegment {
  start: number
  end: number
  cut: boolean
  outside: boolean
}

export function fitSegment(segment: { start: number; end: number }, duration: number | null): FittedSegment {
  const total = finite(duration)
  if (total === null) return { ...segment, cut: false, outside: false }
  if (segment.start >= total) return { ...segment, cut: false, outside: true }
  return { start: segment.start, end: Math.min(segment.end, total), cut: segment.end > total + 0.05, outside: false }
}

export function loopTarget(previous: number, now: number, segment: { start: number; end: number } | null) {
  return segment && previous < segment.end && now >= segment.end ? segment.start : null
}
