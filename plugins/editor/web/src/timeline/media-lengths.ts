import type { ObservedElement } from './observed'
import type { PathOf } from './references'

export const LENGTH_BATCH_MS = 120

export function mergeLengths(
  current: ReadonlyMap<string, number | null>,
  batch: ReadonlyMap<string, number | null>,
): ReadonlyMap<string, number | null> {
  let next: Map<string, number | null> | null = null
  for (const [path, seconds] of batch) {
    if (current.get(path) === seconds && current.has(path)) continue
    next ??= new Map(current)
    next.set(path, seconds)
  }
  return next ?? current
}

export function mediaPaths(elements: readonly ObservedElement[], pathOf: PathOf) {
  const paths = new Set<string>()
  for (const { element } of elements) {
    if (element.kind !== 'audio' && element.kind !== 'video') continue
    const path = pathOf(element.src)
    if (path) paths.add(path)
  }
  return [...paths].sort()
}
