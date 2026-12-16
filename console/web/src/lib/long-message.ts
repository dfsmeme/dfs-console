const LONG_CHARS = 600
const LONG_LINES = 14

export function messageLength(text: string) {
  return Array.from(text.trim()).length
}

export function isLongMessage(text: string) {
  return messageLength(text) > LONG_CHARS || text.trim().split('\n').length > LONG_LINES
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
  const origin = body.getBoundingClientRect().top + (Number.parseFloat(style.paddingTop) || 0)
  const boxes = [...body.querySelectorAll<HTMLElement>(BLOCKS)].map((element) => {
    const rect = element.getBoundingClientRect()
    const own = getComputedStyle(element)
    return {
      top: rect.top - origin + (Number.parseFloat(own.paddingTop) || 0),
      bottom: rect.bottom - origin,
      lineHeight: Number.parseFloat(own.lineHeight) || lineHeight,
      text: !['HR', 'PRE', 'TABLE'].includes(element.tagName) && !element.querySelector(BLOCKS),
    }
  })
  return Math.ceil(cutHeight(boxes, lines * lineHeight) + (Number.parseFloat(style.paddingTop) || 0))
}
