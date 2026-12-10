import { clipText } from '@/lib/text'

const WIDE_CHAR = /[\u2e80-\u9fff\uff00-\uffef]/
const PILL_CHROME = 8
const COMPACT_BELOW = 28
const COMPACT_CHROME = 3
const COMPACT_SCALE = 10 / 11
const MIN_COMPACT_LABEL = 14
const COMPACT_ICON = 12
const MIN_NAME_WIDTH = 40
const ICON_WIDTH = 16

export function textWidth(text: string) {
  let width = 0
  for (const char of text) width += WIDE_CHAR.test(char) ? 11 : 6.5
  return width
}

export interface RulerLabelParts {
  id: boolean
  name: boolean
  loop: boolean
  compact: boolean
}

export function rulerLabelParts(width: number, id: string, name: string | null, looped: boolean): RulerLabelParts {
  if (width < COMPACT_BELOW) {
    const room = width - COMPACT_CHROME
    const fits = width >= MIN_COMPACT_LABEL
    const loop = looped && fits && room >= COMPACT_ICON
    const showId = !looped && fits && room >= textWidth(id) * COMPACT_SCALE
    return { id: showId, name: false, loop, compact: true }
  }
  const room = width - PILL_CHROME
  const idWidth = textWidth(id)
  const loopWidth = looped ? ICON_WIDTH : 0
  const showId = room >= idWidth + loopWidth
  const loop = looped && room >= (showId ? idWidth + ICON_WIDTH : ICON_WIDTH)
  const showName = showId && Boolean(name) && room >= idWidth + loopWidth + 4 + MIN_NAME_WIDTH
  return { id: showId, name: showName, loop, compact: false }
}

const FLOATING_MAX_WIDTH = 132
const FLOATING_CHROME = 14
const FLOATING_NAME_CHARS = 6
const FLOATING_NAME_FROM = 480
const FLOATING_DOT = 10
const FLOATING_GAP = 1

interface Span {
  left: number
  width: number
}

export interface FloatingLabel extends Span {
  name: string | null
}

export function floatingRulerLabel(
  parts: RulerLabelParts,
  segment: { id: string; name: string | null; marked: boolean },
  pill: Span,
  contentWidth: number,
  viewWidth: number,
): FloatingLabel | null {
  if (parts.id) return null
  const name = segment.name && viewWidth >= FLOATING_NAME_FROM ? clipText(segment.name, FLOATING_NAME_CHARS + 1) : null
  const wanted =
    textWidth(segment.id) + (name ? 4 + textWidth(name) : 0) + (segment.marked ? FLOATING_DOT : 0) + FLOATING_CHROME
  const width = Math.round(Math.min(FLOATING_MAX_WIDTH, wanted, Math.max(0, contentWidth)))
  const centered = pill.left + pill.width / 2 - width / 2
  const left = Math.round(Math.max(0, Math.min(contentWidth - width, centered)))
  return { left, width, name }
}

export function uncoveredSlice(pill: Span, floating: Span | null) {
  if (!floating) return null
  const coverFrom = floating.left - FLOATING_GAP
  const coverTo = floating.left + floating.width + FLOATING_GAP
  const pillTo = pill.left + pill.width
  if (pillTo <= coverFrom || pill.left >= coverTo) return null
  const before = Math.max(0, coverFrom - pill.left)
  const after = Math.max(0, pillTo - coverTo)
  if (before >= after) return { start: 0, end: before }
  return { start: pill.width - after, end: pill.width }
}

export function firstNewTrack(previous: ReadonlySet<string>, current: readonly { id: string }[]) {
  const index = current.findIndex((track) => !previous.has(track.id))
  return index < 0 ? null : index
}
