import { copyOf, type PickInfo, type ReviewEntry } from '@dfs/contracts'
import { reviewId, reviewOrder } from '@dfs/ui/lib/review-entry'
import type { Box } from '@/pick/layers'
import { reviewAgentText } from '../agent-text/editor/review'
import { actionsAgentText } from '../agent-text/timeline/actions'
export type EditorImage = { data: string; mimeType: 'image/jpeg' }

export type EditorSource =
  | { kind: 'moment' }
  | { kind: 'pick'; pick?: PickInfo; name: string; at: string | null; box: Box | null }
  | { kind: 'clip'; title: string; lines: readonly string[] }
  | { kind: 'motion'; id: string; text: string; range: string; effect: { id: string; name: string } | null }

export interface EditorComposition {
  id: string
  width: number
  height: number
  fps: number
  durationInFrames?: number
}

export interface EditorNote {
  id: number
  composition: EditorComposition
  shot?: string
  frame: number
  where: string | null
  short: string | null
  time: string
  request: string
  source: EditorSource
  image: EditorImage | null
}

export type EditorDraft = Omit<EditorNote, 'id'>

function isNote(value: unknown): value is EditorNote {
  if (!value || typeof value !== 'object') return false
  const note = value as Partial<EditorNote>
  return (
    typeof note.id === 'number' &&
    typeof note.frame === 'number' &&
    typeof note.request === 'string' &&
    typeof note.time === 'string' &&
    typeof note.composition?.id === 'string' &&
    typeof note.composition.fps === 'number' &&
    typeof note.source?.kind === 'string'
  )
}

export function parseLegacyNotes(raw: string | null): EditorNote[] {
  if (!raw) return []
  try {
    const value = JSON.parse(raw) as unknown
    return Array.isArray(value) ? sortNotes(value.filter(isNote)) : []
  } catch {
    return []
  }
}

export function sortNotes(notes: readonly EditorNote[]): EditorNote[] {
  return [...notes].sort((a, b) => a.frame - b.frame || a.id - b.id)
}

function sourceLines(note: EditorDraft) {
  const say = copyOf(reviewAgentText)
  const { source } = note
  if (source.kind === 'moment') return [say.moment]
  if (source.kind === 'pick') return [source.at ? say.pick(source.name, source.at) : say.pickNoCode(source.name)]
  if (source.kind === 'motion') return motionLines(source)
  return [
    say.clip(source.title),
    ...source.lines.filter((line) => line !== copyOf(actionsAgentText).assetHint).map((line) => `   ${line}`),
  ]
}

function motionLines(source: Extract<EditorSource, { kind: 'motion' }>) {
  const say = copyOf(reviewAgentText)
  return [
    say.motion(source.id, source.range),
    say.motionText(source.text.replace(/\s*\n\s*/g, ' ')),
    ...(source.effect ? [say.effect(source.effect.name, source.effect.id)] : []),
  ]
}

export function editorEntry(note: EditorDraft): ReviewEntry {
  const say = copyOf(reviewAgentText)
  const { composition, frame, source, shot } = note
  const motion = source.kind === 'motion' ? source : null
  const seconds = (frame / composition.fps).toFixed(2)
  const where = [
    motion
      ? say.motion(motion.id, motion.range)
      : source.kind === 'clip'
        ? source.title
        : source.kind === 'pick'
          ? source.name
          : null,
    note.short,
    note.time,
  ]
    .filter(Boolean)
    .join(' · ')
  const target = { composition, frame, shot }
  const key = reviewId()
  return {
    key,
    plugin: 'editor',
    targets: [motion?.id ?? shot ?? composition.id],
    text: note.request,
    where,
    params: { review: JSON.stringify(target) },
    group: motion ? 2 : 3,
    heading: motion ? say.motions : say.sample,
    order: frame,
    cluster: motion ? `motion:${motion.id}` : `frame:${composition.id}:${frame}`,
    instructions: {
      order: reviewOrder(),
      sample: say.intro,
      ...(source.kind === 'clip' ? { asset: copyOf(actionsAgentText).assetHint } : {}),
      ...(motion?.effect ? { effect: say.effectIntro } : {}),
    },
    detail: [
      say.composition(composition.id),
      note.where,
      say.seconds(seconds),
      ...sourceLines(note),
      source.kind === 'pick' && source.pick ? JSON.stringify(source.pick) : null,
    ]
      .filter(Boolean)
      .join('\n'),
    focused: source.kind === 'pick',
    missing: say.missing,
    capture: JSON.stringify({ ...target, key, box: source.kind === 'pick' ? source.box : null }),
    ...(note.image ? { image: note.image } : {}),
  }
}

export function matchesTarget(
  target: Pick<EditorDraft, 'composition' | 'frame' | 'shot'>,
  current: EditorComposition,
  shot?: string,
) {
  const { composition, frame } = target
  return (
    composition.id === current.id &&
    composition.fps === current.fps &&
    composition.width === current.width &&
    composition.height === current.height &&
    (composition.durationInFrames === undefined || composition.durationInFrames === current.durationInFrames) &&
    Number.isInteger(frame) &&
    frame >= 0 &&
    frame < (current.durationInFrames ?? 0) &&
    (!target.shot || target.shot === shot)
  )
}
