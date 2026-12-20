import {
  bothOf,
  checkLines,
  copyOf,
  frameRefText,
  type LocalizedText,
  localized,
  MOTION_FIELDS,
  Motion,
  parseFrameRef,
  type ScriptLine,
  SHOT_FIELDS,
  Shot,
  ShotList,
  type StoryboardAuthor,
  StoryboardId,
  semicolon,
  shotListIssues,
} from '@dfs/contracts'
import { sameJsonValue } from '@dfs/plugin-server/records'
import { opsCopy } from './copy/ops.ts'
import type { MotionVersion, ShotVersion } from './db.ts'
import { cleanFrameHtml, frameRefs, replaceFrameRef, setFrameImage, setFrameText } from './frame-html.ts'

export type Op = Record<string, unknown> & { op: string }

export interface OpsDone {
  ok: true
  list: ShotList
  removed: string[]
}

export interface OpsFailed {
  ok: false
  error: string
  conflict: boolean
  target: string | null
}

export type OpsResult = OpsDone | OpsFailed

export interface OpsContext {
  script: readonly ScriptLine[]
  panelIds?: readonly string[]
  materials: ReadonlySet<string>
  used?: ReadonlySet<string>
}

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

function text(op: Op, field: string): string {
  const value = op[field]
  if (typeof value !== 'string' || !value) throw new OpError(copyOf(opsCopy).needField(op.op, field))
  return value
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

export function freshId(base: string, taken: ReadonlySet<string>, from = 1) {
  const stem = base.slice(0, 27)
  for (let n = from; ; n += 1) if (!taken.has(`${stem}${n}`)) return `${stem}${n}`
}

class Draft {
  list: ShotList
  readonly removed: string[] = []
  readonly context: OpsContext

  constructor(list: ShotList, context: OpsContext) {
    this.list = structuredClone(list)
    this.context = context
  }

  shotAt(id: string) {
    const at = this.list.shots.findIndex((candidate) => candidate.id === id)
    if (at < 0) throw new OpError(copyOf(opsCopy).noShot(id), { target: id })
    return at
  }

  shot(id: string) {
    return this.list.shots[this.shotAt(id)] as Shot
  }

  motion(id: string) {
    const motion = this.list.motions.find((candidate) => candidate.id === id)
    if (!motion) throw new OpError(copyOf(opsCopy).noMotion(id), { target: id })
    return motion
  }

  check(op: Op, item: { version: number; by: StoryboardAuthor }, what: string, target: string) {
    if (op.version === undefined || op.version === item.version) return
    throw new OpError(copyOf(opsCopy).changedBy(what, localized(WHO[item.by])), { conflict: true, target })
  }

  ids() {
    return new Set([...this.list.shots.map((shot) => shot.id), ...this.list.motions.map((motion) => motion.id)])
  }

  claim(given: unknown, base: string, taken: Set<string>) {
    const used = this.context.used ?? new Set<string>()
    const id = typeof given === 'string' && given ? given : freshId(base, new Set([...taken, ...used]))
    if (taken.has(id)) throw new OpError(copyOf(opsCopy).idTaken(id), { target: id })
    if (used.has(id)) throw new OpError(copyOf(opsCopy).idUsed(id), { target: id })
    taken.add(id)
    return id
  }

  html(raw: unknown, what: string) {
    if (typeof raw !== 'string') throw new OpError(copyOf(opsCopy).needHtml(what))
    const clean = cleanFrameHtml(raw)
    for (const item of clean.removed) this.removed.push(copyOf(opsCopy).whatItem(what, item))
    return clean.html
  }

  lines(value: unknown, id: string) {
    if (!Array.isArray(value)) throw new OpError(copyOf(opsCopy).needLineIds(id), { target: id })
    const { script } = this.context
    const at = new Map(script.map((line, index) => [line.id, index]))
    const found = value.map((item) => {
      const given = typeof item === 'string' ? item.trim() : ''
      const matches = at.has(given)
        ? [given]
        : script.filter((candidate) => candidate.text === given).map((line) => line.id)
      if (matches.length > 1) throw new OpError(copyOf(opsCopy).useId(id), { target: id })
      const line = matches[0]
      if (!line) throw new OpError(copyOf(opsCopy).lineMissing(id, String(item)), { target: id })
      return line
    })
    const places = found.map((line) => at.get(line) as number)
    if (places.some((place, i) => i > 0 && place <= (places[i - 1] as number)))
      throw new OpError(copyOf(opsCopy).order(id), { target: id })
    const first = places[0]
    const last = places.at(-1)
    if (first !== undefined && last !== undefined && last - first + 1 !== places.length) {
      const missing = script
        .slice(first, last + 1)
        .filter((_, index) => !places.includes(first + index))
        .map((line) => line.id)
      throw new OpError(copyOf(opsCopy).linesGap(id, missing.join(', ')), { target: id })
    }
    return found
  }

  shotFields(value: Record<string, unknown>, id: string, old: Shot | null) {
    const fields: Record<string, unknown> = only(value, SHOT_FIELDS)
    if (fields.html !== undefined) fields.html = this.html(fields.html, copyOf(opsCopy).shotLabel(id))
    if (fields.lines !== undefined) fields.lines = this.lines(fields.lines, id)
    const lines = (fields.lines ?? old?.lines ?? []) as string[]
    if (lines.length) fields.seconds = null
    for (const field of ['panelId', 'startText']) if (fields[field] === null) fields[field] = undefined
    return fields
  }

  newShot(value: unknown, taken: Set<string>): Shot {
    const given = record(value, copyOf(opsCopy).aShot)
    const id = this.claim(given.id, 's', taken)
    return parsed(Shot, { ...this.shotFields(given, id, null), id }, copyOf(opsCopy).shotLabel(id), id)
  }

  newMotion(value: unknown, taken: Set<string>): Motion {
    const given = record(value, copyOf(opsCopy).aMotion)
    const id = this.claim(given.id, 'm', taken)
    const motion = parsed(Motion, { ...only(given, MOTION_FIELDS), id }, copyOf(opsCopy).motionLabel(id), id)
    this.checkSpan(motion)
    return motion
  }

  checkSpan(motion: Motion) {
    const from = this.shotAtOrNull(motion.from)
    const to = this.shotAtOrNull(motion.to)
    if (from === null) throw new OpError(copyOf(opsCopy).motionShot(motion.id, motion.from), { target: motion.id })
    if (to === null) throw new OpError(copyOf(opsCopy).motionShot(motion.id, motion.to), { target: motion.id })
    if (from > to)
      throw new OpError(copyOf(opsCopy).motionEnds(motion.id, motion.from, motion.to), { target: motion.id })
  }

  shotAtOrNull(id: string) {
    const at = this.list.shots.findIndex((shot) => shot.id === id)
    return at < 0 ? null : at
  }
}

function insertShot(list: Shot[], shot: Shot, after: unknown) {
  if (after === undefined) list.push(shot)
  else if (after === null) list.unshift(shot)
  else {
    const at = list.findIndex((candidate) => candidate.id === after)
    if (at < 0) throw new OpError(copyOf(opsCopy).afterMissing(String(after)))
    list.splice(at + 1, 0, shot)
  }
}

function frameRefOf(op: Op, field: string) {
  const ref = parseFrameRef(text(op, field))
  if (!ref) throw new OpError(copyOf(opsCopy).badRef(field))
  return ref
}

function shrinkMotions(draft: Draft, removedAt: number) {
  const shots = draft.list.shots
  const removed = shots[removedAt] as Shot
  for (const motion of draft.list.motions) {
    const from = draft.shotAtOrNull(motion.from)
    const to = draft.shotAtOrNull(motion.to)
    if (from === null || to === null || from > to) continue
    if (motion.from === removed.id && motion.to !== removed.id) motion.from = (shots[from + 1] as Shot).id
    else if (motion.to === removed.id && motion.from !== removed.id) motion.to = (shots[to - 1] as Shot).id
  }
}

type Handler = (draft: Draft, op: Op) => void

const HANDLERS: Record<string, Handler> = {
  add_shots(draft, op) {
    if (!Array.isArray(op.shots) || op.shots.length === 0) throw new OpError(copyOf(opsCopy).needShots)
    const taken = draft.ids()
    let after = op.after
    for (const value of op.shots) {
      const shot = draft.newShot(value, taken)
      insertShot(draft.list.shots, shot, after)
      after = shot.id
    }
  },
  update_shot(draft, op) {
    const id = text(op, 'id')
    const at = draft.shotAt(id)
    const shot = draft.list.shots[at] as Shot
    draft.check(op, shot, copyOf(opsCopy).shotPrefix(id), id)
    draft.list.shots[at] = parsed(
      Shot,
      { ...shot, ...draft.shotFields(op, id, shot) },
      copyOf(opsCopy).shotLabel(id),
      id,
    )
  },
  remove_shot(draft, op) {
    const id = text(op, 'id')
    const at = draft.shotAt(id)
    draft.check(op, draft.list.shots[at] as Shot, copyOf(opsCopy).shotPrefix(id), id)
    shrinkMotions(draft, at)
    draft.list.shots.splice(at, 1)
  },
  move_shot(draft, op) {
    const id = text(op, 'id')
    const shot = draft.shot(id)
    if (op.after === id) return
    draft.list.shots = draft.list.shots.filter((candidate) => candidate !== shot)
    insertShot(draft.list.shots, shot, op.after ?? null)
  },
  set_text(draft, op) {
    const id = text(op, 'id')
    const shot = draft.shot(id)
    draft.check(op, shot, copyOf(opsCopy).shotPrefix(id), id)
    if (typeof op.node !== 'number' || typeof op.was !== 'string' || typeof op.text !== 'string')
      throw new OpError(copyOf(opsCopy).needSetText)
    const child = typeof op.child === 'number' ? op.child : null
    const edit = setFrameText(shot.html, op.node, child, op.was, op.text)
    if (!edit.ok) throw new OpError(edit.error, { conflict: true, target: id })
    shot.html = draft.html(edit.html, copyOf(opsCopy).shotLabel(id))
  },
  set_image(draft, op) {
    const id = text(op, 'id')
    const shot = draft.shot(id)
    draft.check(op, shot, copyOf(opsCopy).shotPrefix(id), id)
    if (typeof op.node !== 'number') throw new OpError(copyOf(opsCopy).needSetImage)
    const edit = setFrameImage(shot.html, op.node, frameRefOf(op, 'ref'))
    if (!edit.ok) throw new OpError(edit.error, { conflict: true, target: id })
    shot.html = draft.html(edit.html, copyOf(opsCopy).shotLabel(id))
  },
  replace_ref(draft, op) {
    const from = frameRefOf(op, 'from')
    const to = frameRefOf(op, 'to')
    const fromText = frameRefText({ ...from, at: null })
    for (const shot of draft.list.shots)
      if (shot.html.includes(fromText))
        shot.html = draft.html(replaceFrameRef(shot.html, from, to), copyOf(opsCopy).shotLabel(shot.id))
  },
  add_motions(draft, op) {
    if (!Array.isArray(op.motions) || op.motions.length === 0) throw new OpError(copyOf(opsCopy).needMotions)
    const taken = draft.ids()
    for (const value of op.motions) draft.list.motions.push(draft.newMotion(value, taken))
  },
  update_motion(draft, op) {
    const id = text(op, 'id')
    const motion = draft.motion(id)
    draft.check(op, motion, copyOf(opsCopy).motionPrefix(id), id)
    const next = parsed(Motion, { ...motion, ...only(op, MOTION_FIELDS) }, copyOf(opsCopy).motionLabel(id), id)
    if (next.from !== motion.from || next.to !== motion.to) draft.checkSpan(next)
    Object.assign(motion, next)
  },
  remove_motion(draft, op) {
    const id = text(op, 'id')
    draft.check(op, draft.motion(id), copyOf(opsCopy).motionPrefix(id), id)
    draft.list.motions = draft.list.motions.filter((motion) => motion.id !== id)
  },
}

function checkMaterialRefs(list: ShotList, before: ShotList, materials: ReadonlySet<string>) {
  const old = new Map(before.shots.map((shot) => [shot.id, shot.html]))
  for (const shot of list.shots) {
    if (old.get(shot.id) === shot.html) continue
    for (const ref of frameRefs(shot.html))
      if (ref.kind === 'material' && !materials.has(ref.id))
        throw new OpError(copyOf(opsCopy).badMaterialRef(shot.id, ref.id), { target: shot.id })
  }
}

export function applyOps(before: ShotList, ops: readonly Op[], context: OpsContext): OpsResult {
  const draft = new Draft(before, context)
  try {
    for (const op of ops) {
      const handler = Object.hasOwn(HANDLERS, op.op) ? HANDLERS[op.op] : undefined
      if (!handler) throw new OpError(copyOf(opsCopy).noOp(String(op.op)))
      handler(draft, op)
    }
    const issues = shotListIssues(draft.list)
    if (issues.length)
      throw new OpError(
        issues
          .slice(0, 3)
          .map((issue) => issue.message)
          .join(semicolon()),
      )
    const check = checkLines(draft.list.shots, context.script, context.panelIds)
    if (check.shots.size) {
      const prior = checkLines(before.shots, context.script, context.panelIds)
      const old = new Map(before.shots.map((shot) => [shot.id, shot]))
      for (const shot of draft.list.shots) {
        const state = check.shots.get(shot.id)
        if (!state?.broken) continue
        const was = old.get(shot.id)
        if (
          prior.shots.get(shot.id)?.broken === state.broken &&
          was &&
          sameJsonValue(was.lines, shot.lines) &&
          was.startText === shot.startText &&
          was.panelId === shot.panelId
        )
          continue
        throw new OpError(copyOf(opsCopy)[state.broken](shot.id), { target: shot.id })
      }
    }
    checkMaterialRefs(draft.list, before, context.materials)
    return { ok: true, list: parsed(ShotList, draft.list, copyOf(opsCopy).shotList), removed: draft.removed }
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

export interface LastVersions {
  shot(id: string): ShotVersion | null
  motion(id: string): MotionVersion | null
}

export function stamped(before: ShotList, after: ShotList, stamp: Stamp, last: LastVersions): ShotList {
  const fresh = { version: stamp.revision, by: stamp.by, at: stamp.at }
  const trace = <T extends { version: number; by: StoryboardAuthor; at: number }>(item: T) => ({
    version: item.version,
    by: item.by,
    at: item.at,
  })
  const same = (a: object, b: object, fields: readonly string[]) =>
    sameJsonValue(only(a as Record<string, unknown>, fields), only(b as Record<string, unknown>, fields))
  const oldShots = new Map(before.shots.map((shot) => [shot.id, shot]))
  const oldMotions = new Map(before.motions.map((motion) => [motion.id, motion]))
  const shots = after.shots.map((shot) => {
    const was = oldShots.get(shot.id)
    if (was) return { ...shot, ...(same(was, shot, SHOT_FIELDS) ? trace(was) : fresh) }
    const kept = last.shot(shot.id)
    return { ...shot, ...(kept && same(kept.content, shot, SHOT_FIELDS) ? trace(kept) : fresh) }
  })
  const motions = after.motions.map((motion) => {
    const was = oldMotions.get(motion.id)
    if (was) return { ...motion, ...(same(was, motion, MOTION_FIELDS) ? trace(was) : fresh) }
    const kept = last.motion(motion.id)
    return { ...motion, ...(kept && same(kept.content, motion, MOTION_FIELDS) ? trace(kept) : fresh) }
  })
  const order = (list: ShotList) => [list.shots.map((shot) => shot.id), list.motions.map((motion) => motion.id)]
  return { shots, motions, ...(sameJsonValue(order(before), order(after)) ? trace(before) : fresh) }
}

export function isItemId(value: unknown): value is string {
  return StoryboardId.safeParse(value).success
}
