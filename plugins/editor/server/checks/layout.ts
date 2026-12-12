import { agentCopy } from '@dfs/plugin-server/agent-language'
import { checksText } from '../agent-text/checks.ts'
import type { LayoutSample, MediaSample, Rect, TextSample } from './types.ts'

const say = () => agentCopy(checksText)

export const READABLE_OPACITY = 0.5
export const MIN_RUN_SAMPLES = 2
const ZONE_BASE_WIDTH = 1080
const READABLE_ZONE = { left: 60, top: 200, right: 930, bottom: 1500 }
const SUBJECT_MIN_SHARE = 0.02
const SUBJECT_MAX_SHARE = 0.6
const SUBJECT_COVERED_SHARE = 0.5
const OVERLAP_LINE_SHARE = 0.2

export type LayoutIssueKind = 'overflow' | 'outside' | 'overlap' | 'zone' | 'subject'

export interface LayoutIssue {
  kind: LayoutIssueKind
  key: string
  what: string
  where: string
  amount: number
  from: number
  to: number
  at: number
  samples: number
}

interface Hit {
  kind: LayoutIssueKind
  key: string
  what: string
  where: string
  amount: number
}

export interface PlatformZone {
  left: number
  top: number
  right: number
  bottom: number
  scale: number
}

export function isVertical(width: number, height: number) {
  return height > width
}

export function platformZone(width: number): PlatformZone {
  const scale = width / ZONE_BASE_WIDTH
  return {
    left: READABLE_ZONE.left * scale,
    top: READABLE_ZONE.top * scale,
    right: READABLE_ZONE.right * scale,
    bottom: READABLE_ZONE.bottom * scale,
    scale,
  }
}

export function zoneText(width: number) {
  const zone = platformZone(width)
  const n = (value: number) => Math.round(value)
  return say().k116(n(zone.left), n(zone.right), n(zone.top), n(zone.bottom))
}

function textName(text: TextSample) {
  return say().k115(text.x, text.s)
}

function px(value: number) {
  return `${Math.round(value)}px`
}

function area(rect: Rect) {
  return Math.max(0, rect[2] - rect[0]) * Math.max(0, rect[3] - rect[1])
}

function intersect(a: Rect, b: Rect): Rect {
  return [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])]
}

function sides(inner: Rect, outer: Rect) {
  return {
    left: outer[0] - inner[0],
    top: outer[1] - inner[1],
    right: inner[2] - outer[2],
    bottom: inner[3] - outer[3],
  }
}

const sideNames = () => ({ left: say().k114, top: say().k113, right: say().k112, bottom: say().k111 }) as const

function beyond(inner: Rect, outer: Rect, tolerance: number) {
  const amounts = sides(inner, outer)
  const over = (Object.keys(amounts) as (keyof typeof amounts)[]).filter((side) => amounts[side] > tolerance)
  if (!over.length) return null
  const amount = Math.max(...over.map((side) => amounts[side]))
  return { amount, text: over.map((side) => say().k110(sideNames()[side], px(amounts[side]))).join(say().k109) }
}

function visibleIn(rect: Rect, frame: Rect) {
  return area(intersect(rect, frame)) > 0
}

function textHits(text: TextSample, frame: Rect, tolerance: number, vertical: boolean, width: number): Hit[] {
  const hits: Hit[] = []
  if (!visibleIn(text.r, frame)) return hits
  const name = textName(text)
  if (text.c) {
    const over = beyond(text.r, text.c, tolerance)
    if (over)
      hits.push({
        kind: 'overflow',
        key: `overflow|${text.s}|${text.x}`,
        what: name,
        where: say().k108(text.cs ?? '', over.text),
        amount: over.amount,
      })
  }
  const outside = beyond(text.r, frame, tolerance)
  if (outside)
    hits.push({
      kind: 'outside',
      key: `outside|${text.s}|${text.x}`,
      what: name,
      where: say().k107(outside.text),
      amount: outside.amount,
    })
  if (vertical) {
    const zone = platformZone(width)
    const readable: Rect = [zone.left, zone.top, zone.right, zone.bottom]
    const shown = intersect(text.r, frame)
    const over = beyond(shown, readable, tolerance)
    if (over)
      hits.push({
        kind: 'zone',
        key: `zone|${text.s}|${text.x}`,
        what: name,
        where: say().k106(zoneText(width), over.text),
        amount: over.amount,
      })
  }
  return hits
}

function linesOverlap(a: TextSample, b: TextSample, tolerance: number) {
  let best = 0
  for (const one of a.l) {
    for (const two of b.l) {
      const shared = intersect(one, two)
      const w = shared[2] - shared[0]
      const h = shared[3] - shared[1]
      const lineHeight = Math.min(one[3] - one[1], two[3] - two[1])
      if (w > tolerance && h > Math.max(tolerance, lineHeight * OVERLAP_LINE_SHARE)) best = Math.max(best, h)
    }
  }
  return best
}

function overlapHits(texts: TextSample[], tolerance: number): Hit[] {
  const hits: Hit[] = []
  for (let i = 0; i < texts.length; i++) {
    for (let j = i + 1; j < texts.length; j++) {
      const a = texts[i] as TextSample
      const b = texts[j] as TextSample
      if (a.x === b.x) continue
      const amount = linesOverlap(a, b, tolerance)
      if (!amount) continue
      const [first, second] = [a, b].sort((x, y) => `${x.s}|${x.x}`.localeCompare(`${y.s}|${y.x}`)) as [
        TextSample,
        TextSample,
      ]
      hits.push({
        kind: 'overlap',
        key: `overlap|${first.s}|${first.x}|${second.s}|${second.x}`,
        what: say().k105(textName(first), textName(second)),
        where: say().k104(px(amount)),
        amount,
      })
    }
  }
  return hits
}

function coveredArea(rect: Rect, frame: Rect, width: number) {
  const zone = platformZone(width)
  const top: Rect = [frame[0], frame[1], frame[2], zone.top]
  const bottom: Rect = [frame[0], zone.bottom, frame[2], frame[3]]
  const right: Rect = [zone.right, zone.top, frame[2], zone.bottom]
  return [top, bottom, right].reduce((sum, band) => sum + area(intersect(rect, band)), 0)
}

function subjectHits(media: MediaSample[], frame: Rect, width: number): Hit[] {
  const hits: Hit[] = []
  const frameArea = area(frame)
  for (const item of media) {
    const shown = intersect(item.r, frame)
    const shownArea = area(shown)
    if (shownArea < frameArea * SUBJECT_MIN_SHARE || shownArea > frameArea * SUBJECT_MAX_SHARE) continue
    const share = coveredArea(shown, frame, width) / shownArea
    if (share < SUBJECT_COVERED_SHARE) continue
    hits.push({
      kind: 'subject',
      key: `subject|${item.s}`,
      what: say().k103(item.s),
      where: say().k102(Math.round(share * 100), zoneText(width)),
      amount: share,
    })
  }
  return hits
}

export function sampleHits(sample: LayoutSample, tolerance: number): Hit[] {
  const frame: Rect = [0, 0, sample.w, sample.h]
  const vertical = isVertical(sample.w, sample.h)
  const readable = sample.texts.filter((text) => text.o >= READABLE_OPACITY)
  return [
    ...readable.flatMap((text) => textHits(text, frame, tolerance, vertical, sample.w)),
    ...overlapHits(
      readable.filter((text) => visibleIn(text.r, frame)),
      tolerance,
    ),
    ...(vertical ? subjectHits(sample.media, frame, sample.w) : []),
  ]
}

export function analyzeLayout(samples: readonly LayoutSample[], tolerance: number): LayoutIssue[] {
  const ordered = [...samples].sort((a, b) => a.t - b.t)
  const open = new Map<string, LayoutIssue & { last: number }>()
  const done: LayoutIssue[] = []
  const close = (key: string) => {
    const run = open.get(key)
    open.delete(key)
    if (!run || run.samples < MIN_RUN_SAMPLES) return
    const { last: _last, ...issue } = run
    const previous = done.find((item) => item.key === issue.key)
    if (!previous) {
      done.push(issue)
      return
    }
    previous.samples += issue.samples
    previous.to = Math.max(previous.to, issue.to)
    if (issue.amount > previous.amount) {
      previous.amount = issue.amount
      previous.at = issue.at
      previous.where = issue.where
    }
  }
  ordered.forEach((sample, index) => {
    const seen = new Set<string>()
    for (const hit of sampleHits(sample, tolerance)) {
      if (seen.has(hit.key)) continue
      seen.add(hit.key)
      const run = open.get(hit.key)
      if (run && run.last === index - 1) {
        run.last = index
        run.samples += 1
        run.to = sample.t
        if (hit.amount > run.amount) {
          run.amount = hit.amount
          run.at = sample.t
          run.where = hit.where
        }
        continue
      }
      if (run) close(hit.key)
      open.set(hit.key, { ...hit, from: sample.t, to: sample.t, at: sample.t, samples: 1, last: index })
    }
    for (const key of [...open.keys()]) if (!seen.has(key)) close(key)
  })
  for (const key of [...open.keys()]) close(key)
  return done.sort((a, b) => a.from - b.from)
}
