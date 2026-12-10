import { bothOf, copyOf, formatTime, type LocalizedText } from '@dfs/contracts'
import type { PairingLink } from '../../../shared/api'
import { pairingCopy } from '../copy/lib/pairing'

export const PAIRING_LINK_LABELS: Record<PairingLink['kind'], LocalizedText> = {
  tailnet: bothOf(pairingCopy, 'tailnet'),
  local: bothOf(pairingCopy, 'local'),
  lan: bothOf(pairingCopy, 'lan'),
}

export function pairingExpiry(expiresAt: number) {
  const time = formatTime(expiresAt)
  return copyOf(pairingCopy).expiry(time)
}
