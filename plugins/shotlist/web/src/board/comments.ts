import {
  copyOf as agentCopy,
  ambientLanguage,
  COMPOSE_TEXT_LIMIT,
  copyOf,
  type Language,
  listSeparator,
  VIEW_IMAGE_LIMIT,
} from '@dfs/contracts'
import type { CommentTarget } from '@dfs/ui/components/comment-dialog'
import type { ComposedText } from '@dfs/ui/lib/compose'
import type { Comment, CommentEffect } from '@dfs/ui/lib/kept-comments'
import type { MotionView, ShotListState, SnapshotBox } from '../../../shared/api'
import { commentsAgentText } from '../agent-text/board/comments'
import { handOffCopy } from '../copy/board/hand-off'
import { findMotion, findShot, lineMap, shotPanels, shotVoice } from './format'

const say = () => agentCopy(commentsAgentText)

const CONTENT_LIMIT = 300

export interface PickedSpot {
  node: number | null
  name: string
  text: string
  tag: string
  box: Omit<SnapshotBox, 'label'> | null
}

export type ShotComment = Comment & { spot?: PickedSpot | null }

export function effectLine(effect: CommentEffect) {
  return say().effect(effect.name, effect.id)
}

export function spotText(spot: PickedSpot) {
  const text = spot.text ? say().spotText(spot.text) : ''
  return say().spot(spot.name, spot.tag, text)
}

function clipped(text: string) {
  const flat = text.replace(/\s*\n\s*/g, ' ').trim()
  return flat.length > CONTENT_LIMIT ? `${flat.slice(0, CONTENT_LIMIT)}…` : flat
}

export function spanText(motion: Pick<MotionView, 'span'>) {
  return motion.span ? say().span(motion.span.from + 1, motion.span.to + 1) : say().spanLost
}

function shotNow(state: ShotListState, id: string) {
  const found = findShot(state, id)
  if (!found) return null
  const { shot } = found
  const voice = shotVoice(lineMap(state), shot)
  const panels = shotPanels(state, shot).map((panel) => panel.number)
  return [
    voice ? say().voice(clipped(voice)) : say().noVoice(shot.seconds ?? '?'),
    panels.length ? say().panels(panels.join(say().list)) : '',
    shot.hasHtml ? say().keyframe : say().noKeyframe,
    shot.motions.length ? say().motions(shot.motions.join(say().list)) : '',
  ]
    .filter(Boolean)
    .join(say().part)
}

function motionNow(motion: MotionView) {
  const effect = motion.effect ? say().attached(motion.effect.name ?? motion.effect.id, motion.effect.id) : ''
  return say().motionNow(clipped(motion.text), effect)
}

export function commentWhere(state: ShotListState, ids: readonly string[], language: Language = ambientLanguage()) {
  const copy = copyOf(handOffCopy, language)
  const separator = listSeparator(language)
  const shots = ids.flatMap((id) => findShot(state, id)?.shot.number ?? [])
  const motions = ids.filter((id) => findMotion(state, id))
  const parts = [
    shots.length ? copy.shots(shots.join(separator)) : '',
    motions.length ? copy.motions(motions.join(separator)) : '',
  ].filter(Boolean)
  return parts.join(copy.and) || ids.join(separator)
}

export function commentPreview(state: ShotListState, id: string): CommentTarget | null {
  const found = findShot(state, id)
  if (found) return { id, number: String(found.shot.number), text: shotVoice(lineMap(state), found.shot) }
  const motion = findMotion(state, id)
  return motion ? { id, number: motion.id, text: motion.text } : null
}

function targetLines(state: ShotListState, id: string, spot: PickedSpot | null) {
  const found = findShot(state, id)
  if (found) {
    const where = spot ? say().onFrame(spotText(spot)) : ''
    return { head: say().shotHead(found.shot.number, found.shot.id, where), now: shotNow(state, id) ?? '' }
  }
  const motion = findMotion(state, id)
  if (!motion) return null
  return { head: say().motionHead(motion.id, spanText(motion)), now: motionNow(motion) }
}

function spaced(text: string) {
  return /\d$/.test(text) ? `${text} ` : text
}

function commentLines(comment: ShotComment, index: number, state: ShotListState) {
  const text = comment.text.replace(/\n/g, '\n   ')
  const effect = comment.effect ? [`   ${effectLine(comment.effect)}`] : []
  const found = comment.targets.flatMap((id) => targetLines(state, id, comment.spot ?? null) ?? [])
  const [only] = found
  if (found.length === 1 && only)
    return [say().single(index + 1, only.head), `   ${text}`, ...effect, say().now(only.now)]
  return [
    say().group(index + 1, spaced(commentWhere(state, comment.targets))),
    `   ${text}`,
    ...effect,
    ...found.map((item) => say().groupItem(item.head, item.now)),
  ]
}

export interface SnapshotPlan {
  shot: string
  boxes: SnapshotBox[]
}

export function snapshotPlans(comments: readonly ShotComment[], state: ShotListState): SnapshotPlan[] {
  const plans = new Map<string, SnapshotPlan>()
  comments.forEach((comment, index) => {
    for (const id of comment.targets) {
      if (!findShot(state, id)?.shot.hasHtml) continue
      const plan = plans.get(id) ?? { shot: id, boxes: [] }
      if (comment.spot?.box) plan.boxes.push({ ...comment.spot.box, label: String(index + 1) })
      plans.set(id, plan)
    }
  })
  return [...plans.values()].slice(0, VIEW_IMAGE_LIMIT)
}

function drawnShots(state: ShotListState, ids: readonly string[]) {
  return ids.flatMap((id) => (findShot(state, id)?.shot.hasHtml ? [id] : []))
}

export function commentsText(
  comments: readonly ShotComment[],
  state: ShotListState,
  snapshots: readonly string[],
): ComposedText {
  const gone = comments.filter((comment) =>
    comment.targets.some((id) => !findShot(state, id) && !findMotion(state, id)),
  )
  if (gone.length) return { ok: false, error: copyOf(handOffCopy).commentsGone }
  const lines = comments.map((comment, index) => commentLines(comment, index, state).join('\n'))
  const drawn = [...new Set(comments.flatMap((comment) => drawnShots(state, comment.targets)))]
  const label = (id: string) => findShot(state, id)?.shot.number ?? id
  const order = snapshots.map((shot, index) => say().image(index + 1, label(shot)))
  const left = drawn.filter((id) => !snapshots.includes(id))
  const images = [
    order.length ? say().images(order.join(say().comma)) : '',
    left.length ? say().noImages(left.map(label).join(say().list)) : '',
  ].join('')
  const intro = comments.some((comment) => comment.effect) ? `${say().intro}${say().effectIntro}` : say().intro
  const text = [intro, lines.join('\n'), images].filter(Boolean).join('\n\n')
  if (text.length > COMPOSE_TEXT_LIMIT) return { ok: false, error: copyOf(handOffCopy).commentsTooLong }
  const first = comments[0] ? commentWhere(state, comments[0].targets) : ''
  return { ok: true, title: copyOf(handOffCopy).commentsTitle(first, comments.length), text }
}
