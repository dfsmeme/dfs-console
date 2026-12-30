import { type CitationSource, type CiteRef, COMPOSE_TEXT_LIMIT, copyOf, STORYBOARD_PLUGIN_ID } from '@dfs/contracts'
import { CAN_REFER, compose } from '@dfs/ui/lib/compose'
import { groupHandoff } from '@dfs/ui/lib/group-handoff'
import { refCardAgentText } from '../../../shared/agent-text/ref-card'
import type { PanelView } from '../../../shared/api'
import { refCard } from '../../../shared/ref-card'
import { handOffCopy } from '../copy/board/hand-off'
import { pickedBarCopy } from '../copy/board/picked-bar'

export { CAN_REFER }

export function panelSource(id: string): CitationSource {
  return { window: STORYBOARD_PLUGIN_ID, params: { panel: id } }
}

export function styleSource(id: string): CitationSource {
  return { window: STORYBOARD_PLUGIN_ID, params: { section: 'style', style: id } }
}

export function referInChat(
  panels: readonly PanelView[],
  id: string | readonly string[],
  cite?: CiteRef,
): Promise<boolean> {
  const first = typeof id === 'string' ? id : id[0]
  if (!first) return Promise.resolve(false)
  const extra = {
    source: panelSource(first),
    refs: (typeof id === 'string' ? [id] : id).map((panel) => ({ kind: 'panel' as const, id: panel })),
    showToast: false,
    ...(cite ? { cite } : {}),
  }
  if (typeof id !== 'string' && id.length > 1) {
    const text = copyOf(refCardAgentText).group(id.join(', '))
    if (text.length > COMPOSE_TEXT_LIMIT) return compose({ ok: false, error: copyOf(handOffCopy).designTooLong })
    return compose(
      { ok: true, title: copyOf(pickedBarCopy).panels(id.length), text },
      { handoff: groupHandoff('panels', id), ...extra },
    )
  }
  const card = refCard(panels, first)
  if (!card) return Promise.resolve(false)
  return compose({ ok: true, title: card.title, text: card.text }, { handoff: card.handoff, ...extra })
}
