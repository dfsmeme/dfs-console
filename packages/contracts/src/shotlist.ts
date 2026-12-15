import { z } from 'zod'
import { CONTRACTS_COPY } from './copy.ts'
import { EffectId } from './effects.ts'
import { copyOf } from './i18n.ts'
import { LINES_PER_PANEL_LIMIT, type PanelLine, STORYBOARD_TEXT_LIMIT, StoryboardId, Trace } from './storyboard.ts'

export const SHOTLIST_PLUGIN_ID = 'shotlist'
export const SHOTLIST_SHOT_PARAM = 'shot'
export const SHOTLIST_PICK_PARAM = 'pick'
export const EDITOR_SHOT_PARAM = 'shot'
export const SHOT_MARKER_PREFIX = 'shot:'
export const MOTION_MARKER_PREFIX = 'motion:'
export const MOTION_END_SUFFIX = ':end'

export const SHOTS_LIMIT = 1000
export const MOTIONS_LIMIT = 3000
export const SHOT_LINES_LIMIT = LINES_PER_PANEL_LIMIT * 4
export const FRAME_HTML_LIMIT = 200_000
export const SHOT_SECONDS_MAX = 3600

const MotionText = z
  .string()
  .trim()
  .min(1, { error: () => copyOf(CONTRACTS_COPY).shotlist.motionEmpty })
  .max(STORYBOARD_TEXT_LIMIT, { error: () => copyOf(CONTRACTS_COPY).storyboard.textLimit(STORYBOARD_TEXT_LIMIT) })

export const ShotContent = z.object({
  startText: z.string().trim().min(1).max(STORYBOARD_TEXT_LIMIT).optional(),
  panelId: StoryboardId.optional(),
  lines: z
    .array(StoryboardId)
    .max(SHOT_LINES_LIMIT, { error: () => copyOf(CONTRACTS_COPY).shotlist.shotLinesLimit(SHOT_LINES_LIMIT) })
    .default([]),
  seconds: z
    .number()
    .positive({ error: () => copyOf(CONTRACTS_COPY).storyboard.secondsPositive })
    .max(SHOT_SECONDS_MAX, { error: () => copyOf(CONTRACTS_COPY).storyboard.secondsMax(SHOT_SECONDS_MAX) })
    .nullable()
    .default(null),
  html: z
    .string()
    .max(FRAME_HTML_LIMIT, { error: () => copyOf(CONTRACTS_COPY).shotlist.frameLimit(FRAME_HTML_LIMIT) })
    .default(''),
})

export type ShotContent = z.infer<typeof ShotContent>

export const SHOT_FIELDS = [
  'lines',
  'startText',
  'panelId',
  'seconds',
  'html',
] as const satisfies readonly (keyof ShotContent)[]

export const Shot = ShotContent.extend({ id: StoryboardId, ...Trace })

export type Shot = z.infer<typeof Shot>

export const MotionContent = z.object({
  from: StoryboardId,
  to: StoryboardId,
  text: MotionText,
  effect: EffectId.nullable().default(null),
})

export type MotionContent = z.infer<typeof MotionContent>

export const MOTION_FIELDS = ['from', 'to', 'text', 'effect'] as const satisfies readonly (keyof MotionContent)[]

export const Motion = MotionContent.extend({ id: StoryboardId, ...Trace })

export type Motion = z.infer<typeof Motion>

export const ShotList = z.object({
  shots: z
    .array(Shot)
    .max(SHOTS_LIMIT, { error: () => copyOf(CONTRACTS_COPY).shotlist.shotsLimit(SHOTS_LIMIT) })
    .default([]),
  motions: z
    .array(Motion)
    .max(MOTIONS_LIMIT, { error: () => copyOf(CONTRACTS_COPY).shotlist.motionsLimit(MOTIONS_LIMIT) })
    .default([]),
  ...Trace,
})

export type ShotList = z.infer<typeof ShotList>

export interface ShotListIssue {
  message: string
}

export function shotListIssues(list: Pick<ShotList, 'shots' | 'motions'>): ShotListIssue[] {
  const copy = copyOf(CONTRACTS_COPY).shotlist
  const issues: ShotListIssue[] = []
  const ids = new Set<string>()
  const claim = (id: string, what: string) => {
    if (ids.has(id)) issues.push({ message: copy.idRepeated(what, id) })
    ids.add(id)
  }
  const covered = new Map<string, string>()
  let previous: Shot | undefined
  for (const shot of list.shots) {
    claim(shot.id, copy.shot)
    if (shot.lines.length && shot.seconds !== null) issues.push({ message: copy.linesAndSeconds(shot.id) })
    if (shot.panelId && shot.lines.length) issues.push({ message: copy.panelOnVoice(shot.id) })
    const first = shot.lines[0]
    const joins = first && previous?.lines.at(-1) === first
    if (shot.startText && !joins) issues.push({ message: copy.noPrevious(shot.id) })
    for (const [index, line] of shot.lines.entries()) {
      const other = covered.get(line)
      if (other !== undefined && !(index === 0 && joins && shot.startText))
        issues.push({ message: copy.lineInTwoShots(line, other, shot.id) })
      covered.set(line, shot.id)
    }
    previous = shot
  }
  for (const motion of list.motions) claim(motion.id, copy.motion)
  return issues
}

export function shotNumber(at: number) {
  return at + 1
}

export interface MotionSpan {
  from: number
  to: number
}

export function motionSpan(shots: readonly { id: string }[], motion: Pick<MotionContent, 'from' | 'to'>) {
  const from = shots.findIndex((shot) => shot.id === motion.from)
  const to = shots.findIndex((shot) => shot.id === motion.to)
  if (from < 0 || to < 0 || from > to) return null
  return { from, to } satisfies MotionSpan
}

export interface Seam {
  after: string
  before: string
  motions: string[]
}

export function seamsOf(list: Pick<ShotList, 'shots' | 'motions'>): Seam[] {
  const spans = list.motions.flatMap((motion) => {
    const span = motionSpan(list.shots, motion)
    return span ? [{ id: motion.id, ...span }] : []
  })
  return list.shots.slice(1).map((shot, at) => ({
    after: (list.shots[at] as { id: string }).id,
    before: shot.id,
    motions: spans.filter((span) => span.from === at && span.to === at + 1).map((span) => span.id),
  }))
}

export function openSeams(list: Pick<ShotList, 'shots' | 'motions'>) {
  return seamsOf(list).filter((seam) => seam.motions.length === 0)
}

export interface ScriptLine {
  id: string
  text: string
  panel: string
}

export interface ShotLineState {
  lost: string[]
  broken: 'gap' | 'order' | 'start' | 'ambiguous' | 'panel' | null
}

export interface LineCheck {
  uncovered: ScriptLine[]
  shots: Map<string, ShotLineState>
  panels: Map<string, string[]>
  starts: Map<string, number>
  emptyPanels: string[]
}

export function scriptLines(panels: readonly { id: string; lines: readonly Pick<PanelLine, 'id' | 'text'>[] }[]) {
  return panels.flatMap((panel) => panel.lines.map((line) => ({ id: line.id, text: line.text, panel: panel.id })))
}

type Placement = Pick<Shot, 'id' | 'lines' | 'startText' | 'panelId'>

export function checkLines(
  shots: readonly Placement[],
  script: readonly ScriptLine[],
  panelIds: readonly string[] = [...new Set(script.map((line) => line.panel))],
): LineCheck {
  const at = new Map(script.map((line, index) => [line.id, index]))
  const byId = new Map(script.map((line) => [line.id, line]))
  const covered = new Set(shots.flatMap((shot) => shot.lines))
  const result: LineCheck = {
    uncovered: script.filter((line) => !covered.has(line.id)),
    shots: new Map(),
    panels: new Map(),
    starts: new Map(),
    emptyPanels: [],
  }
  const known = new Set(panelIds)
  const leading: string[] = []
  let lastPanel: string | undefined
  let last = -1
  for (const [index, shot] of shots.entries()) {
    const places = shot.lines.flatMap((line) => (at.has(line) ? [at.get(line) as number] : []))
    const lost = shot.lines.filter((line) => !at.has(line))
    const sorted = places.every((place, i) => i === 0 || place > (places[i - 1] as number))
    const gap = sorted && places.some((place, i) => i > 0 && place !== (places[i - 1] as number) + 1)
    const before = places.length > 0 && (places[0] as number) < last
    let broken: ShotLineState['broken'] = !sorted || before ? 'order' : gap ? 'gap' : null
    if (places.length) last = Math.max(last, ...places)
    const previous = shots[index - 1]
    if (shot.startText) {
      const first = shot.lines[0]
      const text = first && byId.get(first)?.text
      const pos = text ? text.indexOf(shot.startText) : -1
      const start = previous && previous.lines.length === 1 ? (result.starts.get(previous.id) ?? 0) : 0
      if (text && pos >= 0 && text.lastIndexOf(shot.startText) !== pos) broken = 'ambiguous'
      else if (
        !text ||
        !previous ||
        previous.lines.at(-1) !== first ||
        pos <= start ||
        !/[\p{L}\p{N}]/u.test(text.slice(start, pos)) ||
        !/^[\p{L}\p{N}]/u.test(shot.startText)
      )
        broken = 'start'
      else result.starts.set(shot.id, pos)
    }
    let panels = [...new Set(shot.lines.flatMap((id) => byId.get(id)?.panel ?? []))]
    if (!shot.lines.length) {
      if (shot.panelId) {
        if (known.has(shot.panelId)) panels = [shot.panelId]
        else broken = 'panel'
      } else if (lastPanel) panels = [lastPanel]
      else leading.push(shot.id)
    }
    result.panels.set(shot.id, panels)
    if (panels.length) {
      for (const id of leading) result.panels.set(id, panels.slice(0, 1))
      leading.length = 0
      lastPanel = panels.at(-1)
    }
    if (lost.length || broken) result.shots.set(shot.id, { lost, broken })
  }
  const assigned = new Set([...result.panels.values()].flat())
  const spoken = new Set(script.map((line) => line.panel))
  result.emptyPanels = panelIds.filter((id) => !spoken.has(id) && !assigned.has(id))
  return result
}

export function shotsInPanel<T extends { panels: readonly string[] }>(shots: readonly T[], panel: string) {
  return shots.filter((shot) => shot.panels.includes(panel))
}

export const SHOTLIST_SHOTS_PATH = 'api/shots'
export const ShotThumbQuery = z.object({
  id: StoryboardId,
  k: z.string().regex(/^[0-9a-f]{1,64}$/),
  w: z.coerce.number().int().min(1).max(2000),
})
export type ShotThumbQuery = z.infer<typeof ShotThumbQuery>
export const shotThumbPath = ({ id, k, w }: ShotThumbQuery) => `api/frames/${id}/thumb?k=${k}&w=${w}`

export const SHOTLIST_SNAPSHOTS_PATH = 'api/snapshots'

export const ShotListSnapshotRequest = z.object({
  shot: z.string().min(1).max(100),
  version: z.int().positive().nullish(),
})

export type ShotListSnapshotRequest = z.infer<typeof ShotListSnapshotRequest>

export const ShotListSnapshotResponse = z.discriminatedUnion('ok', [
  z.object({
    ok: z.literal(true),
    data: z.string().min(1),
    mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
  }),
  z.object({ ok: z.literal(false), error: z.string() }),
])

export type ShotListSnapshotResponse = z.infer<typeof ShotListSnapshotResponse>

export const ShotTime = z.object({
  start: z.number(),
  end: z.number(),
  estimated: z.boolean(),
  spans: z.array(z.object({ panel: z.string(), start: z.number(), end: z.number() })),
})

export type ShotTime = z.infer<typeof ShotTime>

export const ShotListShotBrief = z.object({
  id: z.string(),
  number: z.int().positive(),
  lines: z.array(z.string()),
  voiceover: z.string(),
  panels: z.array(z.string()),
  seconds: z.number().nullable(),
  time: ShotTime.optional(),
  thumb: z.string().optional(),
})

export type ShotListShotBrief = z.infer<typeof ShotListShotBrief>

export const ShotListMotionBrief = z.object({
  id: z.string(),
  from: z.string(),
  to: z.string(),
  text: z.string(),
})

export type ShotListMotionBrief = z.infer<typeof ShotListMotionBrief>

export const ShotListPanelBrief = z.object({
  id: z.string(),
  number: z.int().positive(),
  name: z.string(),
})

export type ShotListPanelBrief = z.infer<typeof ShotListPanelBrief>

export const ShotListBrief = z.object({
  shots: z.array(ShotListShotBrief),
  motions: z.array(ShotListMotionBrief),
  panels: z.array(ShotListPanelBrief),
  problem: z.string().nullable(),
})

export type ShotListBrief = z.infer<typeof ShotListBrief>

export function shotMarkerName(shotId: string) {
  return `${SHOT_MARKER_PREFIX}${shotId}`
}

export function shotOfMarker(name: string): string | null {
  if (!name.startsWith(SHOT_MARKER_PREFIX)) return null
  const id = name.slice(SHOT_MARKER_PREFIX.length)
  return StoryboardId.safeParse(id).success ? id : null
}

export function motionMarkerName(motionId: string) {
  return `${MOTION_MARKER_PREFIX}${motionId}`
}

export function motionEndMarkerName(motionId: string) {
  return `${MOTION_MARKER_PREFIX}${motionId}${MOTION_END_SUFFIX}`
}

export function motionOfMarker(name: string): { id: string; end: boolean } | null {
  if (!name.startsWith(MOTION_MARKER_PREFIX)) return null
  const rest = name.slice(MOTION_MARKER_PREFIX.length)
  const end = rest.endsWith(MOTION_END_SUFFIX)
  const id = end ? rest.slice(0, -MOTION_END_SUFFIX.length) : rest
  return StoryboardId.safeParse(id).success ? { id, end } : null
}
