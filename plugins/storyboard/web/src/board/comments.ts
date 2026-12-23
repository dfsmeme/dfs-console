import {
  copyOf as agentCopy,
  ambientLanguage,
  copyOf,
  type Language,
  listSeparator,
  type ReviewEntry,
  segmentText,
} from '@dfs/contracts'
import type { CommentTarget } from '@dfs/ui/components/comment-dialog'
import type { Comment, CommentEffect } from '@dfs/ui/lib/kept-comments'
import { reviewId, reviewOrder } from '@dfs/ui/lib/review-entry'
import type { PanelView } from '../../../shared/api'
import { commentsAgentText } from '../agent-text/board/comments'
import { handOffCopy } from '../copy/board/hand-off'
import { findPanel, materialName, panelCode, voiceOf } from './format'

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
    if (!material.ref) return `${say().k28(material.what)}${material.make ? say().make(material.make) : ''}`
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
  if (!ids.length) return copy.whole
  const separator = listSeparator(language)
  const rows = ids.flatMap((id) => findPanel(panels, id) ?? [])
  return rows.length ? copy.rows(rows.map((row) => panelCode(row.at)).join(separator)) : ids.join(separator)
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

export function reviewEntry(comment: Omit<Comment, 'id'>, panels: readonly PanelView[]): ReviewEntry {
  const ids = [...comment.targets]
  const first = ids[0] ?? ''
  const detail = ids.map((id) => {
    const found = targetLines(panels, id)
    return found ? say().k3(found.head, found.now) : id
  })
  if (!ids.length) detail.push(say().whole)
  if (comment.effect) detail.push(effectLine(comment.effect))
  return {
    key: reviewId(),
    plugin: 'storyboard',
    targets: ids,
    text: comment.text,
    where: `${say().heading} · ${commentWhere(panels, ids)}`,
    params: first ? { panel: first } : {},
    group: 1,
    heading: say().heading,
    order: first ? (findPanel(panels, first)?.at ?? 0) : -1,
    cluster: first ? `panel:${first}` : 'board',
    instructions: {
      order: reviewOrder(),
      panels: commentsIntro(),
      ...(comment.effect ? { effect: effectIntro() } : {}),
    },
    detail: detail.join('\n'),
    focused: false,
  }
}

export function commentPreview(panels: readonly PanelView[], id: string): CommentTarget | null {
  const found = findPanel(panels, id)
  if (!found) return null
  const { panel, at } = found
  return { id, number: String(at + 1), text: voiceOf(panel) || panel.visual || panel.name }
}
