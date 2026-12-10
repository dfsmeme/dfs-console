export const STRIP_MIN_REM = 12
const THUMB_LONG_REM = 2.6
const GAP_REM = 0.25
const STRIP_ROWS = 2

export function stripColumns(width: number, height: number, stripRem = STRIP_MIN_REM) {
  const thumb = width >= height ? THUMB_LONG_REM : (THUMB_LONG_REM * width) / height
  return Math.max(1, Math.floor((Math.max(stripRem, STRIP_MIN_REM) + GAP_REM) / (thumb + GAP_REM)))
}

export function stripLayout(count: number, columns: number, linking: boolean) {
  const rows = linking ? Math.min(STRIP_ROWS, Math.max(1, Math.ceil(count / columns))) : STRIP_ROWS
  const room = columns * rows - (linking ? 1 : 0)
  const shown = count <= room ? count : Math.max(0, room - 1)
  return { shown, rest: count - shown }
}
