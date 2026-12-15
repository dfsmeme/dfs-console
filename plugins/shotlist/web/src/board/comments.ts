import {
  copyOf as agentCopy,
  ambientLanguage,
  copyOf,
  type Language,
  listSeparator,
  type ReviewEntry,
} from '@dfs/contracts'
import type { CommentTarget } from '@dfs/ui/components/comment-dialog'
import type { Comment, CommentEffect } from '@dfs/ui/lib/kept-comments'
import { reviewId, reviewOrder } from '@dfs/ui/lib/review-entry'
import type { MotionView, ShotListState, SnapshotBox } from '../../../shared/api'
import { commentsAgentText } from '../agent-text/board/comments'
import { handOffCopy } from '../copy/board/hand-off'
import { findMotion, findShot, lineMap, shotPanels, shotVoice } from './format'
import { shotCode } from './shot-names'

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
  const shots = ids.flatMap((id) => {
    const found = findShot(state, id)
    return found ? [shotCode(found.at)] : []
  })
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

export function reviewEntry(comment: Omit<ShotComment, 'id'>, state: ShotListState): ReviewEntry {
  const ids = [...comment.targets]
  const first = ids[0] ?? ''
  const shot = findShot(state, first)?.shot
  const motion = findMotion(state, first)
  const drawn = ids.filter((id) => findShot(state, id)?.shot.hasHtml)
  const capture = drawn[0]
    ? JSON.stringify({
        shot: drawn[0],
        frame: findShot(state, drawn[0])?.shot.frame,
        boxes: comment.spot?.box ? [{ ...comment.spot.box, label: first }] : [],
      })
    : undefined
  const detail = ids.map((id) => {
    const found = targetLines(state, id, comment.spot ?? null)
    return found ? say().groupItem(found.head, found.now) : id
  })
  if (comment.effect) detail.push(effectLine(comment.effect))
  return {
    key: reviewId(),
    plugin: 'shotlist',
    targets: ids,
    text: comment.text,
    where: commentWhere(state, ids),
    params: { shot: first },
    group: 2,
    heading: say().heading,
    order: shot?.number ?? (motion?.span?.from ?? 0) + 1,
    cluster: motion ? `motion:${first}` : `shot:${first}`,
    instructions: {
      order: reviewOrder(),
      design: say().intro,
      ...(comment.effect ? { effect: say().effectIntro } : {}),
    },
    detail: detail.join('\n'),
    focused: Boolean(comment.spot),
    capture,
    missing: drawn.length ? say().noImages(drawn.join(say().list)) : undefined,
  }
}
