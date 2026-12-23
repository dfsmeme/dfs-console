import { ICONS, type IconName } from './icons.ts'

export type Child = Node | string | null | false | undefined
type Handler = 'onclick' | 'onsubmit' | 'onchange' | 'oninput' | 'onkeydown' | 'onclose' | 'oncancel'
type Props = Record<string, string | boolean | ((event: Event) => void) | undefined>

const HANDLERS: Handler[] = ['onclick', 'onsubmit', 'onchange', 'oninput', 'onkeydown', 'onclose', 'oncancel']
const LIVE_ATTRIBUTES = new Set(['value', 'open'])

export function h(tag: string, props: Props = {}, ...children: Child[]) {
  const element = document.createElement(tag)
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === false) continue
    if (typeof value === 'function') element[key as Handler] = value
    else element.setAttribute(key, value === true ? '' : value)
  }
  element.append(...children.filter((child): child is Node | string => Boolean(child)))
  return element
}

export function icon(name: IconName, className?: string) {
  const holder = document.createElement('span')
  holder.innerHTML = ICONS[name]
  const svg = holder.firstElementChild as SVGElement
  if (className) svg.setAttribute('class', className)
  return svg
}

function keyOf(node: Node) {
  return node instanceof HTMLElement ? node.dataset.key : undefined
}

function patchNode(from: ChildNode, to: ChildNode) {
  if (from instanceof HTMLElement && to instanceof HTMLElement) {
    for (const { name } of [...from.attributes])
      if (!to.hasAttribute(name) && !LIVE_ATTRIBUTES.has(name)) from.removeAttribute(name)
    for (const { name, value } of to.attributes)
      if (!LIVE_ATTRIBUTES.has(name) && from.getAttribute(name) !== value) from.setAttribute(name, value)
    for (const name of HANDLERS) from[name] = to[name] as null
    patchChildren(from, to)
  } else if (!from.isEqualNode(to)) from.replaceWith(to)
}

export function patchChildren(from: HTMLElement, to: ParentNode) {
  const next = [...to.childNodes]
  const keys = new Set(next.map(keyOf))
  for (const child of [...from.childNodes]) {
    const key = keyOf(child)
    if (key && !keys.has(key)) child.remove()
  }
  next.forEach((child, index) => {
    const key = keyOf(child)
    const current = from.childNodes[index] ?? null
    const match = [...from.childNodes]
      .slice(index)
      .find((node) => keyOf(node) === key && node.nodeName === child.nodeName)
    if (!match || (!key && match !== current)) from.insertBefore(child, current)
    else {
      if (match !== current) from.insertBefore(match, current)
      patchNode(match, child)
    }
  })
  while (from.childNodes.length > next.length) from.lastChild?.remove()
}
