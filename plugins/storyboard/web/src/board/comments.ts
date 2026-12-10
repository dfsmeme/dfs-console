import {
  copyOf as agentCopy,
  ambientLanguage,
  COMPOSE_TEXT_LIMIT,
  copyOf,
  type Language,
  listSeparator,
  segmentText,
  VIEW_IMAGE_LIMIT,
} from '@dfs/contracts'
import type { PanelView, SnapshotBox } from '../../../shared/api'
import { commentsAgentText } from '../agent-text/board/comments'
import { handOffCopy } from '../copy/board/hand-off'
import { type FoundShot, findPanel, findShot, materialName, shotVoice, voiceOf } from './format'

const say = () => agentCopy(commentsAgentText)

export interface PickedSpot {
  node: number | null
  name: string
  text: string
  tag: string
  box: Omit<SnapshotBox, 'label'> | null
}

export interface CommentEffect {
  id: string
  name: string
}

export interface Comment {
  id: number
  targets: readonly string[]
  spot: PickedSpot | null
  text: string
  effect?: CommentEffect | null
}

const commentsIntro = () => say().k33

const effectIntro = () => say().k32

const CONTENT_LIMIT = 300

export function effectLine(effect: CommentEffect) {
  return say().k31(effect.name, effect.id)
}

export function spotText(spot: PickedSpot) {
  const text = spot.text ? say().k30(spot.text) : ''
  return say().k29(spot.name, spot.tag, text)
}

export interface SnapshotPlan {
  shot: string
  boxes: SnapshotBox[]
}

export function snapshotPlans(comments: readonly Comment[], panels: readonly PanelView[]): SnapshotPlan[] {
  const plans = new Map<string, SnapshotPlan>()
  comments.forEach((comment, index) => {
    for (const id of comment.targets) {
      if (!findShot(panels, id)?.shot.hasHtml) continue
      const plan = plans.get(id) ?? { shot: id, boxes: [] }
      if (comment.spot?.box) plan.boxes.push({ ...comment.spot.box, label: String(index + 1) })
      plans.set(id, plan)
    }
  })
  return [...plans.values()].slice(0, VIEW_IMAGE_LIMIT)
}

function clipped(text: string) {
  const flat = text.replace(/\s*\n\s*/g, ' ').trim()
  return flat.length > CONTENT_LIMIT ? `${flat.slice(0, CONTENT_LIMIT)}…` : flat
}

export function contentText(panel: PanelView) {
  const voice = voiceOf(panel)
  const materials = panel.materials.map((material) => {
    if (!material.ref) return say().k28(material.what)
    const segment = material.segment ? ` ${segmentText(material.segment)}` : ''
    const doubt = material.doubt ? say().k27(material.doubt) : ''
    return `${materialName(material)}${segment}${doubt}`
  })
  return [
    voice ? say().k26(clipped(voice)) : say().k25(panel.seconds ?? '?'),
    panel.visual ? say().k24(clipped(panel.visual)) : '',
    materials.length ? say().k36(clipped(materials.join(say().k23))) : '',
    panel.notes ? say().k22(clipped(panel.notes)) : '',
    panel.shots.length ? say().k21(panel.shots.length) : say().k20,
  ]
    .filter(Boolean)
    .join(say().k19)
}

export function shotContentText({ panel, shot }: Pick<FoundShot, 'panel' | 'shot'>) {
  const voice = shotVoice(panel, shot)
  return [
    voice ? say().k18(clipped(voice)) : say().k17,
    shot.motion ? say().k16(clipped(shot.motion)) : '',
    shot.transition ? say().k15(clipped(shot.transition)) : '',
    shot.hasHtml ? say().k14 : say().k13,
  ]
    .filter(Boolean)
    .join(say().k12)
}

export function commentWhere(
  panels: readonly PanelView[],
  ids: readonly string[],
  language: Language = ambientLanguage(),
) {
  const copy = copyOf(handOffCopy, language)
  const separator = listSeparator(language)
  const shots = ids.flatMap((id) => findShot(panels, id) ?? [])
  const rows = ids.flatMap((id) => findPanel(panels, id) ?? [])
  const parts = [
    rows.length ? copy.rows(rows.map((row) => row.at + 1).join(separator)) : '',
    shots.length ? copy.shots(shots.map((item) => item.shot.number).join(separator)) : '',
  ].filter(Boolean)
  return parts.join(copy.and) || ids.join(separator)
}

function targetLines(panels: readonly PanelView[], id: string, spot: PickedSpot | null) {
  const shot = findShot(panels, id)
  if (shot) {
    const where = spot ? say().k11(spotText(spot)) : ''
    return {
      head: say().k10(shot.panelAt + 1, shot.shotAt + 1, shot.shot.number, shot.shot.id, where),
      now: say().k9(shotContentText(shot), shot.panelAt + 1, contentText(shot.panel)),
    }
  }
  const found = findPanel(panels, id)
  if (!found) return null
  const name = found.panel.name ? say().k8(found.panel.name) : ''
  return {
    head: say().k7(found.at + 1, name, found.panel.id),
    now: contentText(found.panel),
  }
}

function spaced(text: string) {
  return /\d$/.test(text) ? `${text} ` : text
}

function commentLines(comment: Comment, index: number, panels: readonly PanelView[]) {
  const text = comment.text.replace(/\n/g, '\n   ')
  const effect = comment.effect ? [`   ${effectLine(comment.effect)}`] : []
  const found = comment.targets.flatMap((id) => targetLines(panels, id, comment.spot) ?? [])
  const [only] = found
  if (found.length === 1 && only) return [say().k6(index + 1, only.head), `   ${text}`, ...effect, say().k5(only.now)]
  return [
    say().k4(index + 1, spaced(commentWhere(panels, comment.targets))),
    `   ${text}`,
    ...effect,
    ...found.map((item) => say().k3(item.head, item.now)),
  ]
}

export type ComposedText = { ok: true; title: string; text: string } | { ok: false; error: string }

function drawnShots(panels: readonly PanelView[], ids: readonly string[]) {
  return ids.flatMap((id) => {
    const shot = findShot(panels, id)
    if (shot) return shot.shot.hasHtml ? [shot.shot.id] : []
    return (findPanel(panels, id)?.panel.shots ?? []).filter((item) => item.hasHtml).map((item) => item.id)
  })
}

export function commentsText(
  comments: readonly Comment[],
  panels: readonly PanelView[],
  snapshots: readonly string[],
): ComposedText {
  const gone = comments.filter((comment) =>
    comment.targets.some((id) => !findShot(panels, id) && !findPanel(panels, id)),
  )
  if (gone.length) return { ok: false, error: copyOf(handOffCopy).commentsGone }
  const lines = comments.map((comment, index) => commentLines(comment, index, panels).join('\n'))
  const drawn = [...new Set(comments.flatMap((comment) => drawnShots(panels, comment.targets)))]
  const label = (id: string) => findShot(panels, id)?.shot.number ?? id
  const order = snapshots.map((shot, index) => say().k2(index + 1, label(shot)))
  const left = drawn.filter((id) => !snapshots.includes(id))
  const images = [
    order.length ? say().k35(order.join(say().k1)) : '',
    left.length ? say().k34(left.map(label).join(say().k0)) : '',
  ].join('')
  const intro = comments.some((comment) => comment.effect) ? `${commentsIntro()}${effectIntro()}` : commentsIntro()
  const text = [intro, lines.join('\n'), images].filter(Boolean).join('\n\n')
  if (text.length > COMPOSE_TEXT_LIMIT) return { ok: false, error: copyOf(handOffCopy).commentsTooLong }
  const first = comments[0] ? commentWhere(panels, comments[0].targets) : ''
  return { ok: true, title: copyOf(handOffCopy).commentsTitle(first, comments.length), text }
}
