import {
  MODEL_CONTEXT_SUMMARY_LIMIT,
  MODEL_CONTEXT_TEXT_LIMIT,
  type MotionContent,
  type ShotList,
} from '@dfs/contracts'
import { agentCopy } from '@dfs/plugin-server/agent-language'
import { changedFields, type Diff, type Fields, sameJsonValue } from '@dfs/plugin-server/records'
import { contextText } from './agent-text/context.ts'
import { frameChanges } from './frame-html.ts'
import { ORDER_FIELDS, parseKey } from './records.ts'

const say = () => agentCopy(contextText)

export const contextHead = () => say().head

const TEXT_LIMIT = 200

export interface ContextNames {
  lineText(id: string): string
  effectName(id: string | null): string
}

function shown(value: unknown) {
  if (value === null || value === undefined || value === '') return say().empty
  if (typeof value === 'number') return String(value)
  const text = typeof value === 'string' ? value : JSON.stringify(value)
  return say().quoted(text.length > TEXT_LIMIT ? `${text.slice(0, TEXT_LIMIT)}…` : text)
}

function numberOf(list: ShotList, id: string) {
  const at = list.shots.findIndex((shot) => shot.id === id)
  return at < 0 ? null : at + 1
}

export function rangeText(list: ShotList, motion: Pick<MotionContent, 'from' | 'to'>) {
  const from = numberOf(list, motion.from)
  const to = numberOf(list, motion.to)
  return from === null || to === null ? say().spanLost(motion.from, motion.to) : say().span(from, to)
}

export function shotName(list: ShotList, id: string) {
  const number = numberOf(list, id)
  return number === null ? say().shotGone(id) : say().shotName(number, id)
}

export function motionName(list: ShotList, id: string, fields: Fields | null) {
  const motion = list.motions.find((candidate) => candidate.id === id) ?? (fields as MotionContent | null)
  return say().motionName(id, motion ? rangeText(list, motion) : '')
}

function labelOf(list: ShotList, key: string, entry: { before: Fields | null; after: Fields | null }) {
  const parsed = parseKey(key)
  if (parsed.kind === 'shot') return shotName(list, parsed.id)
  if (parsed.kind === 'motion') return motionName(list, parsed.id, entry.after ?? entry.before)
  return say().list
}

function onlyOrder(entry: { before: Fields | null; after: Fields | null }) {
  return (
    entry.before && entry.after && changedFields(entry.before, entry.after).every((field) => ORDER_FIELDS.has(field))
  )
}

function reordered(before: unknown, after: unknown) {
  const was = (before as string[]) ?? []
  const now = (after as string[]) ?? []
  return !sameJsonValue(
    was.filter((id) => now.includes(id)),
    now.filter((id) => was.includes(id)),
  )
}

function effectText(names: ContextNames, id: unknown) {
  return typeof id === 'string' ? names.effectName(id) : say().noEffect
}

export function fieldChanges(list: ShotList, names: ContextNames, before: Fields, after: Fields) {
  const changed = changedFields(before, after).filter(
    (field) => !ORDER_FIELDS.has(field) || reordered(before[field], after[field]),
  )
  const fields = [...new Set(changed.map((field) => (field === 'to' ? 'from' : field)))]
  return fields.flatMap((field) => {
    if (field === 'html') {
      const changes = frameChanges(String(before.html ?? ''), String(after.html ?? ''))
      return [changes ? say().frameEdits(changes) : say().frameChanged]
    }
    if (field === 'order') return [say().shotOrder]
    if (field === 'motions') return [say().motionOrder]
    if (field === 'lines') {
      const text = (ids: unknown) => shown(((ids as string[]) ?? []).map(names.lineText).join(''))
      return [say().lines(text(before.lines), text(after.lines))]
    }
    if (field === 'startText' || field === 'panelId')
      return [say().lines(`${field} ${shown(before[field])}`, `${field} ${shown(after[field])}`)]
    if (field === 'seconds') return [say().seconds(shown(before.seconds), shown(after.seconds))]
    if (field === 'text') return [say().text(shown(before.text), shown(after.text))]
    if (field === 'from' || field === 'to')
      return [
        say().range(
          rangeText(list, before as unknown as MotionContent),
          rangeText(list, after as unknown as MotionContent),
        ),
      ]
    if (field === 'effect') return [say().effect(effectText(names, before.effect), effectText(names, after.effect))]
    return []
  })
}

export interface AssistantContext {
  text: string
  summary: string
}

export function assistantContext(
  list: ShotList,
  names: ContextNames,
  diff: Diff,
  notes: readonly string[],
): AssistantContext | null {
  const lines: string[] = []
  const summary = new Set<string>()
  for (const [key, entry] of Object.entries(diff)) {
    const { before, after } = entry
    const parsed = parseKey(key)
    const label = labelOf(list, key, entry)
    if (!before && after) lines.push(say().added(label))
    else if (before && !after) lines.push(say().removed(label))
    else if (before && after) {
      const changes = fieldChanges(list, names, before, after)
      if (changes.length === 0) continue
      lines.push(say().changed(label, changes.join(say().join)))
    }
    summary.add(parsed.kind === 'list' ? say().list : parsed.id)
  }
  for (const note of notes) lines.push(note)
  if (lines.length === 0) return null
  let text = [contextHead(), ...lines.map((line) => `- ${line}`)].join('\n')
  if (text.length > MODEL_CONTEXT_TEXT_LIMIT) text = say().tooLong(text.slice(0, MODEL_CONTEXT_TEXT_LIMIT - 20))
  const ids = [...summary]
  const head = ids.length
    ? say().summary(ids.slice(0, 6).join(say().idJoin), ids.length > 6 ? say().summaryMore : '')
    : (notes[0] as string)
  return { text, summary: head.slice(0, MODEL_CONTEXT_SUMMARY_LIMIT) }
}

export function diffItems(list: ShotList, diff: Diff, keys: readonly string[] = Object.keys(diff)) {
  const items: string[] = []
  for (const key of keys) {
    const entry = diff[key]
    if (!entry) continue
    const note = !entry.before ? say().turnAdded : !entry.after ? say().turnRemoved : ''
    const reorder = onlyOrder(entry)
    if (reorder && keys.length > 1) continue
    if (parseKey(key).kind === 'list') items.push(say().reordered)
    else items.push(`${labelOf(list, key, entry)}${note}`)
  }
  return items
}

export function diffSummary(diff: Diff) {
  const keys = Object.keys(diff)
  const count = () => ({ added: 0, changed: 0, removed: 0 })
  const tally = { shot: count(), motion: count() }
  let reorder = false
  for (const key of keys) {
    const entry = diff[key]
    if (!entry) continue
    const parsed = parseKey(key)
    if (parsed.kind === 'list') {
      reorder = keys.length === 1
      continue
    }
    if (!entry.before) tally[parsed.kind].added++
    else if (!entry.after) tally[parsed.kind].removed++
    else tally[parsed.kind].changed++
  }
  const { shot, motion } = tally
  const parts = [
    shot.added ? say().addShots(shot.added) : '',
    shot.changed ? say().changeShots(shot.changed) : '',
    shot.removed ? say().removeShots(shot.removed) : '',
    motion.added ? say().addMotions(motion.added) : '',
    motion.changed ? say().changeMotions(motion.changed) : '',
    motion.removed ? say().removeMotions(motion.removed) : '',
    reorder ? say().reordered : '',
  ].filter(Boolean)
  return parts.length ? parts.join(say().summaryParts) : say().changeList
}
