import { STYLE_SECTION_LIMIT, type StyleLayer, styleSummaryText } from '@dfs/contracts'
import type { StyleView } from '../../../shared/api'

export function styleDraftOf(layers: readonly StyleLayer[], styles: Readonly<Record<string, StyleView>>): string {
  const parts = layers.flatMap((layer) => {
    if (layer.kind === 'notes') return [layer.notes.trim()]
    const style = styles[layer.styleId]
    if (layer.brand !== false || !style?.look) return []
    return [style.look.trim()]
  })
  return parts.filter(Boolean).join('\n\n').slice(0, STYLE_SECTION_LIMIT)
}

export function firstSentence(text: string, limit = 80) {
  const flat = text.replace(/\s+/g, ' ').trim()
  const end = flat.search(/[\u3002\uff01\uff1f!?]|\.(\s|$)/)
  const sentence = end >= 0 ? flat.slice(0, end + 1) : flat
  return sentence.length > limit ? `${sentence.slice(0, limit)}…` : sentence
}

const STOCK_OPENING =
  /^\u7167\u300c[^\u300d]*\u300d\u8fd9\u79cd\u98ce\u683c[^\uff1a:\u3002\uff01\uff1f!?]*[\uff1a:\u3002\uff01\uff1f!?]?\s*/

export function lookSummary(text: string, limit = 80) {
  return firstSentence(styleSummaryText(text).replace(/\s+/g, ' ').trim().replace(STOCK_OPENING, ''), limit)
}
