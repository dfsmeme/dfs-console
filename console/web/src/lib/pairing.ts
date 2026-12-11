import { bothOf, copyOf, formatTime, type LocalizedText } from '@dfs/contracts'
import { renderSVG } from 'uqr'
import type { ConsoleAddressAudience, ConsoleAddressKind, ConsoleAddressState } from '../../../shared/api'
import { pairingCopy } from '../copy/lib/pairing'

export const ADDRESS_LABELS: Record<ConsoleAddressKind, LocalizedText> = {
  local: bothOf(pairingCopy, 'local'),
  tailnet: bothOf(pairingCopy, 'tailnet'),
  'tailnet-direct': bothOf(pairingCopy, 'tailnetDirect'),
  lan: bothOf(pairingCopy, 'lan'),
}

export const AUDIENCE_LABELS: Record<ConsoleAddressAudience, LocalizedText> = {
  'this-computer': bothOf(pairingCopy, 'thisComputer'),
  browser: bothOf(pairingCopy, 'browser'),
  'desktop-client': bothOf(pairingCopy, 'desktopClient'),
}

export const STATE_LABELS: Record<ConsoleAddressState, LocalizedText> = {
  ok: bothOf(pairingCopy, 'ok'),
  off: bothOf(pairingCopy, 'off'),
  busy: bothOf(pairingCopy, 'busy'),
  problem: bothOf(pairingCopy, 'problem'),
}

export function pairingExpiry(expiresAt: number) {
  const time = formatTime(expiresAt)
  return copyOf(pairingCopy).expiry(time)
}

export function qrSvgDataUrl(svg: string) {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

export function addressQrDataUrl(text: string) {
  return qrSvgDataUrl(renderSVG(text, { border: 2, whiteColor: '#ffffff', blackColor: '#000000' }))
}
