import { frameRefText, MaterialRef, type PanelLine, type StoryboardMaterial } from '@dfs/contracts'

export const USED_KINDS = ['panel', 'line', 'material'] as const
export type UsedKind = (typeof USED_KINDS)[number]

export interface UsedId {
  kind: UsedKind
  id: string
  mark: string
}

export type UsedIds = Record<UsedKind, Map<string, Set<string>>>

export function emptyUsedIds(): UsedIds {
  return { panel: new Map(), line: new Map(), material: new Map() }
}

export function addUsedIds(used: UsedIds, items: Iterable<UsedId>) {
  for (const { kind, id, mark } of items) {
    const marks = used[kind].get(id) ?? new Set()
    marks.add(mark)
    used[kind].set(id, marks)
  }
  return used
}

type Fields = Record<string, unknown>

function fieldsOf(value: unknown): Fields {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Fields) : {}
}

function listOf(value: unknown): Fields[] {
  return Array.isArray(value) ? value.map(fieldsOf) : []
}

function textOf(value: unknown) {
  return typeof value === 'string' ? value.trim() : ''
}

function refOf(value: unknown) {
  const ref = MaterialRef.safeParse(value)
  return ref.success ? frameRefText({ ...ref.data, at: null }) : ''
}

function materialMark(material: Fields) {
  return JSON.stringify([textOf(material.what), refOf(material.ref)])
}

export function sameLine(marks: ReadonlySet<string>, line: Pick<PanelLine, 'text'> | Fields) {
  return marks.has(textOf(line.text))
}

export function sameMaterial(marks: ReadonlySet<string>, material: Pick<StoryboardMaterial, 'what' | 'ref'> | Fields) {
  const what = textOf(material.what)
  const ref = refOf(material.ref)
  return [...marks].some((mark) => {
    const [oldWhat, oldRef] = JSON.parse(mark) as [string, string]
    return (ref !== '' && ref === oldRef) || (what !== '' && what === oldWhat)
  })
}

export function usedInContent(content: unknown): UsedId[] {
  const { lines, materials } = fieldsOf(content)
  const found: UsedId[] = []
  for (const line of listOf(lines))
    if (typeof line.id === 'string') found.push({ kind: 'line', id: line.id, mark: textOf(line.text) })
  for (const material of listOf(materials))
    if (typeof material.id === 'string') found.push({ kind: 'material', id: material.id, mark: materialMark(material) })
  return found
}

export function usedInPanels(panels: unknown): UsedId[] {
  return listOf(panels).flatMap((panel) => [
    ...(typeof panel.id === 'string' ? [{ kind: 'panel' as const, id: panel.id, mark: '' }] : []),
    ...usedInContent(panel),
  ])
}
