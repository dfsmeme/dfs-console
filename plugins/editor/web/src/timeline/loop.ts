export interface LoopRange {
  key: string
  from: number
  to: number
  label: string
}

export const MIN_LOOP_FRAMES = 2

export function canLoop(range: { from: number; to: number }) {
  return range.to - range.from >= MIN_LOOP_FRAMES
}

export function rangeLoopAfterSeek(range: LoopRange | null, frame: number) {
  return range && frame >= range.from && frame < range.to ? range : null
}
