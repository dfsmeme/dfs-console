import type { ShotTime } from '@dfs/contracts'

export interface Overlap {
  start: number
  end: number
  seconds: number
}

export function overlapOf(spans: ShotTime['spans'], panels: ReadonlySet<string>): Overlap | null {
  const mine = spans.filter((span) => panels.has(span.panel))
  const first = mine[0]
  const last = mine.at(-1)
  if (!first || !last) return null
  const seconds = mine.reduce((sum, span) => sum + span.end - span.start, 0)
  return { start: first.start, end: last.end, seconds: Math.round(seconds * 10) / 10 }
}

export function itemTitle(voice: string, fallback: string) {
  return voice.replace(/\s+/g, ' ').trim() || fallback
}
