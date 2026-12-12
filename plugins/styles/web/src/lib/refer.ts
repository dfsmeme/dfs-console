import { copyOf, PLUGIN_OWNER_QUERY } from '@dfs/contracts'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { referCopy } from '../copy/lib/refer'
import { composeInHost, embedded } from './host'
import type { ReferCard } from './refer-card'

export const CAN_REFER = embedded && new URLSearchParams(window.location.search).has(PLUGIN_OWNER_QUERY)

export function referInChat(card: ReferCard) {
  composeInHost(card)
    .then(() => toastManager.add({ type: 'success', title: copyOf(referCopy).referred }))
    .catch((caught: Error) =>
      toastManager.add({ type: 'error', title: copyOf(referCopy).referFailed, description: caught.message }),
    )
}
