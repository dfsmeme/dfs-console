import { COMPOSE_REF_KINDS, type ComposeRef, copyOf, type EditLayer } from '@dfs/contracts'
import type { PageRef, PanelView, TimelineView } from '../../../shared/codex-panel'
import { codexSelectionText } from '../agent-text/codex-selection'
import { codexPageCopy } from '../copy/codex/page'
import type { ContextBlock } from './host'
import { endOf, lengthOf } from './tracks'

export type Selected =
  | { kind: 'panel' | 'shot'; id: string; name: string; number: number; version: number }
  | { kind: 'motion'; id: string; version: number }
  | { kind: 'asset' | 'style' | 'effect'; id: string; name: string; version: number | null }
  | { kind: 'layer'; id: string; name: string; start: number; end: number; revision: string; body: string }
  | { kind: 'moment'; id: string; at: number; revision: string }
  | { kind: 'render'; id: string; name: string }

export const SELECTION_LIMIT = 12
const NAME_LIMIT = 60

export const keyOf = (item: { kind: string; id: string }) => `${item.kind}:${item.id}`

export function oneLine(name: string) {
  const text = name.replace(/[\s\p{Cc}]+/gu, ' ').trim()
  return text.length > NAME_LIMIT ? `${text.slice(0, NAME_LIMIT)}…` : text
}

export function toggled(items: readonly Selected[], item: Selected): Selected[] {
  const rest = items.filter((other) => keyOf(other) !== keyOf(item))
  if (rest.length < items.length) return rest
  return [...rest, item].slice(-SELECTION_LIMIT)
}

function selectedOf({ kind, id, name, number = 0, version }: PageRef): Selected {
  if (kind === 'panel' || kind === 'shot') return { kind, id, name, number, version: version ?? 0 }
  if (kind === 'motion') return { kind, id, version: version ?? 0 }
  return { kind, id, name, version: version ?? null }
}

export function added(items: readonly Selected[], refs: readonly PageRef[]): Selected[] {
  const fresh = refs.map(selectedOf)
  const keys = new Set(fresh.map(keyOf))
  return [...items.filter((item) => !keys.has(keyOf(item))), ...fresh].slice(-SELECTION_LIMIT)
}

export function refsOf(items: readonly Selected[]): ComposeRef[] {
  return items.flatMap(({ kind, id }) => {
    const known = COMPOSE_REF_KINDS.find((one) => one === kind)
    return known ? [{ kind: known, id }] : []
  })
}

export function checked(items: readonly Selected[], asked: readonly ComposeRef[], refs: readonly PageRef[]) {
  const wanted = new Set(asked.map(keyOf))
  const found = new Map(refs.map((ref) => [keyOf(ref), selectedOf(ref)]))
  return items.flatMap((item): Selected[] => {
    if (!wanted.has(keyOf(item))) return [item]
    const now = found.get(keyOf(item))
    return now ? [now] : []
  })
}

export const layerItem = (layer: EditLayer, revision: string): Extract<Selected, { kind: 'layer' }> => ({
  kind: 'layer',
  id: layer.id,
  name: layer.name,
  start: layer.start,
  end: endOf(layer),
  revision,
  body: bodyOf(layer),
})

export const bodyOf = (layer: EditLayer) => {
  const body = 'src' in layer ? layer.src : layer.kind === 'text' ? layer.text : layer.name
  return `${layer.kind}:${body}`
}

function sameLayer(item: Extract<Selected, { kind: 'layer' }>, layer: EditLayer) {
  if (item.body.split(':')[0] !== layer.kind) return false
  return item.body === bodyOf(layer) || item.start === layer.start
}

export function refreshed(items: readonly Selected[], { revision, layers, video }: TimelineView): Selected[] {
  if (!revision) return items.filter((item) => item.kind !== 'layer' && item.kind !== 'moment')
  return items.flatMap((item): Selected[] => {
    if (item.kind === 'moment') return item.at <= lengthOf(layers, video) ? [{ ...item, revision }] : []
    if (item.kind !== 'layer') return [item]
    const layer = layers.find(({ id }) => id === item.id)
    return layer && sameLayer(item, layer) ? [layerItem(layer, revision)] : []
  })
}

function lineOf(item: Selected, named: boolean) {
  const text = copyOf(codexSelectionText)
  const name = named && 'name' in item && oneLine(item.name) ? text.named(oneLine(item.name)) : ''
  switch (item.kind) {
    case 'panel':
      return text.panel(item.id, item.version, text.ordinal(item.number), name)
    case 'layer':
      return text.layer(item.id, item.revision, item.start, item.end, name)
    case 'moment':
      return text.moment(item.at, item.revision)
    case 'shot':
      return text.shot(item.id, item.version, item.number)
    case 'motion':
      return text.motion(item.id, item.version)
    case 'asset':
      return text.asset(item.id, name)
    case 'style':
    case 'effect':
      return text[item.kind](item.id, item.version ?? 0, name)
    default:
      return text.render(item.id, name)
  }
}

export function labelOf(item: Selected) {
  const copy = copyOf(codexPageCopy).selection
  if (item.kind === 'panel') return copy.panel(item.number, oneLine(item.name))
  if (item.kind === 'shot') return copy.shot(item.number)
  if (item.kind === 'motion') return copy.motion
  if (item.kind === 'layer') return copy.layer(oneLine(item.name) || item.id)
  if (item.kind === 'moment') return copy.moment(item.at.toFixed(1))
  return oneLine(item.name)
}

export interface PanelContext {
  project: { id: string; name: string } | null
  view: PanelView
  quoted: readonly Selected[]
  current: readonly Selected[]
}

export function currentBeside(quoted: readonly Selected[], current: readonly Selected[]) {
  const keys = new Set(quoted.map(keyOf))
  return current.filter((item) => !keys.has(keyOf(item))).slice(-SELECTION_LIMIT)
}

export function contextOf({ project, view, quoted, current }: PanelContext): ContextBlock[] {
  const beside = currentBeside(quoted, current)
  const [first, ...more] = [...quoted, ...beside]
  if (!first) return []
  const text = copyOf(codexSelectionText)
  const title = more.length ? copyOf(codexPageCopy).selection.several(more.length + 1) : labelOf(first)
  const list = (heading: string, items: readonly Selected[], named: boolean) =>
    items.length ? [heading, ...items.map((item) => `- ${lineOf(item, named)}`)] : []
  const lines = [
    text.intro,
    ...(project ? [quoted.length ? text.project(project.id, oneLine(project.name)) : text.unnamed(project.id)] : []),
    text.view(view),
    ...list(text.quoted, quoted, true),
    ...list(text.selected, beside, false),
  ]
  return [
    {
      type: 'text',
      text: lines.join('\n'),
      _meta: { 'openai/group': { title: `DFS · ${title}` }, 'openai/title': title },
    },
  ]
}
