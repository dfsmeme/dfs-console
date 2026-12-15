export type ArrowKey = 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight'

export function isArrow(key: string): key is ArrowKey {
  return key === 'ArrowUp' || key === 'ArrowDown' || key === 'ArrowLeft' || key === 'ArrowRight'
}

export function steppedCard(
  sections: readonly (readonly string[])[],
  columns: number,
  from: string | null,
  key: ArrowKey,
) {
  const filled = sections.filter((ids) => ids.length > 0)
  const flat = filled.flat()
  if (!flat.length) return null
  const at = from === null ? -1 : flat.indexOf(from)
  if (at < 0) return flat[0] ?? null
  if (key === 'ArrowLeft') return flat[Math.max(0, at - 1)] ?? null
  if (key === 'ArrowRight') return flat[Math.min(flat.length - 1, at + 1)] ?? null
  const section = filled.findIndex((ids) => ids.includes(from as string))
  const ids = filled[section] ?? []
  const index = ids.indexOf(from as string)
  const column = index % columns
  if (key === 'ArrowDown') {
    if (index + columns < ids.length) return ids[index + columns] ?? null
    if (Math.floor(index / columns) < Math.floor((ids.length - 1) / columns)) return ids.at(-1) ?? null
    const next = filled[section + 1]
    return next ? (next[Math.min(column, next.length - 1)] ?? null) : (from as string)
  }
  if (index >= columns) return ids[index - columns] ?? null
  const above = filled[section - 1]
  if (!above) return from as string
  const lastRow = Math.floor((above.length - 1) / columns) * columns
  return above[Math.min(lastRow + column, above.length - 1)] ?? null
}
