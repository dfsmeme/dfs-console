import { copyOf } from '@dfs/contracts'
import { renderSVG, renderUnicodeCompact } from 'uqr'
import type { PairingOffer } from '../shared/api.ts'
import { pairingLinksCopy } from './copy/pairing-links.ts'
import { formatPairingCode } from './pairing-codes.ts'
import type { TailnetState } from './tailnet.ts'

export function pairingUrl(origin: string, code: string) {
  const url = new URL('/pair', origin)
  url.hash = new URLSearchParams([['token', code]]).toString()
  return url.toString()
}

export function terminalQr(text: string) {
  return renderUnicodeCompact(text, { border: 2 })
}

export function formatPairingLink(label: string, url: string) {
  return [`${label}: ${url}`, '', terminalQr(url), ''].join('\n')
}

export function pairingQrSvg(text: string) {
  return renderSVG(text, { border: 2, whiteColor: '#ffffff', blackColor: '#000000' })
}

export interface PairingOrigins {
  local: string
  lan?: string[]
  tailnet: string | null
  tailnetProblem: string | null
}

export function pairingOffer(origins: PairingOrigins, code: string, expiresAt: number): PairingOffer {
  const links = [
    ...(origins.tailnet ? [{ kind: 'tailnet' as const, url: pairingUrl(origins.tailnet, code) }] : []),
    { kind: 'local' as const, url: pairingUrl(origins.local, code) },
    ...(origins.lan ?? []).map((origin) => ({ kind: 'lan' as const, url: pairingUrl(origin, code) })),
  ].map((link) => ({ ...link, qrSvg: pairingQrSvg(link.url) }))
  return {
    code: formatPairingCode(code),
    expiresAt,
    links,
    origin: origins.tailnet ?? origins.local,
    tailnetProblem: origins.tailnet ? null : origins.tailnetProblem,
  }
}

export function pairingTailnetProblem(state: TailnetState) {
  switch (state.kind) {
    case 'on':
      return null
    case 'off':
      return copyOf(pairingLinksCopy).remoteOff
    case 'busy':
      return copyOf(pairingLinksCopy).remoteSettingUp
    case 'problem':
      return state.message
  }
}
