import { type CitationSource, COMPOSE_TITLE_LIMIT, copyOf, EDITOR_PLUGIN_ID, localized } from '@dfs/contracts'
import { focusAgentText } from '../agent-text/timeline/focus'
import { focusCopy } from '../copy/timeline/focus'
import { clockSpan, clockTime, durationText } from '../editor/timecode'
import { describeReference } from './actions'
import {
  findSegment,
  finestSegmentAt,
  type PanelSpan,
  panelCode,
  panelsOverlapping,
  panelsText,
  type RulerLayer,
  type RulerRow,
  type RulerSegment,
} from './panels'
import { anchorOf, type Place, placeParams } from './place'
import { codeLocationOf, locationText, type PathOf, type ReferenceContext } from './references'
import type { FrameRange } from './time-range'
import { KIND_NAME, type TimelineItem, type Track } from './tracks'

const MAX_FILES = 12
const TITLE_NAME_LIMIT = 80

export type Focus = FrameRange &
  (
    | { kind: 'range' }
    | { kind: 'clip'; item: TimelineItem }
    | { kind: 'segment'; segment: RulerSegment }
    | { kind: 'moment' }
  )

export interface FocusFacts {
  rows: readonly RulerRow[]
  tracks: readonly Track[]
  spans: readonly PanelSpan[]
  fps: number
  total: number
}

export function focusOf(
  rows: readonly RulerRow[],
  state: { range: FrameRange | null; item: TimelineItem | null; segmentKey: string | null; frame: number },
): Focus {
  const { range, item, segmentKey, frame } = state
  if (range) return { kind: 'range', ...range }
  const picked = findSegment(rows, segmentKey)
  if (picked) return { kind: 'segment', from: picked.from, to: picked.to, segment: picked }
  if (item) return { kind: 'clip', from: item.from, to: item.to, item }
  const current = finestSegmentAt(rows, frame)
  if (current) return { kind: 'segment', from: current.from, to: current.to, segment: current }
  return { kind: 'moment', from: frame, to: frame + 1 }
}

export interface FocusOpen {
  layer: RulerLayer
  open: string
}

export interface FocusFace {
  code: string
  title: string
  range: string
  open: FocusOpen | null
}

function codeOf(spans: readonly PanelSpan[], range: FrameRange) {
  const covered = panelsOverlapping(spans, range.from, range.to)
  const label = (span: PanelSpan | undefined) =>
    span?.shot ? `S${String(span.shot.number).padStart(2, '0')}` : span?.panel ? panelCode(span.number) : null
  const first = label(covered[0])
  const last = label(covered.at(-1))
  return first && last ? (first === last ? first : `${first}–${last}`) : null
}

function openAt(spans: readonly PanelSpan[], range: FrameRange): FocusOpen | null {
  const span = panelsOverlapping(spans, range.from, range.to)[0]
  if (span?.shot) return { layer: 'shot', open: span.shot.id }
  return span?.panel ? { layer: 'panel', open: span.panel.id } : null
}

export function focusFace(focus: Focus, { spans, fps }: Pick<FocusFacts, 'spans' | 'fps'>): FocusFace {
  const copy = copyOf(focusCopy)
  const range = `${clockSpan(focus.from, focus.to, fps)} · ${durationText((focus.to - focus.from) / fps)}`
  if (focus.kind === 'moment')
    return { code: clockTime(focus.from, fps), title: copy.moment, range: '', open: openAt(spans, focus) }
  if (focus.kind === 'range') {
    const code = codeOf(spans, focus)
    return { code: code ?? copy.range, title: code ? copy.range : '', range, open: openAt(spans, focus) }
  }
  if (focus.kind === 'clip') {
    const { item } = focus
    const { line } = item
    return {
      code: line ? panelCode(line.number) : localized(KIND_NAME[item.kind]),
      title: item.label,
      range,
      open: line ? { layer: 'panel', open: line.panel } : openAt(spans, focus),
    }
  }
  const { segment } = focus
  return {
    code: segment.layer === 'motion' ? copy.motion : segment.label,
    title: segment.secondary ?? (segment.layer === 'motion' ? segment.label : ''),
    range,
    open: segment.open ? { layer: segment.layer, open: segment.open } : null,
  }
}

export function placeOf(focus: Focus, facts: FocusFacts, pathOf: PathOf): Place {
  const { spans, fps } = facts
  const moment = { kind: 'moment' as const, at: anchorOf(spans, focus.from, fps) }
  const range = {
    kind: 'range' as const,
    from: anchorOf(spans, focus.from, fps),
    to: anchorOf(spans, focus.to, fps, true),
  }
  if (focus.kind === 'range') return range
  if (focus.kind === 'moment') return moment
  if (focus.kind === 'clip') {
    if (focus.item.line) return { kind: 'line', id: focus.item.line.id }
    const path = pathOf(focus.item.src)
    return path ? { kind: 'clip', path, at: moment.at } : range
  }
  const { segment } = focus
  if (segment.motion) return { kind: 'motion', id: segment.motion.id }
  return segment.open && segment.layer !== 'motion' ? { kind: segment.layer, id: segment.open } : range
}

function seconds(frame: number, fps: number) {
  return (frame / fps).toFixed(2)
}

function overlap(item: FrameRange, range: FrameRange) {
  return item.from < range.to && item.to > range.from
}

function lineText(item: TimelineItem, fps: number) {
  const { line } = item
  return line
    ? copyOf(focusAgentText).line(
        panelCode(line.number),
        line.id,
        seconds(item.from, fps),
        seconds(item.to, fps),
        line.text,
      )
    : null
}

function motionLines(segment: RulerSegment) {
  const text = copyOf(focusAgentText)
  const { motion } = segment
  if (!motion) return []
  return [text.motionLine(motion.id, motion.range, motion.text), ...(motion.marked ? [] : [text.unmarked])]
}

function coverLines(focus: Focus, { rows, tracks, fps }: FocusFacts, pathOf: PathOf, roots: readonly string[]) {
  const text = copyOf(focusAgentText)
  const covered = (items: readonly TimelineItem[]) =>
    items.filter((item) => overlap(item, focus)).sort((a, b) => a.from - b.from || a.to - b.to)
  const items = covered(tracks.flatMap((track) => track.items))
  const lines: string[] = []
  if (!(focus.kind === 'segment' && focus.segment.motion))
    for (const row of rows)
      if (row.layer === 'motion')
        for (const segment of row.segments) if (overlap(segment, focus)) lines.push(...motionLines(segment))
  for (const item of items) lines.push(...[lineText(item, fps)].filter((line) => line !== null))
  const files = new Map<string, string>()
  for (const item of items) {
    const path = item.kind === 'sequence' || item.sound ? null : pathOf(item.src)
    if (!path) continue
    const location = codeLocationOf(item.at, roots)
    const code = location ? locationText(location) : ''
    const key = `${path}|${code}`
    if (files.has(key)) continue
    const kind = item.kind === 'audio' ? text.audio : item.kind === 'video' ? text.video : localized(KIND_NAME.image)
    files.set(key, text.file(kind, path, seconds(item.from, fps), seconds(item.to, fps), code))
  }
  const listed = [...files.values()]
  lines.push(...listed.slice(0, MAX_FILES))
  if (listed.length > MAX_FILES) lines.push(text.more(listed.length - MAX_FILES))
  return lines
}

export interface FocusCard {
  title: string
  text: string
  source: CitationSource
}

export function focusCard(
  focus: Focus,
  facts: FocusFacts,
  options: {
    pathOf: PathOf
    roots: readonly string[]
    composition: string | null
    clip: ReferenceContext | null
  },
): FocusCard {
  const { spans, fps } = facts
  const { pathOf, roots, composition, clip } = options
  const text = copyOf(focusAgentText)
  const face = focusFace(focus, facts)
  const source = {
    window: EDITOR_PLUGIN_ID,
    params: placeParams(placeOf(focus, facts, pathOf), composition),
  }
  const name = face.title.length > TITLE_NAME_LIMIT ? `${face.title.slice(0, TITLE_NAME_LIMIT)}…` : face.title
  const title = [[face.code, name].filter(Boolean).join(' '), face.range]
    .filter(Boolean)
    .join(' · ')
    .slice(0, COMPOSE_TITLE_LIMIT)
  const where = composition ? [text.composition(composition)] : []
  if (focus.kind === 'clip' && clip) {
    const [intro = '', ...rest] = describeReference(clip)
    const line = lineText(focus.item, fps)
    return { title, text: [intro, ...where, ...(line ? [line] : []), ...rest].join('\n'), source }
  }
  const intro =
    focus.kind === 'segment'
      ? focus.segment.layer === 'motion'
        ? text.motion
        : focus.segment.missing
          ? text.segment
          : text[focus.segment.layer]
      : focus.kind === 'moment'
        ? text.moment
        : text.range
  const span =
    focus.kind === 'moment'
      ? text.at(seconds(focus.from, fps), focus.from)
      : text.span(
          seconds(focus.from, fps),
          seconds(focus.to, fps),
          focus.from,
          focus.to - 1,
          seconds(focus.to - focus.from, fps),
        )
  const cover = panelsText(panelsOverlapping(spans, focus.from, focus.to))
  return {
    title,
    text: [
      intro,
      ...where,
      span,
      ...(focus.kind === 'segment' && focus.segment.motion ? motionLines(focus.segment) : []),
      ...(cover ? [text.where(cover)] : []),
      ...coverLines(focus, facts, pathOf, roots),
    ].join('\n'),
    source,
  }
}
