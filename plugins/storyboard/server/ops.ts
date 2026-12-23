import {
  bothOf,
  copyOf,
  frameRefText,
  type LocalizedText,
  localized,
  MaterialRef,
  MaterialSegment,
  PANEL_FIELDS,
  type PanelLine,
  parseFrameRef,
  Storyboard,
  type StoryboardAuthor,
  StoryboardId,
  StoryboardMaterial,
  StoryboardPanel,
  semicolon,
  storyboardIssues,
  takeStillFits,
} from '@dfs/contracts'
import { sameJsonValue } from '@dfs/plugin-server/records'
import { opsCopy } from './copy/ops.ts'
import type { PanelVersion } from './db.ts'
import {
  addUsedIds,
  emptyUsedIds,
  sameLine,
  sameMaterial,
  type UsedIds,
  type UsedKind,
  usedInPanels,
} from './used-ids.ts'

export type Op = Record<string, unknown> & { op: string }

export interface OpsDone {
  ok: true
  board: Storyboard
  removed: string[]
}

export interface OpsFailed {
  ok: false
  error: string
  conflict: boolean
  target: string | null
}

export type OpsResult = OpsDone | OpsFailed

class OpError extends Error {
  readonly conflict: boolean
  readonly target: string | null
  constructor(message: string, options: { conflict?: boolean; target?: string | null } = {}) {
    super(message)
    this.conflict = options.conflict ?? false
    this.target = options.target ?? null
  }
}

const WHO: Record<StoryboardAuthor, LocalizedText> = {
  owner: bothOf(opsCopy, 'owner'),
  agent: bothOf(opsCopy, 'agent'),
}

export const BOARD_FIELDS = ['width', 'height', 'style', 'inheritedStyle', 'script'] as const

function text(op: Op, field: string): string {
  const value = op[field]
  if (typeof value !== 'string' || !value) throw new OpError(copyOf(opsCopy).needField(op.op, field))
  return value
}

function has(op: Op, field: string) {
  return op[field] !== undefined
}

function record(value: unknown, what: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new OpError(copyOf(opsCopy).badFormat(what))
  return value as Record<string, unknown>
}

function only(value: Record<string, unknown>, fields: readonly string[]) {
  return Object.fromEntries(fields.filter((field) => value[field] !== undefined).map((field) => [field, value[field]]))
}

interface Parser<T> {
  safeParse(
    value: unknown,
  ): { success: true; data: T } | { success: false; error: { issues: { path: PropertyKey[]; message: string }[] } }
}

function parsed<T>(parser: Parser<T>, value: unknown, what: string, target: string | null = null): T {
  const result = parser.safeParse(value)
  if (result.success) return result.data
  const issues = result.error.issues.slice(0, 3).map((issue) => `${issue.path.join('.')} ${issue.message}`.trim())
  throw new OpError(copyOf(opsCopy).whatIssues(what, issues.join(semicolon())), { target })
}

function parsedSegment(value: unknown) {
  return value === null || value === undefined ? null : parsed(MaterialSegment, value, copyOf(opsCopy).segment)
}

export function freshId(base: string, taken: ReadonlySet<string>, from = 1) {
  const stem = base.slice(0, 27)
  for (let n = from; ; n += 1) if (!taken.has(`${stem}${n}`)) return `${stem}${n}`
}

class Draft {
  board: Storyboard
  readonly removed: string[] = []
  readonly used: UsedIds

  constructor(board: Storyboard, used: UsedIds) {
    this.board = structuredClone(board)
    this.used = used
  }

  fresh(kind: UsedKind, base: string, taken: ReadonlySet<string>) {
    return freshId(base, new Set([...taken, ...this.used[kind].keys()]))
  }

  givenLine(line: Record<string, unknown>, present: ReadonlySet<string>) {
    if (typeof line.id !== 'string' || !line.id) return null
    const marks = present.has(line.id) ? undefined : this.used.line.get(line.id)
    if (marks && !sameLine(marks, line)) throw new OpError(copyOf(opsCopy).lineIdUsed(line.id), { target: line.id })
    return line.id
  }

  givenMaterial(material: Record<string, unknown>, present: ReadonlySet<string>) {
    if (typeof material.id !== 'string' || !material.id) return null
    const marks = present.has(material.id) ? undefined : this.used.material.get(material.id)
    if (marks && !sameMaterial(marks, material))
      throw new OpError(copyOf(opsCopy).materialIdUsed(material.id), { target: material.id })
    return material.id
  }

  returned(text: unknown, stem: string, taken: ReadonlySet<string>) {
    for (const [id, marks] of this.used.line)
      if (id.startsWith(stem) && !taken.has(id) && sameLine(marks, { text })) return id
    return null
  }

  panel(id: string) {
    const panel = this.board.panels.find((candidate) => candidate.id === id)
    if (!panel) throw new OpError(copyOf(opsCopy).noPanel(id), { target: id })
    return panel
  }

  check(op: Op, item: { version: number; by: StoryboardAuthor }, what: string, target: string) {
    if (op.version === undefined || op.version === item.version) return
    throw new OpError(copyOf(opsCopy).changedBy(what, localized(WHO[item.by])), { conflict: true, target })
  }

  ids() {
    const ids = { item: new Set<string>(), line: new Set<string>(), material: new Set<string>() }
    for (const panel of this.board.panels) {
      ids.item.add(panel.id)
      for (const material of panel.materials) ids.material.add(material.id)
      for (const line of panel.lines) ids.line.add(line.id)
    }
    return ids
  }

  lines(value: unknown[], id: string, old: readonly PanelLine[]) {
    const given = value.map((line) => (typeof line === 'string' ? { text: line } : record(line, copyOf(opsCopy).aLine)))
    const taken = this.ids().line
    const free = new Map(old.map((line) => [line.id, line]))
    const ids = given.map((line) => this.givenLine(line, taken))
    for (const lineId of ids)
      if (lineId) {
        free.delete(lineId)
        taken.add(lineId)
      }
    const claim = (line: PanelLine | undefined) => {
      if (!line || !free.delete(line.id)) return null
      return line.id
    }
    given.forEach((line, at) => {
      ids[at] ??= claim([...free.values()].find((candidate) => candidate.text === line.text))
    })
    const before = new Map(old.map((line) => [line.id, line]))
    return given.map((line, at) => {
      const stem = `${id}_`
      const lineId =
        ids[at] ?? claim(old[at]) ?? this.returned(line.text, stem, taken) ?? this.fresh('line', stem, taken)
      taken.add(lineId)
      const text = line.text
      if ('take' in line) return line.take === null ? { id: lineId, text } : { id: lineId, text, take: line.take }
      const was = before.get(lineId)
      if (!was?.take) return { id: lineId, text }
      if (typeof text === 'string' && takeStillFits(was.text, text)) return { id: lineId, text, take: was.take }
      this.removed.push(copyOf(opsCopy).textChanged(id, String(text).slice(0, 12)))
      return { id: lineId, text }
    })
  }

  materials(value: unknown): unknown {
    if (!Array.isArray(value)) return value
    const taken = this.ids().material
    return value.map((item) => {
      const given = record(item, copyOf(opsCopy).aMaterial)
      const id = this.givenMaterial(given, taken) ?? this.fresh('material', 'm', taken)
      taken.add(id)
      return { ...only(given, ['what', 'ref', 'segment', 'doubt', 'make']), id }
    })
  }

  fields(value: Record<string, unknown>, id: string, old: readonly PanelLine[] = []) {
    const fields: Record<string, unknown> = only(value, PANEL_FIELDS)
    if (Array.isArray(fields.lines)) fields.lines = this.lines(fields.lines, id, old)
    if (fields.materials !== undefined) fields.materials = this.materials(fields.materials)
    return fields
  }

  claimPanel(id: string, taken: ReadonlySet<string>) {
    if (taken.has(id)) throw new OpError(copyOf(opsCopy).idTaken(id), { target: id })
    if (this.used.panel.has(id)) throw new OpError(copyOf(opsCopy).idUsed(id), { target: id })
  }

  newPanel(value: unknown, taken: Set<string>): StoryboardPanel {
    const given = record(value, copyOf(opsCopy).aPanel)
    const id = typeof given.id === 'string' && given.id ? given.id : this.fresh('panel', 'p', taken)
    this.claimPanel(id, taken)
    taken.add(id)
    return parsed(StoryboardPanel, { ...this.fields(given, id), id }, copyOf(opsCopy).panelLabel(id), id)
  }
}

function insert<T extends { id: string }>(list: T[], item: T, after: unknown, what = copyOf(opsCopy).panelWord) {
  if (after === undefined) list.push(item)
  else if (after === null) list.unshift(item)
  else {
    const at = list.findIndex((candidate) => candidate.id === after)
    if (at < 0) throw new OpError(copyOf(opsCopy).afterMissing(what, String(after)))
    list.splice(at + 1, 0, item)
  }
}

function frameRefOf(op: Op, field: string) {
  const ref = parseFrameRef(text(op, field))
  if (!ref) throw new OpError(copyOf(opsCopy).badRef(field))
  return ref
}

function scope(draft: Draft, op: Op) {
  return has(op, 'panel') ? [draft.panel(text(op, 'panel'))] : draft.board.panels
}

type Handler = (draft: Draft, op: Op) => void

const HANDLERS: Record<string, Handler> = {
  replace_panels: replacePanels,
  update_board(draft, op) {
    draft.check(op, draft.board, copyOf(opsCopy).board, 'board')
    const next = { ...draft.board, ...only(op, BOARD_FIELDS) }
    const board = parsed(Storyboard, next, copyOf(opsCopy).boardLabel)
    const was = draft.board.style
    const mainChanged = board.style.main !== was.main || board.style.noMain !== was.noMain
    draft.board = {
      ...board,
      inheritedStyle: mainChanged || board.inheritedStyle === null ? null : draft.board.inheritedStyle,
    }
  },
  add_panels(draft, op) {
    if (!Array.isArray(op.panels) || op.panels.length === 0) throw new OpError(copyOf(opsCopy).needPanels)
    const taken = draft.ids().item
    let after = op.after
    for (const value of op.panels) {
      const panel = draft.newPanel(value, taken)
      insert(draft.board.panels, panel, after)
      after = panel.id
    }
  },
  update_panel(draft, op) {
    const id = text(op, 'id')
    const panel = draft.panel(id)
    draft.check(op, panel, copyOf(opsCopy).panelPrefix(id), id)
    Object.assign(
      panel,
      parsed(StoryboardPanel, { ...panel, ...draft.fields(op, id, panel.lines) }, copyOf(opsCopy).panelLabel(id), id),
    )
  },
  remove_panel(draft, op) {
    const id = text(op, 'id')
    draft.check(op, draft.panel(id), copyOf(opsCopy).panelPrefix(id), id)
    draft.board.panels = draft.board.panels.filter((panel) => panel.id !== id)
  },
  move_panel(draft, op) {
    const panel = draft.panel(text(op, 'id'))
    if (op.after === panel.id) return
    draft.board.panels = draft.board.panels.filter((candidate) => candidate !== panel)
    insert(draft.board.panels, panel, op.after ?? null)
  },
  link_material(draft, op) {
    const id = text(op, 'id')
    const ref = op.ref === null ? null : parsed(MaterialRef, op.ref, copyOf(opsCopy).material)
    let found = false
    for (const panel of scope(draft, op)) {
      const at = panel.materials.findIndex((candidate) => candidate.id === id)
      const material = panel.materials[at]
      if (!material) continue
      draft.check(op, panel, copyOf(opsCopy).panelPrefix(panel.id), panel.id)
      if (!ref && !material.what) throw new OpError(copyOf(opsCopy).needWhat)
      const same = sameJsonValue(material.ref, ref)
      const segment = has(op, 'segment') ? parsedSegment(op.segment) : same ? material.segment : null
      const doubt = has(op, 'doubt') ? String(op.doubt ?? '').trim() : same ? material.doubt : ''
      panel.materials[at] = parsed(
        StoryboardMaterial,
        { ...material, ref, segment, doubt, make: ref ? undefined : material.make },
        copyOf(opsCopy).materialLabel(id),
      )
      found = true
    }
    if (!found) throw new OpError(copyOf(opsCopy).noMaterial(id))
  },
  replace_ref(draft, op) {
    const from = frameRefOf(op, 'from')
    const to = frameRefOf(op, 'to')
    const fromText = frameRefText({ ...from, at: null })
    for (const panel of scope(draft, op)) {
      panel.materials = panel.materials.map((material) => {
        if (!material.ref || frameRefText({ ...material.ref, at: null }) !== fromText) return material
        if (to.kind === 'material') return material
        const ref =
          to.kind === 'asset'
            ? ({ kind: 'asset', assetId: to.assetId } as const)
            : ({ kind: 'file', path: to.path } as const)
        return { ...material, ref, make: undefined }
      })
    }
  },
}

function strings(value: unknown, what: string): string[] {
  if (!Array.isArray(value)) throw new OpError(copyOf(opsCopy).needList(what))
  return value.map((item) => {
    if (typeof item !== 'string' || !item.trim()) throw new OpError(copyOf(opsCopy).hasEmpty(what))
    return item.trim()
  })
}

function replacePanels(draft: Draft, op: Op) {
  const removing = strings(op.remove ?? [], 'remove')
  const originals = removing.map((id) => draft.panel(id))
  const versions = (op.versions ?? {}) as Record<string, unknown>
  for (const panel of originals)
    draft.check({ ...op, version: versions[panel.id] }, panel, copyOf(opsCopy).panelPrefix(panel.id), panel.id)
  if (!Array.isArray(op.panels)) throw new OpError(copyOf(opsCopy).needReplace)
  const gone = new Set(removing)
  const first = draft.board.panels.findIndex((panel) => gone.has(panel.id))
  draft.board.panels = draft.board.panels.filter((panel) => !gone.has(panel.id))
  let at = first < 0 ? draft.board.panels.length : first
  if (op.after === null) at = 0
  else if (op.after !== undefined) {
    const found = draft.board.panels.findIndex((panel) => panel.id === op.after)
    if (found < 0) throw new OpError(copyOf(opsCopy).afterPanel(String(op.after)))
    at = found + 1
  }
  const taken = draft.ids()
  const linePool = originals.flatMap((panel) => panel.lines)
  const materialPool = new Map<string, StoryboardMaterial>()
  for (const panel of originals)
    for (const material of panel.materials) if (!materialPool.has(material.id)) materialPool.set(material.id, material)
  for (const line of linePool) taken.line.add(line.id)
  for (const id of materialPool.keys()) taken.material.add(id)
  const built = new Set<string>()
  const panels = op.panels.map((value) => {
    const given = record(value, copyOf(opsCopy).aPanel)
    const id = text(given as Op, 'id')
    const kept = originals.find((panel) => panel.id === id)
    if (!kept) {
      if (!isStoryboardId(id)) throw new OpError(copyOf(opsCopy).idTaken(id), { target: id })
      draft.claimPanel(id, taken.item)
    }
    if (kept && built.has(id)) throw new OpError(copyOf(opsCopy).idRepeated(id), { target: id })
    built.add(id)
    taken.item.add(id)
    const like = typeof given.like === 'string' ? originals.find((panel) => panel.id === given.like) : undefined
    const lines = strings(given.lines ?? [], copyOf(opsCopy).panelLines(id)).map((line) => {
      const claimed = linePool.findIndex((candidate) => candidate.text === line)
      const found = claimed >= 0 ? (linePool.splice(claimed, 1)[0] as PanelLine) : null
      const lineId = found ? found.id : draft.fresh('line', `${id}_`, taken.line)
      taken.line.add(lineId)
      return found?.take ? { id: lineId, text: line, take: found.take } : { id: lineId, text: line }
    })
    const materials = (Array.isArray(given.materials) ? given.materials : []).map((item) => {
      const material = record(item, copyOf(opsCopy).aMaterial)
      if (typeof material.id === 'string' && material.id) {
        const found = materialPool.get(material.id)
        if (!found) throw new OpError(copyOf(opsCopy).materialNotHere(material.id), { target: id })
        return found
      }
      const what = typeof material.what === 'string' ? material.what.trim() : ''
      if (!what) throw new OpError(copyOf(opsCopy).newNeedWhat, { target: id })
      const materialId = draft.fresh('material', 'm', taken.material)
      taken.material.add(materialId)
      return { id: materialId, what, ref: null, segment: null, doubt: '' }
    })
    const base = kept ?? { notes: like?.notes ?? '' }
    return parsed(
      StoryboardPanel,
      {
        ...base,
        id,
        name: typeof given.name === 'string' ? given.name : (kept?.name ?? ''),
        lines,
        visual: typeof given.visual === 'string' ? given.visual : '',
        materials,
      },
      copyOf(opsCopy).panelLabel(id),
      id,
    )
  })
  draft.board.panels.splice(at, 0, ...panels)
}

export function applyOps(before: Storyboard, ops: readonly Op[], used: UsedIds = emptyUsedIds()): OpsResult {
  const draft = new Draft(before, addUsedIds(used, usedInPanels(before.panels)))
  try {
    for (const op of ops) {
      const handler = Object.hasOwn(HANDLERS, op.op) ? HANDLERS[op.op] : undefined
      if (!handler) throw new OpError(copyOf(opsCopy).noOp(String(op.op)))
      handler(draft, op)
    }
    const issues = storyboardIssues(draft.board)
    if (issues.length)
      throw new OpError(
        issues
          .slice(0, 3)
          .map((issue) => issue.message)
          .join(semicolon()),
      )
    return { ok: true, board: parsed(Storyboard, draft.board, copyOf(opsCopy).storyboard), removed: draft.removed }
  } catch (error) {
    if (!(error instanceof OpError)) throw error
    return { ok: false, error: error.message, conflict: error.conflict, target: error.target }
  }
}

export interface Stamp {
  revision: number
  by: StoryboardAuthor
  at: number
}

export function stamped(
  before: Storyboard,
  after: Storyboard,
  stamp: Stamp,
  lastOf: (id: string) => PanelVersion | null,
): Storyboard {
  const fresh = { version: stamp.revision, by: stamp.by, at: stamp.at }
  const trace = <T extends { version: number; by: StoryboardAuthor; at: number }>(item: T) => ({
    version: item.version,
    by: item.by,
    at: item.at,
  })
  const old = new Map(before.panels.map((panel) => [panel.id, panel]))
  const same = (a: object, b: object, fields: readonly string[]) =>
    sameJsonValue(only(a as Record<string, unknown>, fields), only(b as Record<string, unknown>, fields))
  const panels = after.panels.map((panel) => {
    const was = old.get(panel.id)
    if (was) return { ...panel, ...(same(was, panel, PANEL_FIELDS) ? trace(was) : fresh) }
    const last = lastOf(panel.id)
    return { ...panel, ...(last && same(last.content, panel, PANEL_FIELDS) ? trace(last) : fresh) }
  })
  return { ...after, panels, ...(same(before, after, BOARD_FIELDS) ? trace(before) : fresh) }
}

export function isStoryboardId(value: unknown): value is string {
  return StoryboardId.safeParse(value).success
}

export function styleIdsIn(ops: readonly Op[]): string[] {
  const ids = ops.flatMap((op) => {
    return [op.style].flatMap((style) => {
      const { styleIds, main } = (style ?? {}) as { styleIds?: unknown; main?: unknown }
      const ids = Array.isArray(styleIds) ? styleIds : []
      return [...ids, main].filter((id): id is string => typeof id === 'string')
    })
  })
  return [...new Set(ids)].slice(0, 100)
}
