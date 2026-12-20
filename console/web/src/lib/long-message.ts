const LONG_CHARS = 600
const LONG_LINES = 14

export function longMessageLength(text: string) {
  let chars = 0
  let lines = 1
  for (const char of text.trim()) {
    chars++
    if (char === '\n') lines++
  }
  return chars > LONG_CHARS || lines > LONG_LINES ? chars : null
}

export const COLLAPSED_LINES = 12

const BLOCKS = 'p, li, h1, h2, h3, h4, h5, h6, hr, pre, blockquote, table'

export interface LineBox {
  top: number
  bottom: number
  lineHeight: number
  text: boolean
}

export function cutHeight(boxes: readonly LineBox[], limit: number) {
  let cut = 0
  for (const box of boxes) {
    if (box.bottom <= limit) cut = Math.max(cut, box.bottom)
    else if (box.text && box.top < limit && box.lineHeight > 0) {
      const lines = Math.floor((limit - box.top) / box.lineHeight)
      if (lines > 0) cut = Math.max(cut, box.top + lines * box.lineHeight)
    }
  }
  return cut > 0 ? cut : limit
}

export function clippedHeight(body: HTMLElement, lines: number) {
  const style = getComputedStyle(body)
  const lineHeight = Number.parseFloat(style.lineHeight) || 24
  const padding = Number.parseFloat(style.paddingTop) || 0
  const origin = body.getBoundingClientRect().top + padding
  const limit = lines * lineHeight
  const boxes: LineBox[] = []
  for (const element of body.querySelectorAll<HTMLElement>(BLOCKS)) {
    const rect = element.getBoundingClientRect()
    if (rect.top - origin >= limit) break
    const own = getComputedStyle(element)
    boxes.push({
      top: rect.top - origin + (Number.parseFloat(own.paddingTop) || 0),
      bottom: rect.bottom - origin,
      lineHeight: Number.parseFloat(own.lineHeight) || lineHeight,
      text: !['HR', 'PRE', 'TABLE'].includes(element.tagName) && !element.querySelector(BLOCKS),
    })
  }
  return Math.ceil(cutHeight(boxes, limit) + padding)
}
