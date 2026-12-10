import type { TimelineElement } from './sequences'

export interface Span {
  from: number
  to: number
}

export interface ObservedElement {
  element: TimelineElement
  spans: Span[]
  settled: boolean
}

function lowerBound(sorted: readonly number[], value: number) {
  let low = 0
  let high = sorted.length
  while (low < high) {
    const middle = (low + high) >> 1
    if ((sorted[middle] as number) < value) low = middle + 1
    else high = middle
  }
  return low
}

function insertSorted(sorted: number[], value: number) {
  const last = sorted[sorted.length - 1]
  if (last === undefined || value > last) {
    sorted.push(value)
    return true
  }
  const index = lowerBound(sorted, value)
  if (sorted[index] === value) return false
  sorted.splice(index, 0, value)
  return true
}

export function observedSpans(range: Span, seen: readonly number[], samples: readonly number[]): Span[] {
  const spans: Span[] = []
  let index = 0
  while (index < seen.length) {
    const first = seen[index] as number
    const start = lowerBound(samples, first)
    let end = start
    index += 1
    while (index < seen.length && samples[end + 1] === seen[index]) {
      end += 1
      index += 1
    }
    const before = samples[start - 1]
    const after = samples[end + 1]
    const last = samples[samples.length - 1] as number
    const from = before === undefined || before < range.from ? range.from : Math.max(range.from, first)
    const to = Math.min(range.to, after ?? (last >= range.to - 1 ? range.to : last + 1))
    if (to > from) spans.push({ from, to })
  }
  return spans
}

export class ScanObservations {
  private samples: number[] = []
  private seen = new Map<string, { element: TimelineElement; frames: number[] }>()
  private cache: ObservedElement[] | null = null

  add(frame: number, elements: readonly TimelineElement[]) {
    let changed = insertSorted(this.samples, frame)
    for (const element of elements) {
      const entry = this.seen.get(element.key)
      if (!entry) {
        this.seen.set(element.key, { element, frames: [frame] })
        changed = true
      } else if (insertSorted(entry.frames, frame)) {
        changed = true
      }
    }
    if (changed) this.cache = null
    return changed
  }

  has(key: string) {
    return this.seen.has(key)
  }

  get size() {
    return this.seen.size
  }

  observed(): ObservedElement[] {
    const frontier = this.samples[this.samples.length - 1] ?? Number.NEGATIVE_INFINITY
    this.cache ??= [...this.seen.values()].map(({ element, frames }) => ({
      element,
      spans: observedSpans(element, frames, this.samples),
      settled: frontier >= element.to - 1,
    }))
    return this.cache
  }
}

export class LiveObservations {
  private seen = new Map<string, { element: TimelineElement; from: number; to: number }>()
  private cache: ObservedElement[] | null = null

  private readonly shortFrames: number

  constructor(shortFrames: number) {
    this.shortFrames = shortFrames
  }

  add(frame: number, elements: readonly TimelineElement[], known: (key: string) => boolean) {
    let changed = false
    for (const element of elements) {
      if (known(element.key)) continue
      const at = Math.min(Math.max(frame, element.from), element.to - 1)
      const entry = this.seen.get(element.key)
      if (!entry) {
        this.seen.set(element.key, { element, from: at, to: at + 1 })
        changed = true
        continue
      }
      if (at < entry.from) {
        entry.from = at
        changed = true
      }
      if (at + 1 > entry.to) {
        entry.to = at + 1
        changed = true
      }
    }
    if (changed) this.cache = null
    return changed
  }

  observed(known: (key: string) => boolean): ObservedElement[] {
    this.cache ??= [...this.seen.values()].map(({ element, from, to }) => ({
      element,
      spans: element.to - element.from <= this.shortFrames ? [{ from: element.from, to: element.to }] : [{ from, to }],
      settled: true,
    }))
    return this.cache.filter((entry) => !known(entry.element.key))
  }
}
