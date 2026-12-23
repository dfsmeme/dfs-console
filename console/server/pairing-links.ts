import { renderSVG, renderUnicodeCompact } from 'uqr'
import type { PairingOffer, Reachability } from '../shared/api.ts'
import { formatPairingCode } from './pairing-codes.ts'
import { addressLabel, formatReachability, usableAddresses } from './reachability.ts'

export function linkWith(url: URL, code: string, path: string) {
  const params = new URLSearchParams({ token: code })
  if (path !== '/') params.set('to', path)
  url.hash = params.toString()
  return url.toString()
}

export function pairingUrl(origin: string, code: string, path = '/') {
  return linkWith(new URL('/pair', origin), code, path)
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

export function pairingOffer({ addresses }: Reachability, code: string, expiresAt: number): PairingOffer {
  const links = usableAddresses(addresses).map((entry) => {
    const url = pairingUrl(entry.url, code)
    return {
      kind: entry.kind,
      audience: entry.audience,
      address: entry.url,
      url,
      qrSvg: entry.kind === 'local' ? null : pairingQrSvg(url),
    }
  })
  const tailnet = addresses.find((entry) => entry.kind === 'tailnet')
  return {
    code: formatPairingCode(code),
    expiresAt,
    links,
    tailnetProblem: tailnet && tailnet.state !== 'ok' ? tailnet.problem : null,
  }
}

export function formatPairingLinks(found: Reachability, code: string | null, header: string) {
  const links = usableAddresses(found.addresses)
  const blocks = [formatReachability(found), '', header]
  if (code === null) return blocks.join('\n')
  links.forEach((entry, index) => {
    const url = pairingUrl(entry.url, code)
    const label = addressLabel(entry.kind)
    blocks.push(index === 0 && entry.kind !== 'local' ? formatPairingLink(label, url).trimEnd() : `${label}: ${url}`)
  })
  return blocks.join('\n')
}
