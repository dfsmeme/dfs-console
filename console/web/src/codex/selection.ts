import { copyOf } from '@dfs/contracts'
import type { PanelData, PanelView } from '../../../shared/codex-panel'
import { codexSelectionText } from '../agent-text/codex-selection'
import { codexPageCopy } from '../copy/codex/page'
import type { ContextBlock } from './host'

export type Selected =
  | { kind: 'panel'; id: string; name: string; number: number; version: number }
  | { kind: 'layer'; id: string; name: string; start: number; end: number; revision: string }
  | { kind: 'moment'; id: string; at: number; revision: string }
  | { kind: 'asset'; id: string; name: string; start: number | null; end: number | null }
  | { kind: 'render'; id: string; name: string }

export const SELECTION_LIMIT = 12
const NAME_LIMIT = 60

export const keyOf = (item: Pick<Selected, 'kind' | 'id'>) => `${item.kind}:${item.id}`

export function oneLine(name: string) {
  const text = name.replace(/[\s\p{Cc}]+/gu, ' ').trim()
  return text.length > NAME_LIMIT ? `${text.slice(0, NAME_LIMIT)}…` : text
}

export function toggled(items: readonly Selected[], item: Selected): Selected[] {
  const rest = items.filter((other) => keyOf(other) !== keyOf(item))
  if (rest.length < items.length) return rest
  return [...rest, item].slice(-SELECTION_LIMIT)
}

export function replaced(items: readonly Selected[], item: Selected): Selected[] {
  return items.map((other) => (keyOf(other) === keyOf(item) ? item : other))
}

export function refreshed(items: readonly Selected[], view: PanelView, data: PanelData['data']): Selected[] {
  if (!data) return [...items]
  if (view === 'storyboard' && 'panels' in data)
    return items.flatMap((item): Selected[] => {
      if (item.kind !== 'panel') return [item]
      const at = data.panels.findIndex(({ id }) => id === item.id)
      const panel = data.panels[at]
      return panel ? [{ ...item, name: panel.name, number: at + 1, version: panel.version }] : []
    })
  if (view === 'timeline' && 'layers' in data) {
    const { revision } = data
    if (!revision) return items.filter((item) => item.kind !== 'layer' && item.kind !== 'moment')
    return items.flatMap((item): Selected[] => {
      if (item.kind === 'moment') return [{ ...item, revision }]
      if (item.kind !== 'layer') return [item]
      const layer = data.layers.find(({ id }) => id === item.id)
      if (!layer) return []
      const end = Math.round((layer.start + layer.duration) * 1000) / 1000
      return [{ ...item, name: layer.name, start: layer.start, end, revision }]
    })
  }
  return [...items]
}

function lineOf(item: Selected) {
  const text = copyOf(codexSelectionText)
  switch (item.kind) {
    case 'panel':
      return text.panel(item.id, item.version, oneLine(item.name))
    case 'layer':
      return text.layer(item.id, item.revision, item.start, item.end, oneLine(item.name))
    case 'moment':
      return text.moment(item.at, item.revision)
    case 'asset':
      return (
        text.asset(item.id, oneLine(item.name)) +
        (item.start !== null && item.end !== null ? text.segment(item.start, item.end) : '')
      )
    default:
      return text.render(item.id, oneLine(item.name))
  }
}

export function labelOf(item: Selected) {
  const copy = copyOf(codexPageCopy).selection
  if (item.kind === 'panel') return copy.panel(item.number, oneLine(item.name))
  if (item.kind === 'layer') return copy.layer(oneLine(item.name) || item.id)
  if (item.kind === 'moment') return copy.moment(item.at.toFixed(1))
  return oneLine(item.name)
}

export function contextOf(project: { id: string; name: string }, items: readonly Selected[]): ContextBlock[] {
  const [first] = items
  if (!first) return []
  const text = copyOf(codexSelectionText)
  const title = items.length === 1 ? labelOf(first) : copyOf(codexPageCopy).selection.several(items.length)
  return [
    {
      type: 'text',
      text: [text.intro, text.project(project.id, oneLine(project.name)), ...items.map(lineOf)].join('\n'),
      _meta: { 'openai/group': { title: `DFS · ${title}` }, 'openai/title': title },
    },
  ]
}
