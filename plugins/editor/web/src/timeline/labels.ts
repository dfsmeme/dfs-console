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
  for (const char of text) width += WIDE_CHAR.test(char) ? 11 : /[mwMW]/.test(char) ? 10 : 6.5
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
  if (!showId && !looped && width - COMPACT_CHROME >= idWidth * COMPACT_SCALE)
    return { id: true, name: false, loop: false, compact: true }
  const loop = looped && room >= (showId ? idWidth + ICON_WIDTH : ICON_WIDTH)
  const showName = showId && Boolean(name) && room >= idWidth + loopWidth + 4 + MIN_NAME_WIDTH
  return { id: showId, name: showName, loop, compact: false }
}

export function firstNewTrack(previous: ReadonlySet<string>, current: readonly { id: string }[]) {
  const index = current.findIndex((track) => !previous.has(track.id))
  return index < 0 ? null : index
}
