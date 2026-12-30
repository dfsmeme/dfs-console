import { copyOf } from '@dfs/contracts'
import type {
  ConsoleAddress,
  ConsoleAddressAudience,
  ConsoleAddressKind,
  Reachability,
  TailnetIdentity,
} from '../shared/api.ts'
import { reachabilityCopy } from './copy/reachability.ts'
import type { LanState } from './listener.ts'
import type { TailnetState } from './tailnet.ts'

export interface ReachabilityInput {
  local: string
  tailnet: TailnetState
  tailscaleAllowed: boolean
  tailscaleFound: boolean
  lan: LanState
  direct: { lan: string[]; tailnet: string[] }
}

export const ADDRESS_AUDIENCE: Record<ConsoleAddressKind, ConsoleAddressAudience> = {
  local: 'this-computer',
  tailnet: 'browser',
  'tailnet-direct': 'desktop-client',
  lan: 'desktop-client',
}

const PAIRING_ORDER: ConsoleAddressKind[] = ['tailnet', 'lan', 'tailnet-direct', 'local']

type BareAddress = Omit<ConsoleAddress, 'peerProblem'>

function address(kind: ConsoleAddressKind, url: string | null, state: ConsoleAddress['state'], problem: string | null) {
  return { kind, url, audience: ADDRESS_AUDIENCE[kind], state, problem } satisfies BareAddress
}

function peerProblem(entry: BareAddress, input: ReachabilityInput): string | null {
  const copy = copyOf(reachabilityCopy)
  switch (entry.kind) {
    case 'local':
      return copy.peerLocal
    case 'lan':
      return copy.peerLan
    case 'tailnet':
      if (input.tailnet.kind === 'problem') return copy.peerTailnet[input.tailnet.reason]
      if (input.tailnet.kind === 'off') return input.tailscaleAllowed ? copy.peerRemoteOff : copy.peerEnvOff
      return entry.problem
    case 'tailnet-direct':
      if (!input.tailscaleAllowed) return copy.peerEnvOff
      if (!input.tailscaleFound) return copy.peerNoCommand
      if (entry.state === 'ok') return null
      return entry.state === 'off' ? copy.peerDirectOff : copy.peerDirectProblem
  }
}

function tailnetAddress(state: TailnetState, allowed: boolean): BareAddress {
  const copy = copyOf(reachabilityCopy)
  switch (state.kind) {
    case 'on':
      return address('tailnet', state.url, 'ok', null)
    case 'off':
      return address('tailnet', null, 'off', allowed ? copy.remoteOff : copy.remoteEnvOff)
    case 'busy':
      return address('tailnet', null, 'busy', state.enabling ? copy.remoteConfiguring : copy.remoteRemoving)
    case 'problem':
      return address('tailnet', null, 'problem', state.message)
  }
}

function directAddresses(kind: 'lan' | 'tailnet-direct', origins: string[], lan: LanState): BareAddress[] {
  const copy = copyOf(reachabilityCopy)
  const off = kind === 'lan' ? copy.lanOff : copy.tailnetDirectOff
  const state = lan.kind === 'on' ? 'ok' : lan.kind
  const problem = lan.kind === 'on' ? null : lan.kind === 'off' ? off : lan.message
  if (origins.length) return origins.map((url) => address(kind, url, state, problem))
  if (kind === 'tailnet-direct') return []
  return [address('lan', null, lan.kind === 'on' ? 'problem' : state, lan.kind === 'on' ? copy.noLan : problem)]
}

export function tailnetIdentity(url: string | null): TailnetIdentity | null {
  if (!url) return null
  let host: string
  try {
    host = new URL(url).hostname
  } catch {
    return null
  }
  const dot = host.indexOf('.')
  return dot > 0 ? { machine: host.slice(0, dot), tailnet: host.slice(dot + 1) } : null
}

export function reachability(input: ReachabilityInput): Reachability {
  const tailnet = tailnetAddress(input.tailnet, input.tailscaleAllowed)
  const addresses = [
    address('local', input.local, 'ok', null),
    tailnet,
    ...directAddresses('tailnet-direct', input.direct.tailnet, input.lan),
    ...directAddresses('lan', input.direct.lan, input.lan),
  ]
  return {
    addresses: addresses.map((entry) => ({ ...entry, peerProblem: peerProblem(entry, input) })),
    tailnet: tailnetIdentity(tailnet.url),
  }
}

export function usableAddresses(addresses: ConsoleAddress[]) {
  return addresses
    .filter((entry): entry is ConsoleAddress & { url: string } => entry.state === 'ok' && entry.url !== null)
    .sort((a, b) => PAIRING_ORDER.indexOf(a.kind) - PAIRING_ORDER.indexOf(b.kind))
}

function parseHost(url: string) {
  try {
    return new URL(url)
  } catch {
    return null
  }
}

const LOOPBACK_NAMES = new Set(['localhost', '127.0.0.1', '[::1]'])

export function addressForHost(addresses: ConsoleAddress[], host: string | undefined): ConsoleAddress | null {
  const wanted = host ? parseHost(`http://${host}`) : null
  if (!wanted) return null
  return (
    addresses.find((entry) => {
      const known = entry.url ? parseHost(entry.url) : null
      if (!known) return false
      if (entry.kind === 'local' && LOOPBACK_NAMES.has(known.hostname))
        return LOOPBACK_NAMES.has(wanted.hostname) && wanted.port === known.port
      if (known.protocol === 'https:') return known.host === parseHost(`https://${host}`)?.host
      return known.host === wanted.host
    }) ?? null
  )
}

export function addressLabel(kind: ConsoleAddressKind) {
  return copyOf(reachabilityCopy).kinds[kind]
}

export function audienceLabel(audience: ConsoleAddressAudience) {
  return copyOf(reachabilityCopy).audiences[audience]
}

function displayWidth(text: string) {
  let width = 0
  for (const char of text) width += (char.codePointAt(0) ?? 0) >= 0x2e80 ? 2 : 1
  return width
}

function pad(text: string, width: number) {
  return text + ' '.repeat(Math.max(0, width - displayWidth(text)))
}

export function formatReachability({ addresses, tailnet }: Reachability) {
  const copy = copyOf(reachabilityCopy)
  const cells = addresses.map((entry) => [
    addressLabel(entry.kind),
    entry.url ?? copy.unknownUrl,
    entry.state === 'ok' ? audienceLabel(entry.audience) : (entry.problem ?? copy.states[entry.state]),
  ])
  const widths = [0, 1].map((column) => Math.max(...cells.map((row) => displayWidth(row[column] ?? ''))))
  const rows = cells.map(([label = '', url = '', status = '']) =>
    `  ${pad(label, widths[0] ?? 0)}  ${pad(url, widths[1] ?? 0)}  ${status}`.trimEnd(),
  )
  const lines = [copy.header, ...rows]
  if (tailnet) lines.push(copy.identity(tailnet.tailnet, tailnet.machine))
  return lines.join('\n')
}
