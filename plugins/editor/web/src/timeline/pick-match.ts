import { sameSource } from '@/pick/registrations'
import type { PickTarget } from '@/pick/selection'
import type { JsxSource } from '@/pick/sources'
import { occurrenceAmong } from './references'
import { referenceKey, type TimelineItem, type Track } from './tracks'

export interface PickMatch {
  keys: ReadonlySet<string>
  item: TimelineItem
  track: string
  occurrence: { index: number; total: number } | null
}

interface Entry {
  track: string
  item: TimelineItem
}

function entriesOf(tracks: readonly Track[]): Entry[] {
  return tracks.flatMap((track) => track.items.map((item) => ({ track: track.label, item })))
}

function distance(item: TimelineItem, frame: number) {
  if (frame < item.from) return item.from - frame
  if (frame >= item.to) return frame - item.to + 1
  return 0
}

function closest(pool: readonly Entry[], frame: number, tolerance: number) {
  let best: Entry | null = null
  let bestDistance = Number.POSITIVE_INFINITY
  for (const entry of pool) {
    const gap = distance(entry.item, frame)
    if (gap < bestDistance || (gap === bestDistance && best && entry.item.from < best.item.from)) {
      best = entry
      bestDistance = gap
    }
  }
  return best && bestDistance <= tolerance ? best : null
}

function preferSrc(pool: readonly Entry[], src: string | null) {
  if (!src || pool.length < 2) return pool
  const same = pool.filter((entry) => entry.item.src === src)
  return same.length ? same : pool
}

function nearestOf(same: readonly Entry[], target: PickTarget, tolerance: number) {
  const main = same.filter((entry) => !entry.item.sound)
  const pool = preferSrc(main.length ? main : same, target.src)
  return closest(pool, target.frame, tolerance)
}

function bySource(entries: readonly Entry[], source: JsxSource, target: PickTarget, tolerance: number) {
  const own = entries.filter((entry) => sameSource(entry.item.at, source))
  const found = own.length ? nearestOf(own, target, tolerance) : null
  if (found) return found
  const wrapped = entries.filter((entry) => sameSource(entry.item.outerAt, source))
  return wrapped.length ? nearestOf(wrapped, target, tolerance) : null
}

function byKeys(entries: readonly Entry[], keys: readonly string[], frame: number) {
  for (const key of keys) {
    const matched = entries.filter((entry) => entry.item.elements.includes(key))
    if (!matched.length) continue
    const main = matched.filter((entry) => !entry.item.sound)
    const pool = main.length ? main : matched
    return closest(pool, frame, Number.POSITIVE_INFINITY)
  }
  return null
}

function matchOf(entries: readonly Entry[], found: Entry): PickMatch {
  const reference = referenceKey(found.item)
  const keys = new Set(entries.filter((entry) => referenceKey(entry.item) === reference).map((entry) => entry.item.key))
  return {
    keys,
    item: found.item,
    track: found.track,
    occurrence: occurrenceAmong(
      entries.map((entry) => entry.item),
      found.item,
    ),
  }
}

export function matchPick(tracks: readonly Track[], target: PickTarget, tolerance: number): PickMatch | null {
  const entries = entriesOf(tracks)
  if (!entries.length) return null
  const [own, ...outer] = target.sources
  const found =
    (own ? bySource(entries, own, target, tolerance) : null) ??
    byKeys(entries, target.keys.inner, target.frame) ??
    outer.reduce<Entry | null>((hit, source) => hit ?? bySource(entries, source, target, tolerance), null) ??
    byKeys(entries, target.keys.outer, target.frame)
  return found ? matchOf(entries, found) : null
}
