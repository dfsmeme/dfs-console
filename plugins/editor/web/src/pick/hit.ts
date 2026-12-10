const INVISIBLE_OPACITY = 0.02
const PAINTED_TAGS = new Set(['IMG', 'VIDEO', 'CANVAS', 'IFRAME', 'PICTURE'])
const SVG_CONTAINERS = new Set(['svg', 'g', 'defs', 'clipPath', 'mask', 'symbol'])

export function colorAlpha(color: string) {
  const value = color.trim().toLowerCase()
  if (!value || value === 'transparent') return 0
  const match = value.match(/^rgba?\(([^)]*)\)$/)
  if (!match) return 1
  const parts = (match[1] ?? '').split(/[\s,/]+/).filter(Boolean)
  if (parts.length < 4) return 1
  const alpha = parts[3] ?? '1'
  return alpha.endsWith('%') ? Number.parseFloat(alpha) / 100 : Number.parseFloat(alpha)
}

export function isShown(element: Element, root: Element) {
  let opacity = 1
  for (let current: Element | null = element; current && current !== root; current = current.parentElement) {
    const style = getComputedStyle(current)
    if (style.display === 'none') return false
    opacity *= Number.parseFloat(style.opacity || '1')
    if (opacity < INVISIBLE_OPACITY) return false
  }
  return getComputedStyle(element).visibility !== 'hidden'
}

function textCovers(element: Element, x: number, y: number) {
  for (const node of element.childNodes) {
    if (node.nodeType !== Node.TEXT_NODE || !node.textContent?.trim()) continue
    const range = document.createRange()
    range.selectNodeContents(node)
    for (const rect of range.getClientRects()) {
      if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) return true
    }
  }
  return false
}

export function paintsAt(element: Element, x: number, y: number) {
  if (PAINTED_TAGS.has(element.tagName)) return true
  if (element instanceof SVGElement) return !SVG_CONTAINERS.has(element.tagName)
  const style = getComputedStyle(element)
  if (colorAlpha(style.backgroundColor) > INVISIBLE_OPACITY || style.backgroundImage !== 'none') return true
  return textCovers(element, x, y)
}

export function paintedElementAt(x: number, y: number, root: Element, ignore: Element | null = null): Element | null {
  let fallback: Element | null = null
  for (const element of document.elementsFromPoint(x, y)) {
    if (element === root || !root.contains(element) || ignore?.contains(element)) continue
    if (!isShown(element, root)) continue
    fallback ??= element
    if (paintsAt(element, x, y)) return element
  }
  return fallback
}
