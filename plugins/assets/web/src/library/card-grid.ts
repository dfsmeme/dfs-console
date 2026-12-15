import type { RowBlock } from '@dfs/ui/lib/row-window'

export const GRID_GAP = 16
export const GRID_PADDING = 16
export const CAPTION_HEIGHT = 72
export const SECTION_HEAD = 48
export const SECTION_TAIL = 8
const CARD_MIN = 190
const CARD_MIN_NARROW = 148
const CARD_MIN_WIDE = 240
const NARROW = 480
const WIDE = 1600

export interface CardGrid {
  columns: number
  imageHeight: number
  rowHeight: number
}

interface TileSize {
  min: number
  gap: number
  padding: number
  caption: number
}

function tiledGrid(width: number, { min, gap, padding, caption }: TileSize): CardGrid {
  const inner = Math.max(0, width - padding * 2)
  const columns = Math.max(1, Math.floor((inner + gap) / (min + gap)))
  const tile = Math.max(0, (inner - (columns - 1) * gap) / columns)
  const imageHeight = Math.round((tile * 9) / 16)
  return { columns, imageHeight, rowHeight: imageHeight + caption + gap }
}

export function cardGrid(width: number): CardGrid {
  const min = width < NARROW ? CARD_MIN_NARROW : width >= WIDE ? CARD_MIN_WIDE : CARD_MIN
  return tiledGrid(width, { min, gap: GRID_GAP, padding: GRID_PADDING, caption: CAPTION_HEIGHT })
}

export const PICK_GAP = 8
export const PICK_PADDING = 12
const PICK_CAPTION = 72

export function pickGrid(width: number): CardGrid {
  const min = width < NARROW ? 104 : 136
  return tiledGrid(width, { min, gap: PICK_GAP, padding: PICK_PADDING, caption: PICK_CAPTION })
}

export function cardBlocks(sections: readonly { titled: boolean; count: number }[], grid: CardGrid): RowBlock[] {
  return sections.map(({ titled, count }) => ({
    head: titled ? SECTION_HEAD : GRID_PADDING,
    rows: Math.ceil(count / grid.columns),
    rowHeight: grid.rowHeight,
    tail: SECTION_TAIL,
  }))
}
