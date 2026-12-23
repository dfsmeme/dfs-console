import { STYLE_SECTION_LIMIT, type StyleBrief, type StyleLayer } from '@dfs/contracts'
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

export function stylesMatching(styles: readonly StyleBrief[], query: string) {
  const words = query.normalize('NFKC').toLocaleLowerCase().split(/\s+/).filter(Boolean)
  return styles.filter((style) => {
    const text = `${style.name}\n${style.look}`.normalize('NFKC').toLocaleLowerCase()
    return !style.brand && words.every((word) => text.includes(word))
  })
}
