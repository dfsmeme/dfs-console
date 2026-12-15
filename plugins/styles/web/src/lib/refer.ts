import { copyOf, PLUGIN_OWNER_QUERY } from '@dfs/contracts'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { referCopy } from '../copy/lib/refer'
import { composeInHost, embedded } from './host'
import type { ReferCard } from './refer-card'
import { picksFromLibrary } from './view-state'

export const CAN_REFER = embedded && new URLSearchParams(window.location.search).has(PLUGIN_OWNER_QUERY)
export const PICKING = embedded && picksFromLibrary(window.location.search)

export function referInChat(card: ReferCard) {
  composeInHost(card).catch((caught: Error) =>
    toastManager.add({ type: 'error', title: copyOf(referCopy).referFailed, description: caught.message }),
  )
}
