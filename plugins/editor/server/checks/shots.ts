import type { StoryboardPanelBrief } from '@dfs/contracts'
import { agentCopy } from '../agent-language.ts'
import { checksText } from '../agent-text/checks.ts'
import type { CodeSpan, Composition } from './types.ts'

const say = () => agentCopy(checksText)

export function outsideShots() {
  return say().k192
}
const EPSILON = 1e-6

export interface ShotGroup {
  key: string
  code: string | null
  kind: 'shot' | 'panel' | 'code' | 'gap' | 'film'
  title: string
  short: string
  panelId: string | null
  shotId: string | null
  number: string | null
  from: number
  to: number
}

export interface Span {
  from: number
  to: number
}

interface Match {
  panel: StoryboardPanelBrief
  number: number
  shot: { id: string; number: string } | null
}

function matchesOf(panels: readonly StoryboardPanelBrief[] | null) {
  const byId = new Map<string, Match>()
  ;(panels ?? []).forEach((panel, index) => {
    byId.set(panel.id, { panel, number: index + 1, shot: null })
    for (const shot of panel.shots ?? [])
      if (!byId.has(shot.id))
        byId.set(shot.id, { panel, number: index + 1, shot: { id: shot.id, number: shot.number } })
  })
  return byId
}

function describe(code: string, marker: boolean, match: Match | undefined) {
  if (match?.shot)
    return {
      kind: 'shot' as const,
      title: say().k191(match.shot.number, match.shot.id),
      short: match.shot.number,
      panelId: match.panel.id,
      shotId: match.shot.id,
      number: match.shot.number,
    }
  if (match)
    return {
      kind: 'panel' as const,
      title: say().k190(match.number, match.panel.name ? ` ${match.panel.name}` : '', match.panel.id),
      short: say().k189(match.number),
      panelId: match.panel.id,
      shotId: null,
      number: String(match.number),
    }
  return {
    kind: 'code' as const,
    title: `${marker ? say().k188 : say().k187} ${code}`,
    short: code,
    panelId: null,
    shotId: null,
    number: null,
  }
}

export function shotGroups(
  composition: Composition,
  spans: readonly CodeSpan[],
  panels: readonly StoryboardPanelBrief[] | null,
): ShotGroup[] {
  const total = composition.duration
  const sorted = spans
    .map((span) => ({ ...span, start: Math.max(0, span.start), end: Math.min(total, span.end) }))
    .filter((span) => span.end - span.start > EPSILON)
    .sort((a, b) => a.start - b.start || b.end - a.end || a.name.localeCompare(b.name))
  if (!sorted.length)
    return [
      {
        key: 'film',
        code: null,
        kind: 'film',
        title: say().k186,
        short: say().k185,
        panelId: null,
        shotId: null,
        number: null,
        from: 0,
        to: total,
      },
    ]
  const matches = matchesOf(panels)
  const groups: ShotGroup[] = []
  const keys = new Set<string>()
  let cursor = 0
  const gap = (from: number, to: number) => {
    if (to - from <= EPSILON) return
    groups.push({
      key: `gap@${from.toFixed(3)}`,
      code: null,
      kind: 'gap',
      title: outsideShots(),
      short: outsideShots(),
      panelId: null,
      shotId: null,
      number: null,
      from,
      to,
    })
  }
  sorted.forEach((span, index) => {
    const next = sorted[index + 1]
    const from = Math.max(span.start, cursor)
    const to = next && next.start > from ? Math.min(span.end, next.start) : span.end
    if (to - from <= EPSILON) return
    gap(cursor, from)
    let key = span.name
    for (let copy = 2; keys.has(key); copy++) key = `${span.name}#${copy}`
    keys.add(key)
    groups.push({
      key,
      code: span.name,
      ...describe(span.name, span.kind === 'marker', matches.get(span.name)),
      from,
      to,
    })
    cursor = to
  })
  gap(cursor, total)
  return groups
}

export type ScopePick = { ok: true; groups: ShotGroup[]; whole: boolean } | { ok: false; error: string }

function normalize(value: string) {
  return value
    .trim()
    .replace(/^(?:\u955c\u5934|shot)\s*/i, '')
    .replace(/^(?:\u7b2c\s*(\d+)\s*\u6761|panel\s*(\d+))$/i, '$1$2')
}

export function pickScope(groups: readonly ShotGroup[], wanted: readonly string[] | null): ScopePick {
  if (!wanted?.length) return { ok: true, groups: [...groups], whole: true }
  const picked = new Set<ShotGroup>()
  const unknown: string[] = []
  for (const raw of wanted) {
    const value = normalize(raw)
    const hits = groups.filter(
      (group) =>
        group.code === value ||
        group.shotId === value ||
        group.panelId === value ||
        group.number === value ||
        (group.number !== null && group.kind === 'shot' && group.number.split('.')[0] === value),
    )
    if (hits.length) for (const hit of hits) picked.add(hit)
    else unknown.push(raw)
  }
  if (unknown.length) {
    const known = groups.filter((group) => group.kind !== 'gap' && group.kind !== 'film').map(listName)
    return {
      ok: false,
      error: say().k194(unknown.join(say().k184), known.length ? say().k193(known.join(say().k183)) : say().k182),
    }
  }
  return { ok: true, groups: groups.filter((group) => picked.has(group)), whole: false }
}

function listName(group: ShotGroup) {
  if (group.kind === 'shot') return say().k181(group.number, group.shotId)
  if (group.kind === 'panel') return say().k180(group.short, group.panelId)
  return group.short
}

export function mergeSpans(spans: readonly Span[], join = EPSILON): Span[] {
  const sorted = [...spans].sort((a, b) => a.from - b.from)
  const merged: Span[] = []
  for (const span of sorted) {
    const last = merged.at(-1)
    if (last && span.from <= last.to + join) last.to = Math.max(last.to, span.to)
    else merged.push({ ...span })
  }
  return merged
}

export function captureRanges(groups: readonly ShotGroup[], total: number, padding: number): Span[] {
  return mergeSpans(
    groups.map((group) => ({ from: Math.max(0, group.from - padding), to: Math.min(total, group.to + padding) })),
  )
}

export interface Chunk {
  from: number
  to: number
  firstFrame: number
  endFrame: number
}

export function planChunks(
  ranges: readonly Span[],
  groups: readonly ShotGroup[],
  fps: number,
  durationFrames: number,
  maxSeconds: number,
): Chunk[] {
  const cuts = new Set(groups.map((group) => Math.round(group.from * fps)))
  const chunks: Chunk[] = []
  const limit = Math.max(1, Math.round(maxSeconds * fps))
  for (const range of ranges) {
    const first = Math.max(0, Math.floor(range.from * fps + EPSILON))
    const end = Math.min(durationFrames, Math.ceil(range.to * fps - EPSILON))
    let at = first
    while (at < end) {
      let stop = Math.min(end, at + limit)
      if (stop < end) {
        const candidates = [...cuts].filter((cut) => cut > at + limit / 2 && cut <= stop)
        if (candidates.length) stop = Math.max(...candidates)
      }
      chunks.push({ from: at / fps, to: stop / fps, firstFrame: at, endFrame: stop })
      at = stop
    }
  }
  return chunks
}

export function cutPoints(selected: readonly ShotGroup[], all: readonly ShotGroup[], total: number): number[] {
  const cuts = new Set<number>()
  const boundaries = all.filter((group) => group.kind !== 'gap' && group.kind !== 'film')
  for (const group of selected) {
    if (group.kind === 'gap' || group.kind === 'film') continue
    for (const point of [group.from, group.to])
      if (
        point > EPSILON &&
        point < total - EPSILON &&
        boundaries.some((other) => other !== group && touches(other, point))
      )
        cuts.add(Number(point.toFixed(6)))
  }
  return [...cuts].sort((a, b) => a - b)
}

function touches(group: ShotGroup, point: number) {
  return Math.abs(group.from - point) < 1e-4 || Math.abs(group.to - point) < 1e-4
}

export function groupAt(groups: readonly ShotGroup[], t: number) {
  return groups.find((group) => t >= group.from - EPSILON && t < group.to - EPSILON) ?? null
}
