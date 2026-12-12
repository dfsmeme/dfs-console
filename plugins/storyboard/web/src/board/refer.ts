import { CAN_REFER } from '@dfs/ui/lib/compose'
import type { PanelView } from '../../../shared/api'
import { compose } from './compose'
import { refCard } from './ref-card'

export { CAN_REFER }

export function referInChat(panels: readonly PanelView[], id: string) {
  const card = refCard(panels, id)
  if (!card) return Promise.resolve(false)
  return compose({ ok: true, title: card.title, text: card.text }, { handoff: card.handoff })
}
