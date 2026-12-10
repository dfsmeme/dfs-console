export const ASSET_SORTS = ['name', 'added', 'size'] as const

export type AssetSort = (typeof ASSET_SORTS)[number]

export type SortOrder = 'asc' | 'desc'

export interface AssetOrder {
  sort: AssetSort
  order: SortOrder
}

export const DEFAULT_ORDER: AssetOrder = { sort: 'added', order: 'desc' }

export function isAssetSort(value: unknown): value is AssetSort {
  return typeof value === 'string' && (ASSET_SORTS as readonly string[]).includes(value)
}

export function isSortOrder(value: unknown): value is SortOrder {
  return value === 'asc' || value === 'desc'
}

export function defaultOrderOf(sort: AssetSort): SortOrder {
  return sort === 'name' ? 'asc' : 'desc'
}

export function sortParams(order: AssetOrder): [string, string][] {
  if (order.sort === DEFAULT_ORDER.sort && order.order === DEFAULT_ORDER.order) return []
  return [
    ['sort', order.sort],
    ['order', order.order],
  ]
}

export function readSortParams(sort: string | null | undefined, order: string | null | undefined): AssetOrder {
  const key = isAssetSort(sort) ? sort : DEFAULT_ORDER.sort
  return { sort: key, order: isSortOrder(order) ? order : defaultOrderOf(key) }
}
