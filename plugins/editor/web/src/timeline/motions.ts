import { copyOf, motionOfMarker, type ShotListMotionBrief } from '@dfs/contracts'
import type { EditorBoard } from '../../../shared/panels'
import { motionsCopy } from '../copy/timeline/motions'
import type { ObservedElement } from './observed'
import { type PanelSpan, type RulerRow, type RulerSegment, shotCode } from './panels'

export interface MotionMark {
  id: string
  from: number
  to: number
}

export interface MotionNoteTarget {
  id: string
  text: string
  range: string
  marked: boolean
}

export function motionMarks(observed: readonly ObservedElement[]): MotionMark[] {
  return observed.flatMap(({ element, spans }) => {
    const found = element.kind === 'sequence' ? motionOfMarker(element.name) : null
    return found && !found.end ? spans.map((span) => ({ id: found.id, from: span.from, to: span.to })) : []
  })
}

export function motionLabelMarks(
  labels: readonly { name: string; time: number }[],
  fps: number,
  total: number,
): MotionMark[] {
  const frameAt = (seconds: number) => Math.min(total, Math.max(0, Math.round(seconds * fps)))
  const starts = new Map<string, number>()
  const ends = new Map<string, number>()
  for (const { name, time } of labels) {
    const found = motionOfMarker(name)
    if (!found || time < 0) continue
    ;(found.end ? ends : starts).set(found.id, frameAt(time))
  }
  return [...starts].flatMap(([id, from]) => {
    const end = ends.get(id)
    const to = end !== undefined && end > from ? end : null
    return to === null || from >= total ? [] : [{ id, from, to }]
  })
}

function shotEdges(spans: readonly PanelSpan[]) {
  const edges = new Map<string, { from: number; to: number }>()
  for (const span of spans) {
    if (!span.shot) continue
    const known = edges.get(span.shot.id)
    edges.set(span.shot.id, known ? { from: Math.min(known.from, span.from), to: Math.max(known.to, span.to) } : span)
  }
  return edges
}

function numberOf(board: EditorBoard, id: string) {
  return board.shots.find((shot) => shot.id === id)?.number ?? null
}

function rangeText(board: EditorBoard, motion: ShotListMotionBrief) {
  const from = numberOf(board, motion.from)
  const to = numberOf(board, motion.to)
  return from === null || to === null ? '' : copyOf(motionsCopy).span(shotCode(from), shotCode(to))
}

function headOf(text: string) {
  return text.replace(/\s+/g, ' ').trim()
}

export function motionKey(id: string) {
  return `motion:${id}`
}

function motionSegment(
  board: EditorBoard,
  motion: ShotListMotionBrief,
  span: { from: number; to: number },
  marked: boolean,
): RulerSegment {
  const range = rangeText(board, motion)
  return {
    key: motionKey(motion.id),
    layer: 'motion',
    from: span.from,
    to: Math.max(span.from + 1, span.to),
    label: motion.id,
    secondary: headOf(motion.text) || null,
    missing: !marked,
    title: copyOf(motionsCopy).motion(motion.id),
    detail: [range, motion.text, marked ? '' : copyOf(motionsCopy).unmarked].filter(Boolean),
    open: motion.from,
    motion: { id: motion.id, text: motion.text, range, marked },
  }
}

export function motionSegments(
  board: EditorBoard | null,
  marks: readonly MotionMark[],
  spans: readonly PanelSpan[],
): RulerSegment[] {
  if (!board?.motions.length) return []
  const marked = new Map<string, MotionMark>()
  for (const mark of marks) if (!marked.has(mark.id)) marked.set(mark.id, mark)
  const edges = shotEdges(spans)
  return board.motions.flatMap((motion) => {
    const mark = marked.get(motion.id)
    if (mark) return [motionSegment(board, motion, mark, true)]
    const from = edges.get(motion.from)
    const to = edges.get(motion.to)
    if (!from || !to || to.to <= from.from) return []
    return [motionSegment(board, motion, { from: from.from, to: to.to }, false)]
  })
}

export function motionRows(segments: readonly RulerSegment[]): RulerRow[] {
  const lanes: RulerSegment[][] = []
  const sorted = [...segments].sort((a, b) => a.from - b.from || b.to - a.to || a.key.localeCompare(b.key))
  for (const segment of sorted) {
    const lane = lanes.find((candidate) => (candidate.at(-1)?.to ?? 0) <= segment.from)
    if (lane) lane.push(segment)
    else lanes.push([segment])
  }
  return lanes.map((lane, index) => ({
    layer: 'motion',
    name: index === 0 ? copyOf(motionsCopy).row : '',
    segments: lane,
  }))
}
