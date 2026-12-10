import { copyOf, listSeparator } from '@dfs/contracts'
import { clockSeconds, durationText, tenthsText } from '@/editor/timecode'
import { soloCopy } from '../copy/solo/solo'

export const DEFAULT_FILE_FPS = 30
export const MIN_MARK_PERCENT = 0.6
const POINT_SECONDS = 0.05

export interface SourceRange {
  from: number
  to: number
}

export interface UsedRange extends SourceRange {
  holdFrames?: number
}

export function hullOf(ranges: readonly SourceRange[]): SourceRange | null {
  if (!ranges.length) return null
  return {
    from: Math.min(...ranges.map((range) => range.from)),
    to: Math.max(...ranges.map((range) => range.to)),
  }
}

export function startOf(ranges: readonly SourceRange[]) {
  return ranges[0]?.from ?? 0
}

export function clampTime(time: number, duration: number | null) {
  const upper = duration !== null && Number.isFinite(duration) ? duration : Number.POSITIVE_INFINITY
  return Math.min(Math.max(0, time), upper)
}

export function stepTime(time: number, fps: number, direction: 1 | -1, duration: number | null) {
  const rate = fps > 0 ? fps : DEFAULT_FILE_FPS
  const frame = Math.round(time * rate) + direction
  return clampTime(frame / rate, duration)
}

export function loopTarget(time: number, loop: SourceRange | null) {
  if (!loop || loop.to - loop.from <= 0) return null
  return time >= loop.to || time < loop.from - 0.05 ? loop.from : null
}

export function timeAt(fraction: number, duration: number | null) {
  if (duration === null || !Number.isFinite(duration) || duration <= 0) return 0
  return clampTime(fraction * duration, duration)
}

export function percentOf(time: number, duration: number | null) {
  if (duration === null || !Number.isFinite(duration) || duration <= 0) return 0
  return Math.min(100, Math.max(0, (time / duration) * 100))
}

export interface RangeMark {
  left: number
  width: number
  point: boolean
}

export function rangeMarks(ranges: readonly SourceRange[], duration: number | null): RangeMark[] {
  if (duration === null || !Number.isFinite(duration) || duration <= 0) return []
  return ranges.map((range) => {
    const left = percentOf(range.from, duration)
    const right = percentOf(range.to, duration)
    const point = right - left < MIN_MARK_PERCENT
    return {
      left: point ? Math.max(0, left - MIN_MARK_PERCENT / 2) : left,
      width: point ? MIN_MARK_PERCENT : right - left,
      point,
    }
  })
}

function heldFrames(range: UsedRange) {
  return range.holdFrames && range.holdFrames > 0 ? range.holdFrames : 0
}

export function holdSeconds(range: UsedRange, fps: number) {
  return heldFrames(range) / (fps > 0 ? fps : DEFAULT_FILE_FPS)
}

function withHold(span: string, range: UsedRange, fps: number) {
  if (!heldFrames(range)) return span
  const hold = durationText(holdSeconds(range, fps))
  return range.to - range.from < POINT_SECONDS
    ? copyOf(soloCopy).holdAt(span, hold)
    : copyOf(soloCopy).holdAfter(span, hold)
}

export function rangesText(ranges: readonly UsedRange[], fps = DEFAULT_FILE_FPS) {
  return ranges
    .map((range) => {
      if (range.to - range.from >= POINT_SECONDS)
        return withHold(copyOf(soloCopy).range(tenthsText(range.from), tenthsText(range.to)), range, fps)
      return heldFrames(range)
        ? withHold(copyOf(soloCopy).lastFrame(tenthsText(range.from)), range, fps)
        : copyOf(soloCopy).holdSecond(tenthsText(range.from))
    })
    .join(listSeparator())
}

export function usedMarkLabel(range: UsedRange, fps: number) {
  return copyOf(soloCopy).usedIn(usedSpanText(range, fps))
}

export function usedSpanText(range: UsedRange, fps: number) {
  if (range.to - range.from < POINT_SECONDS && heldFrames(range))
    return withHold(copyOf(soloCopy).lastFrameAt(clockSeconds(range.from)), range, fps)
  return withHold(`${clockSeconds(range.from)} – ${clockSeconds(range.to)}`, range, fps)
}
