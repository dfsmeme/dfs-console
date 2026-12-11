import type { PickComponent, PickComposition, PickInfo, SourceLocation } from '@dfs/contracts'
import { COMPOSE_TITLE_LIMIT, copyOf, PICK_COMPONENT_LIMIT } from '@dfs/contracts'
import type { ComposeParams } from '@/lib/host'
import { clipText } from '@/lib/text'
import { type Moment, momentLines } from '@/timeline/panels'
import { selectionCopy } from '../copy/pick/selection'
import type { Box } from './layers'
import type { JsxSource } from './sources'

export interface PickKeys {
  inner: readonly string[]
  outer: readonly string[]
}

export interface PickTarget {
  frame: number
  sources: readonly JsxSource[]
  src: string | null
  keys: PickKeys
}

export interface SelectedLayer {
  kind: 'element' | 'component'
  name: string
  label: string | null
  at: SourceLocation | null
  box: Box | null
  text: string | null
  components: PickComponent[]
  target: Omit<PickTarget, 'frame'>
}

export interface FrameRect {
  left: number
  top: number
  width: number
  height: number
}

export const NO_TARGET: SelectedLayer['target'] = { sources: [], src: null, keys: { inner: [], outer: [] } }

export const POPOVER_WIDTH = 300
export const POPOVER_GAP = 12
export const POPOVER_MARGIN = 8
export const DOCK_BELOW_WIDTH = 520

export function toComposition(box: Box, frame: FrameRect, compositionWidth: number): Box {
  const scale = frame.width / compositionWidth
  return {
    x: (box.x - frame.left) / scale,
    y: (box.y - frame.top) / scale,
    width: box.width / scale,
    height: box.height / scale,
  }
}

export function clipToComposition(box: Box, composition: { width: number; height: number }): Box | null {
  const left = Math.max(0, box.x)
  const top = Math.max(0, box.y)
  const right = Math.min(composition.width, box.x + box.width)
  const bottom = Math.min(composition.height, box.y + box.height)
  if (right <= left || bottom <= top) return null
  return { x: left, y: top, width: right - left, height: bottom - top }
}

export function toStage(box: Box, frame: FrameRect, compositionWidth: number): Box {
  const scale = frame.width / compositionWidth
  return {
    x: frame.left + box.x * scale,
    y: frame.top + box.y * scale,
    width: box.width * scale,
    height: box.height * scale,
  }
}

export type Placement = { kind: 'panel' } | { kind: 'beside'; left: number; top: number }

export const BOX_LABEL_HEIGHT = 18
const TITLE_TEXT_CHARS = 12

export function labelAbove(box: Box) {
  return box.y >= BOX_LABEL_HEIGHT + 2
}

const HINT_CLEARANCE = 4

export function coversHint(
  label: { left: number; top: number; right: number; bottom: number } | null,
  hint: { left: number; top: number; right: number; bottom: number } | null,
) {
  if (!label || !hint) return false
  return (
    label.left < hint.right + HINT_CLEARANCE &&
    hint.left < label.right + HINT_CLEARANCE &&
    label.top < hint.bottom + HINT_CLEARANCE &&
    hint.top < label.bottom + HINT_CLEARANCE
  )
}

export function shownName(layer: Pick<SelectedLayer, 'name' | 'label'>) {
  return layer.label ?? layer.name
}

export function pickName(layer: Pick<SelectedLayer, 'name' | 'label' | 'text'>) {
  const text = layer.text ? copyOf(selectionCopy).quoted(clipText(layer.text, TITLE_TEXT_CHARS)) : ''
  return `${shownName(layer)}${text}`
}

export function pickTitle(layer: Pick<SelectedLayer, 'name' | 'label' | 'text'>) {
  return copyOf(selectionCopy).picked(pickName(layer), '')
}

export function pickHandoff(
  layer: Pick<SelectedLayer, 'name' | 'label' | 'text'>,
  request: string,
  pick: PickInfo,
  image: { data: string; mimeType: 'image/jpeg' } | null,
  moment: Moment | null = null,
): ComposeParams {
  const title = clipText(`${pickTitle(layer)}${moment?.short ? ` · ${moment.short}` : ''}`, COMPOSE_TITLE_LIMIT)
  const text = moment ? [title, ...momentLines(moment)].join('\n') : title
  return { text, title, draft: request.trim(), images: image ? [image] : [], pick }
}

interface Spot {
  left: number
  top: number
}

export function popoverPlacement(
  stage: { width: number; height: number },
  box: Box,
  popover: { width: number; height: number },
): Placement {
  if (stage.width < DOCK_BELOW_WIDTH) return { kind: 'panel' }
  const maxLeft = stage.width - POPOVER_MARGIN - popover.width
  const maxTop = stage.height - POPOVER_MARGIN - popover.height
  const clampLeft = (left: number) => Math.min(maxLeft, Math.max(POPOVER_MARGIN, left))
  const clampTop = (top: number) => Math.min(maxTop, Math.max(POPOVER_MARGIN, top))
  const label = labelAbove(box) ? BOX_LABEL_HEIGHT : 0
  const candidates: Spot[] = [
    { left: clampLeft(box.x), top: box.y + box.height + POPOVER_GAP },
    { left: clampLeft(box.x), top: box.y - POPOVER_GAP - popover.height - label },
    { left: box.x + box.width + POPOVER_GAP, top: clampTop(box.y) },
    { left: box.x - POPOVER_GAP - popover.width, top: clampTop(box.y) },
  ]
  const fits = (spot: Spot) =>
    spot.left >= POPOVER_MARGIN && spot.top >= POPOVER_MARGIN && spot.left <= maxLeft && spot.top <= maxTop
  const free = candidates.find(fits)
  return free ? { kind: 'beside', ...free } : { kind: 'panel' }
}

export function floatingSpot(
  stage: { width: number; height: number },
  popover: { width: number; height: number },
): Placement {
  return {
    kind: 'beside',
    left: POPOVER_MARGIN,
    top: Math.max(POPOVER_MARGIN, stage.height - POPOVER_MARGIN - popover.height),
  }
}

function rounded(box: Box | null) {
  if (!box) return null
  return {
    x: Math.round(box.x),
    y: Math.round(box.y),
    width: Math.round(box.width),
    height: Math.round(box.height),
  }
}

export function buildPick(composition: PickComposition, frame: number, layer: SelectedLayer): PickInfo {
  return {
    composition,
    frame,
    target: { kind: layer.kind, name: layer.name, at: layer.at },
    components: layer.components.slice(0, PICK_COMPONENT_LIMIT),
    text: layer.text,
    box: rounded(layer.box),
  }
}

export function fileName(path: string) {
  return path.split('/').pop() || path
}

export function shortLocation(at: SourceLocation | null) {
  return at ? `${fileName(at.file)}:${at.line}` : copyOf(selectionCopy).component
}

export function layerDepthText(index: number, total: number) {
  if (total <= 1) return copyOf(selectionCopy).onlyOne
  if (index <= 0) return copyOf(selectionCopy).innermost
  if (index >= total - 1) return copyOf(selectionCopy).outermost
  return copyOf(selectionCopy).layerN(index + 1)
}
