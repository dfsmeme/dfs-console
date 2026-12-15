import { type KeyValueStore, rememberOwned } from '@/editor/frame-memory'
import { viewOwner } from '@/lib/app-url'
import { readStored, writeStored } from '@/lib/storage'

export interface LocalView {
  zoom: number
  left: number
}

export interface RangeAnchors {
  from: string
  to: string
}

export interface TimelineMemory {
  view: LocalView | null
  local: LocalView | null
  range: RangeAnchors | null
  segment: string | null
  item: string | null
  panel: boolean
}

export const EMPTY_MEMORY: TimelineMemory = {
  view: null,
  local: null,
  range: null,
  segment: null,
  item: null,
  panel: false,
}

export function memoryKeyOf(projectId: string, compositionId: string, owner = viewOwner()) {
  const base = `dfs-editor:${projectId}:timeline:${compositionId}`
  return owner ? `${base}:${owner}` : base
}

function localView(value: unknown): LocalView | null {
  if (typeof value !== 'object' || value === null) return null
  const { zoom, left } = value as Partial<LocalView>
  return typeof zoom === 'number' && zoom > 0 && typeof left === 'number' && left >= 0 ? { zoom, left } : null
}

const text = (value: unknown) => (typeof value === 'string' && value ? value : null)

function anchors(value: unknown): RangeAnchors | null {
  if (typeof value !== 'object' || value === null) return null
  const { from, to } = value as Partial<RangeAnchors>
  return typeof from === 'string' && from && typeof to === 'string' && to ? { from, to } : null
}

export function parseMemory(raw: string | null): TimelineMemory {
  try {
    const value = JSON.parse(raw ?? 'null') as Record<string, unknown> | null
    if (typeof value !== 'object' || value === null) return EMPTY_MEMORY
    return {
      view: localView(value.view),
      local: localView(value.local),
      range: anchors(value.range),
      segment: text(value.segment),
      item: text(value.item),
      panel: value.panel === true,
    }
  } catch {
    return EMPTY_MEMORY
  }
}

export function readMemory(key: string) {
  return parseMemory(readStored(key))
}

export function noteMemory(key: string, patch: Partial<TimelineMemory>) {
  writeStored(key, JSON.stringify({ ...readMemory(key), ...patch }))
  if (!viewOwner()) return
  try {
    rememberOwned(localStorage as KeyValueStore, key)
  } catch {}
}
