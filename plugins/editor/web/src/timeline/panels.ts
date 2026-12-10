import {
  copyOf,
  listSeparator,
  type StoryboardPanelBrief,
  type StoryboardShotBrief,
  shotOfMarker,
} from '@dfs/contracts'
import { frameTimeText } from '@/editor/preview-menu-model'
import { panelsCopy } from '../copy/timeline/panels'
import type { ObservedElement } from './observed'

export const PANEL_RESTART_SECONDS = 0.5
export const NOT_IN_STORYBOARD = (): string => copyOf(panelsCopy).notInBoard

export interface CodeSpan {
  code: string
  from: number
  to: number
  note: string | null
}

export interface PanelSpan extends CodeSpan {
  key: string
  panel: StoryboardPanelBrief | null
  number: number | null
  shot: StoryboardShotBrief | null
}

export type RulerLayer = 'panel' | 'shot'

export interface RulerSegment {
  key: string
  layer: RulerLayer
  from: number
  to: number
  label: string
  secondary: string | null
  missing: boolean
  title: string
  detail: string[]
  open: string | null
}

export interface RulerRow {
  layer: RulerLayer
  name: string
  segments: RulerSegment[]
}

export function matchPanels(spans: readonly CodeSpan[], panels: readonly StoryboardPanelBrief[] | null): PanelSpan[] {
  const byId = new Map<string, { panel: StoryboardPanelBrief; number: number; shot: StoryboardShotBrief | null }>()
  ;(panels ?? []).forEach((panel, index) => {
    byId.set(panel.id, { panel, number: index + 1, shot: null })
    for (const shot of panel.shots ?? []) if (!byId.has(shot.id)) byId.set(shot.id, { panel, number: index + 1, shot })
  })
  const sorted = [...spans].sort((a, b) => a.from - b.from || b.to - a.to || a.code.localeCompare(b.code))
  const keys = new Set<string>()
  return sorted.map((span, index) => {
    const next = sorted[index + 1]
    const to = Math.max(span.from + 1, next && next.from > span.from ? Math.min(span.to, next.from) : span.to)
    let key = `${span.code}@${span.from}`
    for (let copy = 2; keys.has(key); copy++) key = `${span.code}@${span.from}#${copy}`
    keys.add(key)
    const found = byId.get(span.code)
    return { ...span, to, key, panel: found?.panel ?? null, number: found?.number ?? null, shot: found?.shot ?? null }
  })
}

export function outermostSequences(observed: readonly ObservedElement[]): CodeSpan[] {
  const byKey = new Map(observed.map((entry) => [entry.element.key, entry.element]))
  const namedAbove = (parentKey: string | null) => {
    for (let key = parentKey, depth = 0; key !== null && depth < byKey.size; depth++) {
      const parent = byKey.get(key)
      if (!parent) return false
      if (parent.kind === 'sequence' && parent.name !== '') return true
      key = parent.parentKey
    }
    return false
  }
  return observed.flatMap(({ element, spans }) => {
    if (element.kind !== 'sequence' || element.name === '' || namedAbove(element.parentKey)) return []
    return spans.map((span) => ({ code: element.name, from: span.from, to: span.to, note: null }))
  })
}

export function shotMarkers(observed: readonly ObservedElement[]): CodeSpan[] {
  return observed.flatMap(({ element, spans }) => {
    const shot = element.kind === 'sequence' ? shotOfMarker(element.name) : null
    return shot ? spans.map((span) => ({ code: shot, from: span.from, to: span.to, note: null })) : []
  })
}

export function codeSpansOf(observed: readonly ObservedElement[]): CodeSpan[] {
  const markers = shotMarkers(observed)
  return markers.length ? markers : outermostSequences(observed)
}

export function shotWords(number: string) {
  const [panel, shot] = number.split('.')
  return shot ? copyOf(panelsCopy).shotOfPanel(panel, shot) : copyOf(panelsCopy).shot(number)
}

function panelName(number: number | null, panel: StoryboardPanelBrief) {
  return copyOf(panelsCopy).panelName(number, panel.name ? ` ${panel.name}` : '')
}

export function panelLabel(span: PanelSpan) {
  if (span.shot) return span.shot.number
  if (span.panel) return copyOf(panelsCopy).panel(span.number)
  return span.code
}

export function panelTitle(span: PanelSpan) {
  if (span.shot) return copyOf(panelsCopy).shot(span.shot.number)
  if (span.panel) return panelName(span.number, span.panel)
  return copyOf(panelsCopy).codeNotIn(span.code, NOT_IN_STORYBOARD())
}

function codeNote(span: PanelSpan, id: string) {
  return span.code === id ? '' : copyOf(panelsCopy).codeNote(span.code)
}

export function panelDetail(span: PanelSpan) {
  const lines: string[] = []
  if (span.shot && span.panel) {
    lines.push(copyOf(panelsCopy).shotDetail(shotWords(span.shot.number), span.shot.id, codeNote(span, span.shot.id)))
    lines.push(panelName(span.number, span.panel))
    if (span.shot.voiceover) lines.push(copyOf(panelsCopy).voice(span.shot.voiceover))
  } else if (span.panel) {
    lines.push(copyOf(panelsCopy).panelDetail(span.number, span.panel.id, codeNote(span, span.panel.id)))
    if (span.panel.voiceover) lines.push(copyOf(panelsCopy).voice(span.panel.voiceover))
    if (span.panel.visual) lines.push(copyOf(panelsCopy).visual(span.panel.visual))
  } else lines.push(copyOf(panelsCopy).noId(span.code))
  if (span.note) lines.push(span.note)
  return lines
}

function spanSegment(layer: RulerLayer, span: PanelSpan): RulerSegment {
  return {
    key: span.key,
    layer,
    from: span.from,
    to: span.to,
    label: panelLabel(span),
    secondary: span.shot ? null : span.panel ? span.panel.name || null : NOT_IN_STORYBOARD(),
    missing: span.panel === null,
    title: panelTitle(span),
    detail: panelDetail(span),
    open: span.shot?.id ?? span.panel?.id ?? null,
  }
}

function bandSegment(group: PanelSpan[]): RulerSegment {
  const first = group[0] as PanelSpan
  const last = group[group.length - 1] as PanelSpan
  const panel = first.panel as StoryboardPanelBrief
  const shots = group.flatMap((span) => (span.shot ? [span.shot.number] : []))
  const detail = [copyOf(panelsCopy).panelId(first.number, panel.id)]
  if (shots.length) detail.push(copyOf(panelsCopy).shots([...new Set(shots)].join(listSeparator())))
  if (panel.voiceover) detail.push(copyOf(panelsCopy).voice(panel.voiceover))
  if (panel.visual) detail.push(copyOf(panelsCopy).visual(panel.visual))
  return {
    key: `panel:${first.key}`,
    layer: 'panel',
    from: first.from,
    to: last.to,
    label: copyOf(panelsCopy).panel(first.number),
    secondary: panel.name || null,
    missing: false,
    title: panelName(first.number, panel),
    detail,
    open: panel.id,
  }
}

export function rulerRows(spans: readonly PanelSpan[]): RulerRow[] {
  if (!spans.length) return []
  if (!spans.some((span) => span.shot)) {
    return [
      {
        layer: 'panel',
        name: copyOf(panelsCopy).storyboard,
        segments: spans.map((span) => spanSegment('panel', span)),
      },
    ]
  }
  const groups: PanelSpan[][] = []
  let previous: PanelSpan | null = null
  for (const span of spans) {
    const group = groups.at(-1)
    if (!span.panel) {
      previous = span
      continue
    }
    if (group && previous?.panel?.id === span.panel.id) group.push(span)
    else groups.push([span])
    previous = span
  }
  return [
    { layer: 'panel', name: copyOf(panelsCopy).panels, segments: groups.map(bandSegment) },
    {
      layer: 'shot',
      name: copyOf(panelsCopy).shotsLayer,
      segments: spans.filter((span) => span.shot || !span.panel).map((span) => spanSegment('shot', span)),
    },
  ]
}

export function segmentIndexAt(segments: readonly { from: number; to: number }[], frame: number) {
  return segments.findIndex((segment) => frame >= segment.from && frame < segment.to)
}

export const panelIndexAt = segmentIndexAt

export function findSegment(rows: readonly RulerRow[], key: string | null) {
  if (key === null) return null
  for (const row of rows) for (const segment of row.segments) if (segment.key === key) return segment
  return null
}

export function finestSegmentAt(rows: readonly RulerRow[], frame: number): RulerSegment | null {
  for (const row of [...rows].reverse()) {
    const found = row.segments[segmentIndexAt(row.segments, frame)]
    if (found) return found
  }
  return null
}

export function previousPanelStart(spans: readonly PanelSpan[], frame: number): number | null {
  let target: number | null = null
  for (const span of spans) if (span.from < frame) target = span.from
  return target
}

export function nextPanelStart(spans: readonly PanelSpan[], frame: number): number | null {
  return spans.find((span) => span.from > frame)?.from ?? null
}

export function panelJumpTarget(spans: readonly PanelSpan[], frame: number, fps: number, direction: -1 | 1) {
  if (direction > 0) return nextPanelStart(spans, frame)
  return previousPanelStart(spans, frame - Math.round(fps * PANEL_RESTART_SECONDS))
}

export interface SegmentPlay {
  key: string
  loop: boolean
}

export function segmentPlayAfterSeek(rows: readonly RulerRow[], play: SegmentPlay | null, frame: number) {
  if (play === null) return null
  const playing = findSegment(rows, play.key)
  if (playing && frame >= playing.from && frame < playing.to) return play
  if (!play.loop || !playing) return null
  const row = rows.find((candidate) => candidate.layer === playing.layer)
  const next = row?.segments[segmentIndexAt(row.segments, frame)]
  return next ? { key: next.key, loop: true } : null
}

export function panelsOverlapping(spans: readonly PanelSpan[], from: number, to: number) {
  return spans.filter((span) => span.from < to && span.to > from)
}

function spanRef(span: PanelSpan) {
  const id = span.shot?.id ?? span.panel?.id
  return id ? copyOf(panelsCopy).titleId(panelTitle(span), id) : panelTitle(span)
}

export function panelsText(spans: readonly PanelSpan[]) {
  const first = spans[0]
  const last = spans[spans.length - 1]
  if (!first || !last) return null
  if (first === last) return spanRef(first)
  return copyOf(panelsCopy).range(spanRef(first), spanRef(last), spans.length)
}

export interface Moment {
  frame: number
  where: string | null
  short: string | null
  time: string
}

export function momentAt(spans: readonly PanelSpan[], frame: number, fps: number): Moment {
  const span = spans[segmentIndexAt(spans, frame)]
  const time = frameTimeText(frame, fps)
  if (!span) return { frame, where: null, short: null, time }
  if (span.shot && span.panel)
    return {
      frame,
      where: copyOf(panelsCopy).shotWhere(
        shotWords(span.shot.number),
        span.shot.number,
        span.shot.id,
        panelName(span.number, span.panel),
      ),
      short: copyOf(panelsCopy).shot(span.shot.number),
      time,
    }
  if (span.panel)
    return {
      frame,
      where: copyOf(panelsCopy).panelWhere(panelName(span.number, span.panel), span.panel.id),
      short: copyOf(panelsCopy).panel(span.number),
      time,
    }
  return { frame, where: copyOf(panelsCopy).codeSegment(span.code, NOT_IN_STORYBOARD()), short: span.code, time }
}

export function momentLines(moment: Moment) {
  return [...(moment.where ? [copyOf(panelsCopy).where(moment.where)] : []), copyOf(panelsCopy).time(moment.time)]
}
