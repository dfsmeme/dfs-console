import { textWidth } from './text-width'

export const SHORT_CELL_WIDTH = 16

export interface HastLike {
  type: string
  value?: string
  children?: readonly HastLike[]
}

export function hastText(node: HastLike | undefined): string {
  if (!node) return ''
  if (node.type === 'text') return node.value ?? ''
  return (node.children ?? []).map(hastText).join('')
}

export function isShortCell(text: string) {
  return textWidth(text.trim()) <= SHORT_CELL_WIDTH
}
