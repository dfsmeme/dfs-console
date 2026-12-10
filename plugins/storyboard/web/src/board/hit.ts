import { copyOf } from '@dfs/contracts'
import { hitCopy } from '../copy/board/hit'
import type { PickedSpot } from './comments'

export const NODE_SELECTOR = '[data-dfs-n]'

export interface TextUnit {
  node: number
  child: number | null
  text: string
}

export interface Hit {
  spot: PickedSpot
  element: Element
  textElement: Element | null
  unit: TextUnit | null
  image: { node: number; element: Element } | null
  caption: boolean
}

export function nodeIndex(element: Element) {
  const value = element.getAttribute('data-dfs-n')
  return value === null ? null : Number(value)
}

const isBreak = (node: Node) => node.nodeName.toLowerCase() === 'br'
const isText = (node: Node): node is Text => node.nodeType === 3

export function textOf(nodes: Iterable<Node>) {
  let text = ''
  for (const node of nodes) text += isText(node) ? node.data : isBreak(node) ? '\n' : ''
  return text
    .replace(/[ \t\r\f\n]*\n[ \t\r\f]*/g, '\n')
    .replace(/[ \t\r\f]+/g, ' ')
    .trim()
}

export function textUnitOf(element: Element, caret: Node | null = null): { unit: TextUnit; element: Element } | null {
  const node = nodeIndex(element)
  if (node === null) return null
  const children = [...element.childNodes]
  const text = textOf(children)
  if (text && children.every((child) => isText(child) || isBreak(child)))
    return { unit: { node, child: null, text }, element }
  const at = caret
    ? children.indexOf(caret as ChildNode)
    : children.findIndex((child) => isText(child) && child.data.trim())
  const child = children[at]
  if (child && isText(child) && child.data.trim())
    return { unit: { node, child: at, text: child.data.trim() }, element }
  for (const inner of element.querySelectorAll(NODE_SELECTOR)) {
    const found = textUnitOf(inner)
    if (found) return found
  }
  return null
}

function isPicture(element: Element, view: Window) {
  const tag = element.tagName.toLowerCase()
  return tag === 'img' || tag === 'image' || view.getComputedStyle(element).backgroundImage.includes('url(')
}

export function pictureOf(element: Element, view: Window) {
  for (const candidate of [element, ...element.querySelectorAll(NODE_SELECTOR)]) {
    const node = nodeIndex(candidate)
    if (node !== null && isPicture(candidate, view)) return { node, element: candidate }
  }
  return null
}

function openTag(element: Element) {
  const tag = element.tagName.toLowerCase()
  const name = element.getAttribute('data-name')
  const className = element.getAttribute('class')
  return `<${tag}${className ? ` class="${className.slice(0, 40)}"` : ''}${name ? ` data-name="${name.slice(0, 40)}"` : ''}>`
}

function clipped(text: string, limit: number) {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length > limit ? `${flat.slice(0, limit)}…` : flat
}

export function spotName(element: Element, picture: boolean) {
  const name = element.getAttribute('data-name')
  if (name) return clipped(name, 40)
  if (element.hasAttribute('data-caption')) return copyOf(hitCopy).caption
  const text = clipped(element.textContent ?? '', 16)
  if (text) return copyOf(hitCopy).quoted(text)
  return picture ? copyOf(hitCopy).image : copyOf(hitCopy).area
}

export function hitAt(frame: Document, x: number, y: number): Hit | null {
  const view = frame.defaultView
  const deepest = frame.elementFromPoint(x, y)?.closest(NODE_SELECTOR) ?? null
  if (!view || !deepest) return null
  const element = deepest.closest('[data-caption]') ?? deepest.closest('[data-name]') ?? deepest
  const caption = element.hasAttribute('data-caption')
  const caret = caretNode(frame, x, y)
  const found = caption ? null : (textUnitOf(deepest, caret) ?? textUnitOf(element))
  const picture = pictureOf(deepest, view) ?? pictureOf(element, view)
  const box = element.getBoundingClientRect()
  return {
    spot: {
      node: nodeIndex(element),
      name: spotName(element, picture !== null),
      text: clipped(element.textContent ?? '', 80),
      tag: openTag(element),
      box: { x: box.x, y: box.y, width: box.width, height: box.height },
    },
    element,
    textElement: found?.element ?? null,
    unit: found?.unit ?? null,
    image: picture,
    caption,
  }
}

interface CaretDocument {
  caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node } | null
  caretRangeFromPoint?: (x: number, y: number) => Range | null
}

function caretNode(frame: Document, x: number, y: number): Node | null {
  const document = frame as unknown as CaretDocument
  return (
    document.caretPositionFromPoint?.call(frame, x, y)?.offsetNode ??
    document.caretRangeFromPoint?.call(frame, x, y)?.startContainer ??
    null
  )
}
