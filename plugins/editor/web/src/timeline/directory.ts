import type { DirectoryItem } from '@dfs/ui/components/board-tools'
import { findMatches } from '@dfs/ui/lib/board-time'
import { clockTime } from '../editor/timecode'
import type { PanelSpan, RulerRow, RulerSegment } from './panels'
import type { FrameRange } from './time-range'
import type { TimelineItem, Track } from './tracks'

const MAX_FOUND = 60
const CLOCK = /^(?:(\d+):)?(\d+(?:\.\d+)?)$/
const CLOCK_MARK = /[:.]/

export type DirectoryTarget =
  | { kind: 'segment'; segment: RulerSegment }
  | { kind: 'item'; item: TimelineItem }
  | { kind: 'moment'; frame: number }

export interface Directory {
  items: DirectoryItem[]
  targets: ReadonlyMap<string, DirectoryTarget>
  search: (query: string) => DirectoryItem[]
}

function numberIn(label: string) {
  const digits = /^[PS](\d+)$/.exec(label)
  return digits ? { letter: label.slice(0, 1), at: Number(digits[1]) - 1 } : { letter: ' ', at: -2 }
}

function clockFrame(query: string, fps: number, total: number) {
  const found = CLOCK.exec(query.trim())
  if (!found || !CLOCK_MARK.test(query)) return null
  const frame = Math.round((Number(found[1] ?? 0) * 60 + Number(found[2])) * fps)
  return frame < total ? frame : null
}

export function directoryOf(
  rows: readonly RulerRow[],
  spans: readonly PanelSpan[],
  tracks: readonly Track[],
  fps: number,
  total: number,
): Directory {
  const targets = new Map<string, DirectoryTarget>()
  const time = (frame: number) => clockTime(frame, fps)
  const entries = rows
    .filter((row) => row.layer !== 'motion')
    .flatMap((row, depth) => row.segments.map((segment) => ({ segment, depth })))
    .sort((a, b) => a.segment.from - b.segment.from || a.depth - b.depth)
    .map(({ segment }) => {
      const id = `segment:${segment.key}`
      targets.set(id, { kind: 'segment', segment })
      return { segment, entry: { id, code: segment.label, text: segment.secondary ?? '', time: time(segment.from) } }
    })
  const pieces = (items: readonly TimelineItem[], code: string) =>
    items.map((item) => {
      const id = `item:${item.key}`
      targets.set(id, { kind: 'item', item })
      return { item, entry: { id, code, text: item.label, time: time(item.from) } }
    })
  const lines = tracks
    .filter((track) => track.kind === 'narration')
    .flatMap((track) => pieces(track.items, track.label))
  const media = entries.length
    ? []
    : tracks.flatMap((track) => (track.kind === 'sequence' ? [] : pieces(track.items, track.label)))
  const byStart = (a: { item: FrameRange }, b: { item: FrameRange }) => a.item.from - b.item.from
  const seconds = (frame: number) => frame / fps
  const voiceOf = new Map(spans.flatMap((span) => (span.shot ? [[span.shot.id, span.shot.voiceover] as const] : [])))

  const search = (query: string): DirectoryItem[] => {
    const q = query.trim()
    const found = entries
      .filter(({ segment }) =>
        findMatches(
          {
            ...numberIn(segment.label),
            start: seconds(segment.from),
            end: seconds(segment.to),
            timed: true,
            texts: [segment.label, segment.secondary ?? '', voiceOf.get(segment.open ?? '') ?? ''],
          },
          q,
        ),
      )
      .map(({ entry }) => entry)
    if (!q) return (entries.length ? found : media.sort(byStart).map(({ entry }) => entry)).slice(0, MAX_FOUND)
    const frame = clockFrame(q, fps, total)
    if (frame !== null) {
      const id = `moment:${frame}`
      targets.set(id, { kind: 'moment', frame })
      const inside = entries.filter(({ segment }) => frame >= segment.from && frame < segment.to)
      return [{ id, code: time(frame), text: '' }, ...inside.map(({ entry }) => entry)]
    }
    const said = [...lines, ...media]
      .filter(({ item }) => item.label.toLowerCase().includes(q.toLowerCase()))
      .sort(byStart)
      .map(({ entry }) => entry)
    return [...found, ...said].slice(0, MAX_FOUND)
  }

  return {
    items: entries.length ? entries.map(({ entry }) => entry) : media.sort(byStart).map(({ entry }) => entry),
    targets,
    search,
  }
}
