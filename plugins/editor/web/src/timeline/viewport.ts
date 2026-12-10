export const WINDOW_STEP_SHARE = 0.25
export const MIN_WINDOW_STEP = 32

export function scrollWindow(scrollLeft: number, viewWidth: number) {
  const step = Math.max(MIN_WINDOW_STEP, Math.round(viewWidth * WINDOW_STEP_SHARE))
  const start = Math.floor(Math.max(0, scrollLeft) / step) * step
  return { left: start - step, right: start + viewWidth + 2 * step }
}

export function rowOffsets(heights: readonly number[]) {
  const offsets = [0]
  for (const height of heights) offsets.push((offsets[offsets.length - 1] as number) + height)
  return offsets
}

export function rowWindow(offsets: readonly number[], top: number, bottom: number) {
  const count = offsets.length - 1
  let first = 0
  while (first < count && (offsets[first + 1] as number) <= top) first += 1
  let end = first
  while (end < count && (offsets[end] as number) < bottom) end += 1
  return { first, end }
}
