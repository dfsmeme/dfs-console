import { ownerOfSearch } from '@/lib/app-url'
import { embedded } from '@/lib/host'
import type { PanelView } from '../../../shared/api'
import { compose } from './compose'
import { refCard } from './ref-card'

export const CAN_REFER = embedded && ownerOfSearch(window.location.search) !== null

export function referInChat(panels: readonly PanelView[], id: string) {
  const card = refCard(panels, id)
  if (!card) return Promise.resolve(false)
  return compose({ ok: true, title: card.title, text: card.text }, { handoff: card.handoff })
}
