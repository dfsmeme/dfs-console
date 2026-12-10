const SUBPIXEL = 0.5

export function kindRowFits(rowWidth: number, slotWidth: number) {
  return rowWidth > 0 && rowWidth <= slotWidth + SUBPIXEL
}
