export interface Segmentish {
  key: string
  from: number
  to: number
}

export interface Cluster<T extends Segmentish> {
  key: string
  from: number
  to: number
  items: readonly T[]
}

function cluster<T extends Segmentish>(items: readonly T[]): Cluster<T> {
  const first = items[0] as T
  return {
    key: items.length > 1 ? `${first.key}…${items.length}` : first.key,
    from: first.from,
    to: items.reduce((max, item) => Math.max(max, item.to), first.to),
    items,
  }
}

function joinNarrow<T extends Segmentish>(
  clusters: readonly Cluster<T>[],
  narrow: (entry: Cluster<T>) => boolean,
  joins: (left: T, right: T) => boolean,
): Cluster<T>[] {
  const joined: Cluster<T>[] = []
  for (const next of clusters) {
    const last = joined.at(-1)
    const left = last?.items.at(-1)
    const right = next.items[0]
    if (last && left && right && narrow(last) && narrow(next) && joins(left, right))
      joined[joined.length - 1] = cluster([...last.items, ...next.items])
    else joined.push(next)
  }
  return joined
}

export function condense<T extends Segmentish>(
  segments: readonly T[],
  pixelsPerFrame: number,
  minWidth: number,
  groupOf: (segment: T) => string | null,
): Cluster<T>[] {
  const narrow = (entry: Cluster<T>) => (entry.to - entry.from) * pixelsPerFrame < minWidth
  const single = segments.map((segment) => cluster([segment]))
  const grouped = new Map<string, boolean>()
  for (const entry of single) {
    const group = groupOf(entry.items[0] as T)
    if (group !== null) grouped.set(group, (grouped.get(group) ?? true) && narrow(entry))
  }
  const byGroup: Cluster<T>[] = []
  for (const next of single) {
    const last = byGroup.at(-1)
    const group = groupOf(next.items[0] as T)
    if (last && group !== null && grouped.get(group) && groupOf(last.items[0] as T) === group)
      byGroup[byGroup.length - 1] = cluster([...last.items, ...next.items])
    else byGroup.push(next)
  }
  return joinNarrow(
    joinNarrow(byGroup, narrow, (left, right) => groupOf(left) === groupOf(right)),
    narrow,
    () => true,
  )
}

export function clusterOverlaps<T extends Segmentish>(
  segments: readonly T[],
  pixelsPerFrame: number,
  minWidth: number,
): Cluster<T>[] {
  const clusters: Cluster<T>[] = []
  for (const segment of [...segments].sort((a, b) => a.from - b.from || a.to - b.to)) {
    const last = clusters.at(-1)
    if (last && (segment.from < last.to || (segment.from - last.from) * pixelsPerFrame < minWidth))
      clusters[clusters.length - 1] = cluster([...last.items, segment])
    else clusters.push(cluster([segment]))
  }
  return clusters
}
