import type { PickComponent, PickComposition, SourceLocation } from '@dfs/contracts'
import { copyOf } from '@dfs/contracts'
import type { Box } from '@/pick/layers'
import { clipToComposition, NO_TARGET, type SelectedLayer } from '@/pick/selection'
import { ELEMENT_REF_LIMIT, type ElementRef } from '../../../shared/api'
import { framePickCopy } from '../copy/hyperframes/frame-pick'

export interface FrameRect {
  x: number
  y: number
  width: number
  height: number
}

export interface FrameElement {
  tag: string
  id: string | null
  cls: string | null
  name: string | null
  composition: string | null
  host: boolean
  file: string | null
  selector: string | null
  before: number
  index: number
  rect: FrameRect
  text: string
}

export interface FramePickReply {
  root: FrameRect
  chain: FrameElement[]
}

const TEXT_LIMIT = 200
const NAME_LIMIT = 80
const SHORT_LIMIT = 2000

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function text(value: unknown, limit = SHORT_LIMIT) {
  return typeof value === 'string' && value ? value.slice(0, limit) : null
}

function count(value: unknown) {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : 0
}

function rectOf(value: unknown): FrameRect | null {
  if (!isRecord(value)) return null
  const [x, y, width, height] = [value.x, value.y, value.width, value.height].map(Number)
  if (![x, y, width, height].every(Number.isFinite)) return null
  return { x: x as number, y: y as number, width: Math.max(0, width as number), height: Math.max(0, height as number) }
}

export function parsePickReply(data: Record<string, unknown>): FramePickReply | null {
  const root = rectOf(data.root)
  if (!root || !Array.isArray(data.chain)) return null
  const chain: FrameElement[] = []
  for (const entry of data.chain.slice(0, ELEMENT_REF_LIMIT)) {
    const rect = isRecord(entry) ? rectOf(entry.rect) : null
    const tag = isRecord(entry) ? text(entry.tag, 40) : null
    if (!isRecord(entry) || !rect || !tag) break
    chain.push({
      tag: tag.toLowerCase(),
      id: text(entry.id),
      cls: text(entry.cls),
      name: text(entry.name, NAME_LIMIT),
      composition: text(entry.composition),
      host: entry.host === true,
      file: text(entry.file),
      selector: text(entry.selector),
      before: count(entry.before),
      index: count(entry.index),
      rect,
      text: text(entry.text, TEXT_LIMIT) ?? '',
    })
  }
  return { root, chain }
}

export function elementName(element: Pick<FrameElement, 'tag' | 'id' | 'cls' | 'composition'>) {
  const suffix = element.id ? `#${element.id}` : element.cls ? `.${element.cls}` : ''
  const name = `<${element.tag}${suffix}>`
  const shown =
    element.composition && !element.id ? copyOf(framePickCopy).nameComposition(name, element.composition) : name
  return shown.length > NAME_LIMIT ? `${shown.slice(0, NAME_LIMIT - 1)}…` : shown
}

function fileOf(chain: readonly FrameElement[], index: number) {
  const element = chain[index] as FrameElement
  return element.host ? (chain[index + 1]?.file ?? null) : element.file
}

export function elementRefs(chain: readonly FrameElement[]): ElementRef[] {
  return chain.map((element, index) => {
    const anchor = chain.findIndex((outer, at) => at > index && outer.selector !== null)
    const path =
      anchor > index
        ? chain
            .slice(index, anchor)
            .map((step) => step.index)
            .reverse()
        : []
    return {
      file: fileOf(chain, index),
      tag: element.tag,
      selector: element.selector,
      before: element.before,
      anchor: anchor > index ? anchor : null,
      path,
    }
  })
}

export function toCompositionBox(rect: FrameRect, root: FrameRect, composition: PickComposition): Box | null {
  const scale = root.width > 0 ? composition.width / root.width : 1
  return clipToComposition(
    {
      x: (rect.x - root.x) * scale,
      y: (rect.y - root.y) * scale,
      width: rect.width * scale,
      height: rect.height * scale,
    },
    composition,
  )
}

export function frameLayers(
  reply: FramePickReply,
  at: readonly (SourceLocation | null)[],
  composition: PickComposition,
): SelectedLayer[] {
  const { chain, root } = reply
  return chain.map((element, index) => {
    const components: PickComponent[] = chain.flatMap((outer, position) =>
      position > index && outer.composition
        ? [{ name: copyOf(framePickCopy).composition(outer.composition), at: at[position] ?? null, returns: null }]
        : [],
    )
    return {
      kind: 'element',
      name: elementName(element),
      label: element.name,
      at: at[index] ?? null,
      box: toCompositionBox(element.rect, root, composition),
      text: element.text || null,
      components,
      target: NO_TARGET,
    }
  })
}
