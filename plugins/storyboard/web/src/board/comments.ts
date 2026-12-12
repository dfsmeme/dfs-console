import {
  copyOf as agentCopy,
  ambientLanguage,
  COMPOSE_TEXT_LIMIT,
  copyOf,
  type Language,
  listSeparator,
  segmentText,
} from '@dfs/contracts'
import type { CommentTarget } from '@dfs/ui/components/comment-dialog'
import type { ComposedText } from '@dfs/ui/lib/compose'
import type { Comment, CommentEffect } from '@dfs/ui/lib/kept-comments'
import type { PanelView } from '../../../shared/api'
import { commentsAgentText } from '../agent-text/board/comments'
import { handOffCopy } from '../copy/board/hand-off'
import { findPanel, materialName, voiceOf } from './format'

const say = () => agentCopy(commentsAgentText)

export type { Comment, CommentEffect } from '@dfs/ui/lib/kept-comments'

const commentsIntro = () => say().k33

const effectIntro = () => say().k32

const CONTENT_LIMIT = 300

export function effectLine(effect: CommentEffect) {
  return say().k31(effect.name, effect.id)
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
    voice ? say().k26(clipped(voice)) : '',
    panel.visual ? say().k24(clipped(panel.visual)) : '',
    materials.length ? say().k36(clipped(materials.join(say().k23))) : '',
    panel.notes ? say().k22(clipped(panel.notes)) : '',
  ]
    .filter(Boolean)
    .join(say().k19)
}

export function commentWhere(
  panels: readonly PanelView[],
  ids: readonly string[],
  language: Language = ambientLanguage(),
) {
  const copy = copyOf(handOffCopy, language)
  const separator = listSeparator(language)
  const rows = ids.flatMap((id) => findPanel(panels, id) ?? [])
  return rows.length ? copy.rows(rows.map((row) => row.at + 1).join(separator)) : ids.join(separator)
}

function targetLines(panels: readonly PanelView[], id: string) {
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
  const found = comment.targets.flatMap((id) => targetLines(panels, id) ?? [])
  const [only] = found
  if (found.length === 1 && only) return [say().k6(index + 1, only.head), `   ${text}`, ...effect, say().k5(only.now)]
  return [
    say().k4(index + 1, spaced(commentWhere(panels, comment.targets))),
    `   ${text}`,
    ...effect,
    ...found.map((item) => say().k3(item.head, item.now)),
  ]
}

export function commentsText(comments: readonly Comment[], panels: readonly PanelView[]): ComposedText {
  const gone = comments.filter((comment) => comment.targets.some((id) => !findPanel(panels, id)))
  if (gone.length) return { ok: false, error: copyOf(handOffCopy).commentsGone }
  const lines = comments.map((comment, index) => commentLines(comment, index, panels).join('\n'))
  const intro = comments.some((comment) => comment.effect) ? `${commentsIntro()}${effectIntro()}` : commentsIntro()
  const text = [intro, lines.join('\n')].join('\n\n')
  if (text.length > COMPOSE_TEXT_LIMIT) return { ok: false, error: copyOf(handOffCopy).commentsTooLong }
  const first = comments[0] ? commentWhere(panels, comments[0].targets) : ''
  return { ok: true, title: copyOf(handOffCopy).commentsTitle(first, comments.length), text }
}

export function commentPreview(panels: readonly PanelView[], id: string): CommentTarget | null {
  const found = findPanel(panels, id)
  if (!found) return null
  const { panel, at } = found
  return { id, number: String(at + 1), text: voiceOf(panel) || panel.visual || panel.name }
}
