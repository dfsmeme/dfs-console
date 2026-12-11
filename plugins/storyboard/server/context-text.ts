import {
  type BoardStyle,
  frameRefText,
  MODEL_CONTEXT_SUMMARY_LIMIT,
  MODEL_CONTEXT_TEXT_LIMIT,
  type Storyboard,
  type StoryboardMaterial,
  type StoryboardStyle,
  segmentText,
  shotNumber,
} from '@dfs/contracts'
import { sameJsonValue } from '../shared/json.ts'
import { agentCopy } from './agent-language.ts'
import { contextText } from './agent-text/context.ts'
import { frameChanges } from './frame-html.ts'
import { changedFields, type Diff, type Fields, isOrderField, type PanelFields, parseKey } from './records.ts'

const say = () => agentCopy(contextText)

export const contextHead = () => say().k71

const TEXT_LIMIT = 200

function shown(value: unknown) {
  if (value === null || value === undefined || value === '') return say().k70
  if (typeof value === 'number') return String(value)
  const text = typeof value === 'string' ? value : JSON.stringify(value)
  return say().k69(text.length > TEXT_LIMIT ? `${text.slice(0, TEXT_LIMIT)}…` : text)
}

function voice(fields: Fields) {
  return ((fields as unknown as PanelFields).lines ?? []).map((line) => line.text).join('')
}

function takes(fields: Fields) {
  const lines = (fields as unknown as PanelFields).lines ?? []
  return (
    lines.map((line) => (line.take ? `${line.take.assetId} ${segmentText(line.take)}` : say().k68)).join(say().k67) ||
    say().k66
  )
}

function materialText(material: StoryboardMaterial) {
  const ref = material.ref ? frameRefText({ ...material.ref, at: null }) : say().k65
  const segment = material.segment ? ` ${segmentText(material.segment)}` : ''
  const doubt = material.doubt ? say().k64(material.doubt) : ''
  return say().k63(material.id, material.what ? ` ${material.what}` : '', ref, segment, doubt)
}

function materials(fields: Fields) {
  return ((fields as unknown as PanelFields).materials ?? []).map(materialText).join(say().k62) || say().k61
}

function styleText(value: unknown) {
  const { styleIds, notes, main, noMain, freedom } = value as Partial<BoardStyle> & StoryboardStyle
  const head = `${main ? say().k60(main) : noMain ? say().k59 : ''}${freedom && freedom !== 'balanced' ? say().freedom[freedom] : ''}`
  return say().k76(head, styleIds.join(say().k58) || say().k57, shown(notes))
}

const labels = (): Record<string, string> => ({
  name: say().k56,
  visual: say().k55,
  motion: say().k54,
  transition: say().k53,
  notes: say().k52,
  seconds: say().k51,
  width: say().k50,
  height: say().k49,
})

function reordered(before: Fields, after: Fields) {
  const was = before.order as string[]
  const now = after.order as string[]
  return !sameJsonValue(
    was.filter((id) => now.includes(id)),
    now.filter((id) => was.includes(id)),
  )
}

function reorderedShots(before: Fields, after: Fields) {
  return reordered({ order: before.shots }, { order: after.shots })
}

function onlyOrder(entry: { before: Fields | null; after: Fields | null }) {
  return entry.before && entry.after && changedFields(entry.before, entry.after).every(isOrderField)
}

function lineTexts(board: Storyboard, ids: unknown) {
  const texts = new Map(board.panels.flatMap((panel) => panel.lines.map((line) => [line.id, line.text] as const)))
  return shown(((ids as string[]) ?? []).map((id) => texts.get(id) ?? id).join(''))
}

export function fieldChanges(board: Storyboard, kind: string, before: Fields, after: Fields) {
  const fields = changedFields(before, after).filter(
    (field) =>
      field !== 'designBasis' &&
      (field !== 'order' || reordered(before, after)) &&
      (field !== 'shots' || reorderedShots(before, after)),
  )
  return fields.map((field) => {
    if (field === 'html') {
      const changes = frameChanges(String(before.html), String(after.html))
      return changes ? say().k48(changes) : say().k47
    }
    if (field === 'order') return say().k46
    if (field === 'shots') return say().k45
    if (kind === 'shot' && field === 'lines')
      return say().k44(lineTexts(board, before.lines), lineTexts(board, after.lines))
    if (field === 'panel') return say().k43(panelName(board, String(after.panel)))
    if (field === 'script') return say().k42
    if (field === 'lines')
      return voice(before) === voice(after)
        ? say().k41(takes(before), takes(after))
        : say().k40(shown(voice(before)), shown(voice(after)))
    if (field === 'materials') return say().k39(materials(before), materials(after))
    if (field === 'style') return say().k38(styleText(before.style), styleText(after.style))
    if (field === 'inheritedStyle') return after.inheritedStyle ? say().k37 : say().k36
    return `${labels()[field] ?? field} ${shown(before[field])} → ${shown(after[field])}`
  })
}

export function panelName(board: Storyboard, id: string) {
  const at = board.panels.findIndex((panel) => panel.id === id)
  const name = board.panels[at]?.name
  return at >= 0 ? say().k75(at + 1, id, name ? say().k35(name) : '') : say().k34(id)
}

export function shotName(board: Storyboard, id: string) {
  for (const [at, panel] of board.panels.entries()) {
    const index = panel.shots.findIndex((shot) => shot.id === id)
    if (index >= 0) return say().k33(at + 1, index + 1, shotNumber(at, index), id)
  }
  return say().k32(id)
}

function labelOf(board: Storyboard, key: string) {
  const parsed = parseKey(key)
  if (parsed.kind === 'panel') return panelName(board, parsed.id)
  if (parsed.kind === 'shot') return shotName(board, parsed.id)
  if (parsed.kind === 'build') return say().k31(shotName(board, parsed.id))
  return say().k30
}

export interface AssistantContext {
  text: string
  summary: string
}

export function assistantContext(board: Storyboard, diff: Diff, notes: readonly string[]): AssistantContext | null {
  const lines: string[] = []
  const summary = new Set<string>()
  for (const [key, { before, after }] of Object.entries(diff)) {
    const parsed = parseKey(key)
    const label = labelOf(board, key)
    if (parsed.kind === 'build') continue
    if (!before && after) lines.push(say().k29(label))
    else if (before && !after && parsed.kind === 'shot') lines.push(say().k28(label))
    else if (before && !after)
      lines.push(say().k74(label, before.name ? say().k27(String(before.name)) : '', shown(voice(before))))
    else if (before && after) {
      const changes = fieldChanges(board, parsed.kind, before, after)
      if (changes.length === 0) continue
      lines.push(say().k73(label, changes.join(say().k26)))
    }
    summary.add(parsed.kind === 'board' ? say().k25 : parsed.id)
  }
  for (const note of notes) lines.push(note)
  if (lines.length === 0) return null
  let text = [contextHead(), ...lines.map((line) => `- ${line}`)].join('\n')
  if (text.length > MODEL_CONTEXT_TEXT_LIMIT) text = say().k24(text.slice(0, MODEL_CONTEXT_TEXT_LIMIT - 20))
  const ids = [...summary]
  const head = ids.length
    ? say().k72(ids.slice(0, 6).join(say().k23), ids.length > 6 ? say().k22 : '')
    : (notes[0] as string)
  return { text, summary: head.slice(0, MODEL_CONTEXT_SUMMARY_LIMIT) }
}

const boardParts = (): Record<string, string> => ({
  style: say().k21,
  inheritedStyle: say().k20,
  width: say().k19,
  height: say().k18,
  script: say().k17,
})

function boardPart(entry: { before: Fields | null; after: Fields | null }) {
  const fields = entry.before && entry.after ? changedFields(entry.before, entry.after) : ['style', 'width', 'script']
  const parts = [...new Set(fields.flatMap((field) => boardParts()[field] ?? []))]
  return parts.join(say().k16) || say().k15
}

export function diffItems(board: Storyboard, diff: Diff, keys: readonly string[] = Object.keys(diff)) {
  const items: string[] = []
  for (const key of keys) {
    const entry = diff[key]
    const parsed = parseKey(key)
    if (!entry) continue
    const note = !entry.before ? say().k14 : !entry.after ? say().k13 : ''
    const reorder = onlyOrder(entry)
    if (reorder && keys.length > 1) continue
    if (parsed.kind === 'board') items.push(reorder ? say().k12 : boardPart(entry))
    else if (parsed.kind === 'build') items.push(`${labelOf(board, key)}${note ? say().k11 : ''}`)
    else items.push(`${labelOf(board, key)}${note}`)
  }
  return items
}

export function diffSummary(diff: Diff) {
  const keys = Object.keys(diff)
  const count = () => ({ added: 0, changed: 0, removed: 0 })
  const tally = { panel: count(), shot: count() }
  let builds = 0
  let board: string | null = null
  for (const key of keys) {
    const entry = diff[key]
    if (!entry) continue
    const parsed = parseKey(key)
    const reorder = onlyOrder(entry)
    if (reorder && keys.length > 1) continue
    if (parsed.kind === 'build') builds++
    else if (parsed.kind === 'board') board = reorder ? say().k10 : say().k9(boardPart(entry))
    else if (!entry.before) tally[parsed.kind].added++
    else if (!entry.after) tally[parsed.kind].removed++
    else tally[parsed.kind].changed++
  }
  const { panel: panels, shot: shots } = tally
  const parts = [
    panels.added ? say().k8(panels.added) : '',
    panels.changed ? say().k7(panels.changed) : '',
    panels.removed ? say().k6(panels.removed) : '',
    shots.added ? say().k5(shots.added) : '',
    shots.changed ? say().k4(shots.changed) : '',
    shots.removed ? say().k3(shots.removed) : '',
    builds ? say().k2(builds) : '',
    board ?? '',
  ].filter(Boolean)
  return parts.length ? parts.join(say().k1) : say().k0
}
