import {
  copyOf,
  listSeparator,
  motionOfMarker,
  type ShotListShotBrief,
  type StoryboardPanelBrief,
  shotOfMarker,
} from '@dfs/contracts'
import { bandGroups, bandParts, type BandPart as SharedBandPart } from '@dfs/ui/lib/panel-bands'
import { frameTimeText } from '@/editor/preview-menu-model'
import type { EditorBoard } from '../../../shared/panels'
import { panelsCopy } from '../copy/timeline/panels'
import type { MotionNoteTarget } from './motions'
import type { ObservedElement } from './observed'

export const PANEL_RESTART_SECONDS = 0.5
export const NOT_IN_STORYBOARD = (): string => copyOf(panelsCopy).notInBoard

export interface CodeSpan {
  code: string
  from: number
  to: number
  note: string | null
}

export interface NumberedPanel {
  panel: StoryboardPanelBrief
  number: number
}

export interface PanelSpan extends CodeSpan {
  key: string
  panel: StoryboardPanelBrief | null
  number: number | null
  shot: ShotListShotBrief | null
  crossed: NumberedPanel[]
}

export type RulerLayer = 'panel' | 'shot' | 'motion'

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
  group?: string | null
  motion?: MotionNoteTarget
}

export interface RulerRow {
  layer: RulerLayer
  name: string
  segments: RulerSegment[]
}

type Found = {
  panel: StoryboardPanelBrief | null
  number: number | null
  shot: ShotListShotBrief | null
  crossed: NumberedPanel[]
}

function foundById(board: EditorBoard | null) {
  const byId = new Map<string, Found>()
  const numbered = new Map<string, NumberedPanel>()
  ;(board?.panels ?? []).forEach((panel, index) => {
    const entry = { panel, number: index + 1 }
    numbered.set(panel.id, entry)
    byId.set(panel.id, { ...entry, shot: null, crossed: [entry] })
  })
  for (const shot of board?.shots ?? []) {
    if (byId.has(shot.id)) continue
    const crossed = shot.panels.flatMap((id) => numbered.get(id) ?? [])
    byId.set(shot.id, { panel: crossed[0]?.panel ?? null, number: crossed[0]?.number ?? null, shot, crossed })
  }
  return byId
}

export function matchPanels(spans: readonly CodeSpan[], board: EditorBoard | null): PanelSpan[] {
  const byId = foundById(board)
  const sorted = [...spans].sort((a, b) => a.from - b.from || b.to - a.to || a.code.localeCompare(b.code))
  const keys = new Set<string>()
  return sorted.map((span, index) => {
    const next = sorted[index + 1]
    const to = Math.max(span.from + 1, next && next.from > span.from ? Math.min(span.to, next.from) : span.to)
    let key = `${span.code}@${span.from}`
    for (let copy = 2; keys.has(key); copy++) key = `${span.code}@${span.from}#${copy}`
    keys.add(key)
    const found = byId.get(span.code)
    return {
      ...span,
      to,
      key,
      panel: found?.panel ?? null,
      number: found?.number ?? null,
      shot: found?.shot ?? null,
      crossed: found?.crossed ?? [],
    }
  })
}

export function outermostSequences(observed: readonly ObservedElement[]): CodeSpan[] {
  const byKey = new Map(observed.map((entry) => [entry.element.key, entry.element]))
  const namedAbove = (parentKey: string | null) => {
    for (let key = parentKey, depth = 0; key !== null && depth < byKey.size; depth++) {
      const parent = byKey.get(key)
      if (!parent) return false
      if (parent.kind === 'sequence' && parent.name !== '' && !motionOfMarker(parent.name)) return true
      key = parent.parentKey
    }
    return false
  }
  return observed.flatMap(({ element, spans }) => {
    if (element.kind !== 'sequence' || element.name === '' || motionOfMarker(element.name)) return []
    if (namedAbove(element.parentKey)) return []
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

export function panelCode(number: number | null) {
  return `P${String(number ?? 0).padStart(2, '0')}`
}

export function shotCode(number: number) {
  return `S${String(number).padStart(2, '0')}`
}

function panelName(number: number | null, panel: StoryboardPanelBrief) {
  return panel.name ? `${panelCode(number)} ${panel.name}` : panelCode(number)
}

function crossedText(crossed: readonly NumberedPanel[]) {
  return copyOf(panelsCopy).crosses(crossed.map((item) => panelCode(item.number)).join(listSeparator()))
}

export function shotName(shot: ShotListShotBrief, panel: StoryboardPanelBrief | null) {
  return shot.voiceover.split('\n')[0]?.trim() || panel?.name || null
}

export function panelLabel(span: PanelSpan) {
  if (span.shot) return shotCode(span.shot.number)
  if (span.panel) return panelCode(span.number)
  return span.code
}

export function panelTitle(span: PanelSpan) {
  if (span.shot) {
    const name = shotName(span.shot, span.panel)
    return name ? `${shotCode(span.shot.number)} ${name}` : shotCode(span.shot.number)
  }
  if (span.panel) return panelName(span.number, span.panel)
  return copyOf(panelsCopy).codeNotIn(span.code, NOT_IN_STORYBOARD())
}

function codeNote(span: PanelSpan, id: string) {
  return span.code === id ? '' : copyOf(panelsCopy).codeNote(span.code)
}

export function panelDetail(span: PanelSpan) {
  const lines: string[] = []
  if (span.shot) {
    lines.push(copyOf(panelsCopy).shotDetail(shotCode(span.shot.number), span.shot.id, codeNote(span, span.shot.id)))
    if (span.crossed.length > 1) lines.push(crossedText(span.crossed))
    else if (span.panel) lines.push(panelName(span.number, span.panel))
    if (span.shot.voiceover) lines.push(copyOf(panelsCopy).voice(span.shot.voiceover))
  } else if (span.panel) {
    lines.push(copyOf(panelsCopy).panelDetail(panelCode(span.number), span.panel.id, codeNote(span, span.panel.id)))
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
    secondary: span.shot ? shotName(span.shot, span.panel) : span.panel ? span.panel.name || null : NOT_IN_STORYBOARD(),
    missing: span.panel === null && span.shot === null,
    title: panelTitle(span),
    detail: panelDetail(span),
    open: span.shot?.id ?? span.panel?.id ?? null,
    group: span.panel?.id ?? null,
  }
}

type BandPart = SharedBandPart<PanelSpan, NumberedPanel>

function bandSegment(group: BandPart[]): RulerSegment {
  const first = group[0] as BandPart
  const last = group[group.length - 1] as BandPart
  const { panel, number } = first.entry
  const shots = [...new Set(group.flatMap((part) => (part.span.shot ? [shotCode(part.span.shot.number)] : [])))]
  const detail = [copyOf(panelsCopy).panelDetail(panelCode(number), panel.id, '')]
  if (shots.length) detail.push(copyOf(panelsCopy).shots(shots.join(listSeparator())))
  for (const part of group)
    if (part.span.shot && part.span.crossed.length > 1)
      detail.push(`${shotCode(part.span.shot.number)} ${crossedText(part.span.crossed)}`)
  if (panel.voiceover) detail.push(copyOf(panelsCopy).voice(panel.voiceover))
  if (panel.visual) detail.push(copyOf(panelsCopy).visual(panel.visual))
  return {
    key: `panel:${first.key}`,
    layer: 'panel',
    from: first.from,
    to: last.to,
    label: panelCode(number),
    secondary: panel.name || null,
    missing: false,
    title: panelName(number, panel),
    detail: [...new Set(detail)],
    open: panel.id,
  }
}

export function rulerRows(spans: readonly PanelSpan[]): RulerRow[] {
  if (!spans.length) return []
  if (!spans.some((span) => span.shot)) {
    return [
      {
        layer: 'panel',
        name: copyOf(panelsCopy).panels,
        segments: spans.map((span) => spanSegment('panel', span)),
      },
    ]
  }
  const groups = bandGroups(
    bandParts(spans, (span) => span.crossed, Math.round),
    (entry) => entry.panel.id,
  )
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
  for (const row of rows.filter((candidate) => candidate.layer !== 'motion').reverse()) {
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
  if (!play.loop || !playing || playing.layer === 'motion') return null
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
  shot?: string
  frame: number
  where: string | null
  short: string | null
  time: string
}

export function momentAt(spans: readonly PanelSpan[], frame: number, fps: number): Moment {
  const span = spans[segmentIndexAt(spans, frame)]
  const time = frameTimeText(frame, fps)
  if (!span) return { frame, where: null, short: null, time }
  if (span.shot)
    return {
      shot: span.shot.id,
      frame,
      where: copyOf(panelsCopy).shotWhere(
        shotCode(span.shot.number),
        span.shot.id,
        span.crossed.length > 1
          ? crossedText(span.crossed)
          : span.panel
            ? panelName(span.number, span.panel)
            : NOT_IN_STORYBOARD(),
      ),
      short: shotCode(span.shot.number),
      time,
    }
  if (span.panel)
    return {
      frame,
      where: copyOf(panelsCopy).panelWhere(panelName(span.number, span.panel), span.panel.id),
      short: panelCode(span.number),
      time,
    }
  return { frame, where: copyOf(panelsCopy).codeSegment(span.code, NOT_IN_STORYBOARD()), short: span.code, time }
}
