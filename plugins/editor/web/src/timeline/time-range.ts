export interface FrameRange {
  from: number
  to: number
}

export type RangeEdge = 'from' | 'to'

export const SNAP_PIXELS = 6

export function snapFrame(frame: number, edges: readonly number[], pixelsPerFrame: number, reach = SNAP_PIXELS) {
  let best = frame
  let distance = reach
  for (const edge of edges) {
    const away = Math.abs(edge - frame) * pixelsPerFrame
    if (away < distance || (away === distance && best === frame)) {
      best = edge
      distance = away
    }
  }
  return best
}

export function rangeBetween(a: number, b: number, total: number): FrameRange {
  const from = Math.max(0, Math.min(a, b, total - 1))
  return { from, to: Math.min(total, Math.max(from + 1, a, b)) }
}

export function moveEdge(range: FrameRange, edge: RangeEdge, frame: number, total: number): FrameRange {
  return edge === 'from'
    ? { from: Math.max(0, Math.min(frame, range.to - 1)), to: range.to }
    : { from: range.from, to: Math.min(total, Math.max(frame, range.from + 1)) }
}
