import { bothOf, localized } from '@dfs/contracts'
import type { EditorBoard } from '../../../shared/panels'
import { tracksCopy } from '../copy/timeline/tracks'
import { packLanes, REST_MARK, SPOKEN_MARK, type TimelineItem, type Track } from './tracks'

export interface SpokenLine {
  id: string
  text: string
  panel: string
  number: number
  path: string
  start: number
  end: number
}

const MIN_PIECE_FRAMES = 2
const MIN_PIECE_SECONDS = 0.15
const MIN_REST_SECONDS = 1

export function spokenLines(board: EditorBoard | null, pathOfAsset: (id: string) => string | null): SpokenLine[] {
  return (board?.panels ?? []).flatMap((panel, index) =>
    (panel.lines ?? []).flatMap(({ id, text, take }) => {
      const path = take ? pathOfAsset(take.assetId) : null
      return take && path
        ? [{ id, text, panel: panel.id, number: index + 1, path, start: take.start, end: take.end }]
        : []
    }),
  )
}

function cut(item: TimelineItem, from: number, to: number, mark: string): TimelineItem {
  return {
    ...item,
    key: `${item.key}${mark}`,
    from,
    to,
    media: item.media && { start: item.media.start + (from - item.from) * item.media.rate, rate: item.media.rate },
  }
}

function splitItem(item: TimelineItem, lines: readonly SpokenLine[], fps: number) {
  const { media } = item
  if (item.kind !== 'audio' || item.loops !== null || !media || !(media.rate > 0)) return null
  const frameAt = (seconds: number) =>
    Math.min(item.to, Math.max(item.from, Math.round(item.from + (seconds - media.start) / media.rate)))
  const shortest = Math.max(MIN_PIECE_FRAMES, Math.round(MIN_PIECE_SECONDS * fps))
  const spoken = lines.flatMap((line) => {
    const from = frameAt(line.start)
    const to = frameAt(line.end)
    const whole = (line.end - line.start) / media.rate
    if (to - from < Math.min(shortest, Math.max(1, Math.floor(whole)))) return []
    const { id, text, panel, number } = line
    return [
      { ...cut(item, from, to, `${SPOKEN_MARK}${id}`), label: text, names: [text], line: { id, text, panel, number } },
    ]
  })
  if (!spoken.length) return null
  const rest: TimelineItem[] = []
  let cursor = item.from
  const leave = (to: number) => {
    if (to - cursor >= MIN_REST_SECONDS * fps) rest.push(cut(item, cursor, to, `${REST_MARK}${cursor}`))
  }
  for (const piece of [...spoken].sort((a, b) => a.from - b.from)) {
    leave(piece.from)
    cursor = Math.max(cursor, piece.to)
  }
  leave(item.to)
  return { spoken, rest }
}

export function withNarration(
  tracks: readonly Track[],
  lines: readonly SpokenLine[],
  pathOf: (src: string | null) => string | null,
  fps: number,
): Track[] {
  if (!lines.length) return [...tracks]
  const byPath = new Map<string, SpokenLine[]>()
  for (const line of lines) byPath.set(line.path, [...(byPath.get(line.path) ?? []), line])
  const narration: TimelineItem[] = []
  const others = tracks.flatMap((track) => {
    if (track.kind !== 'audio') return [track]
    const items = track.items.flatMap((item) => {
      const path = pathOf(item.src)
      const split = path ? splitItem(item, byPath.get(path) ?? [], fps) : null
      if (!split) return [item]
      narration.push(...split.spoken)
      return split.rest
    })
    return items.length ? [{ ...track, items }] : []
  })
  if (!narration.length) return [...tracks]
  const label = localized(bothOf(tracksCopy, 'narration'))
  return [
    ...packLanes(narration).map(
      (items, index): Track => ({
        id: `narration-${index + 1}`,
        kind: 'narration',
        label,
        items,
      }),
    ),
    ...others,
  ]
}
