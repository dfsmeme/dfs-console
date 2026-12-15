import type { ShelfItem } from './shelf'

export const SHELF_GAP = 16
export const SHELF_PADDING = 16
export const SECTION_HEAD = 40
export const CAPTION_HEIGHT = { style: 88, effect: 72 } as const
export const COVER_RATIO = { style: 9 / 16, effect: 4 / 3 } as const

const CARD_MIN = { style: 200, effect: 148 } as const
const CARD_MAX = { style: 880, effect: 480 } as const
const NARROW = 480
const WIDE = 1600
const NARROW_SCALE = 0.74
const WIDE_SCALE = 1.2
const LARGEST = 4.4
const STEP = 0.1
const NARROW_SLACK = 1.35

export interface GridPart {
  type: ShelfItem['type']
  count: number
  titled: boolean
}

export interface PartGrid {
  columns: number
  tile: number
  cover: number
}

function partGrid(width: number, part: GridPart, scale: number): PartGrid {
  const inner = Math.max(0, width - SHELF_PADDING * 2)
  const columns = Math.max(1, Math.floor((inner + SHELF_GAP) / (CARD_MIN[part.type] * scale + SHELF_GAP)))
  const tile = Math.floor(Math.min(CARD_MAX[part.type], Math.max(0, inner - (columns - 1) * SHELF_GAP) / columns))
  return { columns, tile, cover: Math.round(tile * COVER_RATIO[part.type]) }
}

function partHeight(part: GridPart, grid: PartGrid) {
  const rows = Math.ceil(part.count / grid.columns)
  const row = grid.cover + CAPTION_HEIGHT[part.type]
  return (part.titled ? SECTION_HEAD : 0) + rows * row + Math.max(0, rows - 1) * SHELF_GAP
}

export function shelfGrid(width: number, height: number, parts: readonly GridPart[]): PartGrid[] {
  const base = width < NARROW ? NARROW_SCALE : width >= WIDE ? WIDE_SCALE : 1
  const at = (scale: number) => parts.map((part) => partGrid(width, part, scale))
  const slack = width < NARROW ? NARROW_SLACK : 1
  const room = height * slack - SHELF_PADDING * 2 - Math.max(0, parts.length - 1) * SHELF_GAP
  for (let scale = LARGEST; scale > base; scale -= STEP) {
    const grids = at(scale)
    const tall = parts.reduce((sum, part, index) => sum + partHeight(part, grids[index] as PartGrid), 0)
    if (tall <= room) return grids
  }
  return at(base)
}
