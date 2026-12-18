import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import { copyOf } from '@dfs/contracts'
import { directAddressKind } from '@dfs/contracts/desktop'
import { remoteCopy } from '../copy/remote.ts'
import { STATUS_TIMEOUT_MS, spawnTailscale, type TailscaleRunner } from '../tailscale.ts'
import { RemoteError } from './files.ts'
import { REMOTE_LINK_PATH } from './protocol.ts'

const say = () => copyOf(remoteCopy)

export function normalizeAddress(input: string) {
  let url: URL
  try {
    url = new URL(input.trim())
  } catch {
    throw new RemoteError('bad-address', say().badAddress)
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new RemoteError('bad-address', say().badAddress)
  if (url.username || url.password || url.search || url.hash || url.pathname !== '/')
    throw new RemoteError('bad-address', say().badAddress)
  if (!sealedPath(url)) throw new RemoteError('plain-address', say().plainAddress)
  return `${url.protocol}//${url.host}`
}

function hostOf(url: URL) {
  return url.hostname.replace(/^\[|\]$/g, '').toLowerCase()
}

function isLoopback(host: string) {
  return host === 'localhost' || host === '::1' || /^127\.\d+\.\d+\.\d+$/.test(host)
}

export function isTailnetIp(host: string) {
  if (host.startsWith('fd7a:115c:a1e0:')) return true
  const tailnet = /^100\.(\d+)\.\d+\.\d+$/.exec(host)
  return tailnet !== null && Number(tailnet[1]) >= 64 && Number(tailnet[1]) <= 127
}

export function sealedPath(url: URL) {
  if (url.protocol === 'https:' || url.protocol === 'wss:') return true
  const host = hostOf(url)
  return isLoopback(host) || host.endsWith('.ts.net') || isTailnetIp(host)
}

export function needsTailnetCheck(url: URL) {
  return url.protocol !== 'https:' && url.protocol !== 'wss:' && !isLoopback(hostOf(url))
}

export type TailnetCheck = (host: string) => Promise<string | null>

export function tailnetCheck(run: TailscaleRunner = spawnTailscale()): TailnetCheck {
  return async (host) => {
    let addresses: string[]
    try {
      addresses = isIP(host) ? [host] : (await lookup(host, { all: true })).map((entry) => entry.address)
    } catch (error) {
      return say().notTailnet(host, (error as Error).message)
    }
    if (!addresses.length || !addresses.every(isTailnetIp)) return say().notTailnet(host, addresses.join(', '))
    for (const address of addresses) {
      try {
        const result = await run(['whois', '--json', address], STATUS_TIMEOUT_MS)
        const node = result.code === 0 ? (JSON.parse(result.stdout) as { Node?: { ID?: unknown } }).Node : null
        if (!node?.ID) return say().notTailnet(host, result.stderr.trim() || result.stdout.trim() || address)
      } catch (error) {
        return say().notTailnet(host, (error as Error).message)
      }
    }
    return null
  }
}

export function linkUrl(address: string) {
  const url = new URL(REMOTE_LINK_PATH, address)
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
  return url.toString()
}

export async function verifiedAddress(input: string, check: TailnetCheck) {
  const url = new URL(normalizeAddress(input))
  const host = hostOf(url)
  if (url.protocol === 'https:') return url.origin
  if (host === 'localhost') url.hostname = '127.0.0.1'
  if (!needsTailnetCheck(url)) return url.origin
  const ip = isIP(host) ? host : (await lookup(host)).address
  if (!isTailnetIp(ip)) throw new RemoteError('not-tailnet', say().notTailnet(host, ip))
  const problem = await check(ip)
  if (problem) throw new RemoteError('not-tailnet', problem)
  url.hostname = isIP(ip) === 6 ? `[${ip}]` : ip
  return url.origin
}

export async function trustedSource(address: string | undefined, check: TailnetCheck) {
  const kind = directAddressKind(address)
  if (kind === 'loopback') return true
  return kind === 'tailnet' && !!address && (await check(address.replace(/^::ffff:/, ''))) === null
}
