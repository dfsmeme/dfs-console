import { type BoardStyle, type BrandOf, copyOf, STORYBOARD_TEXT_LIMIT, Storyboard } from '@dfs/contracts'
import { mainStyleCopy } from './copy/main-style.ts'

interface SortedStyle {
  board: BoardStyle
  looks: string[]
}

function sortedStyle(style: BoardStyle, brandOf: BrandOf): SortedStyle | null {
  if (style.styleIds.some((id) => brandOf(id) === null)) return null
  const plain = style.styleIds.filter((id) => brandOf(id) === false)
  if (plain.length === 0) return { board: style, looks: [] }
  const takesMain = style.main === null && !style.noMain
  const main = takesMain ? (plain[0] as string) : style.main
  const looks = plain.filter((id) => id !== main)
  return { board: { ...style, main, styleIds: style.styleIds.filter((id) => brandOf(id) === true) }, looks }
}

function withLooks(notes: string, looks: readonly string[], nameOf: (id: string) => string) {
  if (looks.length === 0) return notes
  const copy = copyOf(mainStyleCopy)
  const line = copy.looks(looks.map((id) => copy.name(nameOf(id))).join(copy.separator))
  return (notes.trim() ? `${notes.trimEnd()}\n${line}` : line).slice(0, STORYBOARD_TEXT_LIMIT)
}

export function sortMainStyle(board: Storyboard, brandOf: BrandOf, nameOf: (id: string) => string): Storyboard | null {
  const sorted = sortedStyle(board.style, brandOf)
  if (!sorted) return null
  const style = { ...sorted.board, notes: withLooks(sorted.board.notes, sorted.looks, nameOf) }
  return Storyboard.parse({ ...board, style })
}
