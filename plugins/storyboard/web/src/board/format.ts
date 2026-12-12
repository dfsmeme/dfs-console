import type { StoryboardAuthor } from '@dfs/contracts'
import { ambientLanguage, bothOf, copyOf, formatDateTime, type LocalizedText } from '@dfs/contracts'
import type { PanelView, StoryboardState } from '../../../shared/api'
import { formatCopy } from '../copy/board/format'

export function voiceOf(panel: Pick<PanelView, 'lines'>) {
  return panel.lines.map((line) => line.text).join('\n')
}

export function linesOfText(text: string) {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
}

export function fileName(path: string) {
  return path.split('/').at(-1) || path
}

export function materialName(material: PanelView['materials'][number]) {
  return material.what || material.state?.label || material.id
}

export function titleAt(panel: Pick<PanelView, 'name'>, at: number) {
  return panel.name ? `${at + 1} ${panel.name}` : copyOf(formatCopy).panel(at + 1)
}

export function panelTitle(panels: readonly Pick<PanelView, 'id' | 'name'>[], id: string) {
  const at = panels.findIndex((panel) => panel.id === id)
  if (at < 0) return id
  return titleAt(panels[at] as Pick<PanelView, 'name'>, at)
}

export const AUTHOR: Record<StoryboardAuthor, LocalizedText> = {
  owner: bothOf(formatCopy, 'owner'),
  agent: bothOf(formatCopy, 'agent'),
}

export function clock(at: number, now = Date.now()) {
  if (!at) return ''
  const date = new Date(at)
  const time = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
  if (new Date(now).toDateString() === date.toDateString()) return time
  if (ambientLanguage() === 'en') return `${formatDateTime(date, 'en', { month: 'short', day: 'numeric' })} ${time}`
  return `${date.getMonth() + 1} \u6708 ${date.getDate()} \u65e5 ${time}`
}

export interface FoundPanel {
  panel: PanelView
  at: number
}

export function findPanel(panels: readonly PanelView[], id: string): FoundPanel | null {
  const at = panels.findIndex((panel) => panel.id === id)
  return at >= 0 ? { panel: panels[at] as PanelView, at } : null
}

export function neighbour(panels: readonly Pick<PanelView, 'id'>[], id: string, step: 1 | -1) {
  const at = panels.findIndex((panel) => panel.id === id)
  return at < 0 ? null : (panels[at + step]?.id ?? null)
}

export interface MissingItem {
  key: string
  panels: PanelView[]
  what: string
  name: string
  gone: boolean
  target: { kind: 'material'; id: string } | { kind: 'ref'; ref: string }
}

export function missingItems(state: Pick<StoryboardState, 'panels'>): MissingItem[] {
  const items = new Map<string, MissingItem>()
  const add = (key: string, panel: PanelView, item: Omit<MissingItem, 'key' | 'panels'>) => {
    const found = items.get(key)
    if (found) {
      if (!found.panels.includes(panel)) found.panels.push(panel)
    } else items.set(key, { key, panels: [panel], ...item })
  }
  for (const panel of state.panels) {
    for (const material of panel.materials)
      if (material.ref === null)
        add(`material:${material.id}`, panel, {
          what: material.what,
          name: material.what || material.id,
          gone: false,
          target: { kind: 'material', id: material.id },
        })
    for (const ref of panel.materials.flatMap((item) => item.state ?? []))
      if (ref.missing)
        add(`ref:${ref.ref}`, panel, {
          what: ref.missing,
          name: ref.label,
          gone: true,
          target: { kind: 'ref', ref: ref.ref },
        })
  }
  return [...items.values()]
}

export function missingOf(panel: PanelView): MissingItem[] {
  return missingItems({ panels: [panel] })
}

export function missingIn(items: readonly MissingItem[], panel: string | null): MissingItem[] {
  return panel === null ? [...items] : items.filter((item) => item.panels.some((found) => found.id === panel))
}
