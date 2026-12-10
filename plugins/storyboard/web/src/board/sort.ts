export function moved<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list]
  const [item] = next.splice(from, 1)
  if (item === undefined) return next
  next.splice(Math.max(0, Math.min(to, next.length)), 0, item)
  return next
}

export interface Span {
  top: number
  height: number
}

export function dropIndex(spans: readonly Span[], from: number, y: number) {
  const others = spans.filter((_, index) => index !== from)
  return others.filter((span) => y > span.top + span.height / 2).length
}
