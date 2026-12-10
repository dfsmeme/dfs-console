import type { PickComponent, SourceLocation } from '@dfs/contracts'
import { copyOf } from '@dfs/contracts'
import * as Remotion from 'remotion'
import { type JsxSource, sourceOf } from '@/pick/sources'
import { SequenceContext } from '@/remotion/internals'
import { layersCopy } from '../copy/pick/layers'
import { type Fiber, fiberOf, findInSubtree, hostElements, isHostFiber, ownerOf } from './fiber'

export interface PickLayer {
  fiber: Fiber
  kind: 'element' | 'component'
  name: string
  label: string | null
  at: JsxSource | null
}

export interface Box {
  x: number
  y: number
  width: number
  height: number
}

export interface RegistrationCandidates {
  own: string | null
  media: { src: string; parent: string | null } | null
  ancestors: string[]
}

const OWNER_LIMIT = 64
const OWN_DEPTH_LIMIT = 40
const TEXT_LIMIT = 200
const UNNAMED = (): string => copyOf(layersCopy).component
const SKIPPED_EXPORTS = new Set(['Internals'])

function isComponentValue(value: unknown) {
  return (typeof value === 'function' || (typeof value === 'object' && value !== null)) && value !== null
}

function remotionComponentNames() {
  const names = new Map<unknown, string>()
  for (const [name, value] of Object.entries(Remotion)) {
    if (!/^[A-Z]/.test(name) || SKIPPED_EXPORTS.has(name) || !isComponentValue(value)) continue
    if (!names.has(value)) names.set(value, name)
    for (const [member, inner] of Object.entries(value as object)) {
      if (/^[A-Z]/.test(member) && isComponentValue(inner) && !names.has(inner)) names.set(inner, `${name}.${member}`)
    }
  }
  return names
}

const REMOTION_NAMES = remotionComponentNames()

function text(value: unknown) {
  return typeof value === 'string' && value ? value : null
}

function typeName(type: unknown, depth = 0): string | null {
  if (depth > 4) return null
  if (typeof type === 'function') {
    const fn = type as { displayName?: unknown; name?: unknown }
    return text(fn.displayName) ?? text(fn.name)
  }
  if (type && typeof type === 'object') {
    const object = type as { displayName?: unknown; render?: unknown; type?: unknown; _context?: unknown }
    const own = text(object.displayName)
    if (own) return own
    if (object._context !== undefined) return `${typeName(object._context, depth + 1) ?? 'Context'}.Provider`
    return typeName(object.render, depth + 1) ?? typeName(object.type, depth + 1)
  }
  return null
}

export function componentName(fiber: Pick<Fiber, 'type' | 'elementType'>): string {
  if (typeof fiber.type === 'string') return `<${fiber.type}>`
  for (const type of [fiber.elementType, fiber.type]) {
    const known = REMOTION_NAMES.get(type)
    if (known) return known
  }
  return typeName(fiber.type) ?? typeName(fiber.elementType) ?? UNNAMED()
}

function isComposition(fiber: Fiber, composition: unknown) {
  return (
    composition !== null &&
    composition !== undefined &&
    (fiber.elementType === composition || fiber.type === composition)
  )
}

function compositionLayer(wrapper: Fiber, inner: Fiber | null): PickLayer {
  const rendered = inner && !isHostFiber(inner) && ownerOf(inner) === wrapper ? inner : wrapper
  return { fiber: rendered, kind: 'component', name: componentName(rendered), label: null, at: null }
}

export function layerLabel(fiber: Pick<Fiber, 'type' | 'memoizedProps'>): string | null {
  if (typeof fiber.type === 'string') return null
  const name = (fiber.memoizedProps as { name?: unknown } | null)?.name
  return typeof name === 'string' && name.trim() ? name.trim() : null
}

export function layersFrom(start: Fiber | null, composition: unknown): PickLayer[] {
  const layers: PickLayer[] = []
  let previous: Fiber | null = null
  for (let fiber = start; fiber; previous = fiber, fiber = fiber.return) {
    const at = sourceOf(fiber.memoizedProps)
    if (at) {
      layers.push({
        fiber,
        kind: typeof fiber.type === 'string' ? 'element' : 'component',
        name: componentName(fiber),
        label: layerLabel(fiber),
        at,
      })
      continue
    }
    if (isComposition(fiber, composition)) {
      layers.push(compositionLayer(fiber, previous))
      break
    }
  }
  return layers
}

export function sourceChain(layers: readonly PickLayer[], index: number): JsxSource[] {
  return layers.slice(index).flatMap((layer) => (layer.at ? [layer.at] : []))
}

export function layersAt(element: Element, composition: unknown) {
  return layersFrom(fiberOf(element), composition)
}

export function unionBox(boxes: readonly Box[]): Box | null {
  const shown = boxes.filter((box) => box.width > 0 || box.height > 0)
  if (!shown.length) return null
  const left = Math.min(...shown.map((box) => box.x))
  const top = Math.min(...shown.map((box) => box.y))
  const right = Math.max(...shown.map((box) => box.x + box.width))
  const bottom = Math.max(...shown.map((box) => box.y + box.height))
  return { x: left, y: top, width: right - left, height: bottom - top }
}

export function layerBox(layer: PickLayer): Box | null {
  return unionBox(
    hostElements(layer.fiber).map((element) => {
      const rect = element.getBoundingClientRect()
      return { x: rect.left, y: rect.top, width: rect.width, height: rect.height }
    }),
  )
}

export function layerText(layer: PickLayer): string | null {
  const joined = hostElements(layer.fiber)
    .map((element) => element.textContent ?? '')
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!joined) return null
  return joined.length > TEXT_LIMIT ? `${joined.slice(0, TEXT_LIMIT)}…` : joined
}

export type Locate = (source: JsxSource) => SourceLocation

export function relativeLocation(source: JsxSource, roots: readonly string[]): SourceLocation {
  const root = roots.find((candidate) => candidate && source.fileName.startsWith(`${candidate.replace(/\/+$/, '')}/`))
  const file = root ? source.fileName.slice(root.replace(/\/+$/, '').length + 1) : source.fileName
  return { file, line: Math.max(1, source.lineNumber), column: Math.max(1, source.columnNumber) }
}

function firstOwned(owner: Fiber) {
  const found = findInSubtree(
    owner,
    (candidate) => ownerOf(candidate) === owner && sourceOf(candidate.memoizedProps) !== null,
  )
  return found ? sourceOf(found.memoizedProps) : null
}

export function ownerComponents(fiber: Fiber, locate: Locate): PickComponent[] {
  const components: PickComponent[] = []
  let current: Fiber | null = fiber
  for (let step = 0; current && step < OWNER_LIMIT; step++) {
    const owner = ownerOf(current)
    if (!owner) break
    const used = sourceOf(owner.memoizedProps)
    const returns = firstOwned(owner)
    components.push({
      name: componentName(owner),
      at: used ? locate(used) : null,
      returns: returns ? locate(returns) : null,
    })
    if (!used) break
    current = owner
  }
  return components
}

export function sequenceIdOf(fiber: Fiber): string | null {
  const type = fiber.type as { _context?: unknown } | null
  const provider =
    fiber.type === SequenceContext || fiber.type === SequenceContext.Provider || type?._context === SequenceContext
  if (!provider) return null
  const value = (fiber.memoizedProps as { value?: { id?: unknown } } | null)?.value
  return typeof value?.id === 'string' ? value.id : null
}

export function ownSequenceId(fiber: Fiber) {
  if (isHostFiber(fiber)) return null
  let current = fiber.child
  for (let depth = 0; current && depth < OWN_DEPTH_LIMIT; depth++) {
    const id = sequenceIdOf(current)
    if (id) return id
    if (isHostFiber(current) || current.sibling || sourceOf(current.memoizedProps)) return null
    current = current.child
  }
  return null
}

export function registrationsOf(fiber: Fiber): RegistrationCandidates {
  const ancestors: string[] = []
  for (let current = fiber.return; current; current = current.return) {
    const id = sequenceIdOf(current)
    if (id) ancestors.push(id)
  }
  const src = (fiber.memoizedProps as { src?: unknown } | null)?.src
  return {
    own: ownSequenceId(fiber),
    media: typeof src === 'string' && src ? { src, parent: ancestors[0] ?? null } : null,
    ancestors,
  }
}
