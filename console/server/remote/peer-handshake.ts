import { randomBytes } from 'node:crypto'
import { copyOf } from '@dfs/contracts'
import { remoteCopy } from '../copy/remote.ts'
import { RemoteError } from './files.ts'
import { type Identity, verifySignature } from './identity.ts'
import { normalizeAddress, type TailnetCheck, verifiedAddress } from './peer-address.ts'
import {
  type HandshakeRequest,
  type HandshakeResponse,
  proof,
  REMOTE_HANDSHAKE_PATH,
  REMOTE_PROTOCOL,
} from './protocol.ts'
import type { RemoteStore } from './store.ts'

const say = () => copyOf(remoteCopy)
export const nonce = () => randomBytes(18).toString('base64url')
export const validNonce = (s: unknown): s is string => typeof s === 'string' && /^[a-zA-Z0-9_-]{24}$/.test(s)
export const validEpoch = (s: unknown): s is string => s === 'legacy' || validNonce(s)

export interface PeerDeps {
  store: RemoteStore
  identity: Identity
  name: () => string
  publish: () => void
  now?: () => number
  version?: () => string
  writeProtocol?: number
  tailnet?: TailnetCheck
}

export function relationshipFor(store: RemoteStore, publicKey: string) {
  const known = store.peerByKey('grantee', publicKey)
  return known && store.relationship(known.id)
}

export interface OutgoingOffer {
  publicKey?: string
  superseded: Set<string>
}

export interface IncomingOffer {
  challenge: string
  accepted: string
  signature: string
  received?: string
}

export function acceptHandshake(
  { identity, store, name, publish, now = Date.now }: PeerDeps,
  body: unknown,
  outgoing: ReadonlyMap<string, OutgoingOffer>,
  incoming: Map<string, IncomingOffer>,
): HandshakeResponse {
  const refuse = (code: string, error: string): HandshakeResponse => ({
    ok: false,
    protocol: REMOTE_PROTOCOL,
    code,
    error,
  })
  const request = body as Partial<HandshakeRequest> | null
  if (!request || typeof request !== 'object') return refuse('bad-reply', say().badReply)
  if (request.protocol !== REMOTE_PROTOCOL)
    return refuse(
      'version',
      say().versionMismatch(REMOTE_PROTOCOL, typeof request.protocol === 'number' ? request.protocol : 0),
    )
  const { publicKey, nonce: challenge, name: peerName, code, signature } = request
  if (
    typeof publicKey !== 'string' ||
    typeof peerName !== 'string' ||
    !validNonce(challenge) ||
    typeof code !== 'string' ||
    typeof signature !== 'string' ||
    (request.received !== undefined && typeof request.received !== 'string')
  )
    return refuse('bad-reply', say().badReply)
  if (publicKey === identity.publicKey) return refuse('self', say().selfConnect)
  if (!verifySignature(publicKey, proof('connect', publicKey, challenge, peerName, code), signature))
    return refuse('bad-signature', say().badSignature)
  const waiting = Array.from(outgoing).filter(([, offer]) => !offer.superseded.has(publicKey))
  const { received } = request
  if (
    typeof received === 'string' &&
    waiting.some(
      ([other, offer]) =>
        offer.publicKey === publicKey && verifySignature(publicKey, proof('checked', signature, other), received),
    )
  )
    return refuse('handshake-pending', say().reversePending)
  const consumed = store.consumeInvite(code, now())
  if (consumed !== 'ok')
    return refuse(
      `code-${consumed}`,
      { unknown: say().codeUnknown, used: say().codeUsed, expired: say().codeExpired }[consumed],
    )
  const existing = relationshipFor(store, publicKey)
  const epoch = existing?.epoch ?? nonce()
  const confirmed = existing?.confirmed ?? false
  store.saveRelationship({ name: peerName.slice(0, 100) || '?', publicKey, address: null, epoch }, now())
  const local = name()
  const accepted = identity.sign(proof('accept', publicKey, challenge, identity.publicKey, local, epoch, confirmed))
  if (!existing) incoming.set(publicKey, { challenge, accepted, signature, received: request.received })
  publish()
  const pending = existing ? [] : waiting.map(([other]) => identity.sign(proof('pending', accepted, other)))
  return {
    ok: true,
    protocol: REMOTE_PROTOCOL,
    name: local,
    publicKey: identity.publicKey,
    epoch,
    confirmed,
    signature: accepted,
    ...(pending.length ? { pending } : {}),
  }
}

const REFUSALS = {
  'code-unknown': 'codeUnknown',
  'code-used': 'codeUsed',
  'code-expired': 'codeExpired',
  'bad-reply': 'badReply',
  'bad-signature': 'badSignature',
  identity: 'badSignature',
  self: 'selfConnect',
  'peer-unknown': 'peerUnknown',
  unconfirmed: 'waitingPeer',
  'handshake-pending': 'reversePending',
} as const

export function refusalText(code: unknown, sent: unknown) {
  if (typeof code === 'string' && Object.hasOwn(REFUSALS, code)) return say()[REFUSALS[code as keyof typeof REFUSALS]]
  return typeof sent === 'string' ? sent.slice(0, 500) : say().badReply
}

export function identify(identity: Identity, challenge: string) {
  return {
    'x-dfs-key': identity.publicKey,
    'x-dfs-signature': identity.sign(proof('identify', challenge, identity.publicKey)),
  }
}

async function identifyPeer(url: URL, challenge: string, signal: AbortSignal) {
  const response = await fetch(url, {
    method: 'HEAD',
    redirect: 'error',
    headers: { 'x-dfs-challenge': challenge },
    signal,
  })
  if (response.status === 405) return null
  const key = response.headers.get('x-dfs-key')
  const signature = response.headers.get('x-dfs-signature')
  if (!response.ok || !key || !signature || !verifySignature(key, proof('identify', challenge, key), signature))
    throw new RemoteError('bad-signature', say().badSignature)
  return key
}

export async function requestHandshake(
  deps: PeerDeps,
  check: TailnetCheck,
  input: string,
  code: string,
  challenge: string,
  incoming: ReadonlyMap<string, IncomingOffer>,
  offer: OutgoingOffer,
) {
  const { identity } = deps
  const address = normalizeAddress(input)
  if (!code.trim()) throw new RemoteError('bad-code', say().badCode)
  const name = deps.name()
  const request: HandshakeRequest = {
    protocol: REMOTE_PROTOCOL,
    code,
    name,
    publicKey: identity.publicKey,
    nonce: challenge,
    signature: identity.sign(proof('connect', identity.publicKey, challenge, name, code)),
  }
  let reply: HandshakeResponse
  let expected: string | null
  try {
    const url = new URL(REMOTE_HANDSHAKE_PATH, await verifiedAddress(address, check))
    const signal = AbortSignal.timeout(15_000)
    expected = await identifyPeer(url, challenge, signal)
    if (expected) {
      if (offer.superseded.has(expected)) throw new RemoteError('peer-unknown', say().peerUnknown)
      offer.publicKey = expected
      const current = relationshipFor(deps.store, expected)
      if (current?.confirmed === false) deps.publish()
      const prior = incoming.get(expected)
      if (prior) {
        request.received = current?.confirmed
          ? identity.sign(proof('checked', request.signature, prior.challenge))
          : identity.sign(proof('received', request.signature, prior.accepted))
      }
    }
    const response = await fetch(url, {
      method: 'POST',
      redirect: 'error',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(request),
      signal,
    })
    reply = (await response.json()) as HandshakeResponse
  } catch (error) {
    if (error instanceof RemoteError) throw error
    throw new RemoteError('unreachable', say().cantReach((error as Error).message))
  }
  if (!reply || typeof reply.ok !== 'boolean') throw new RemoteError('bad-reply', say().badReply)
  if (reply.protocol !== REMOTE_PROTOCOL && (reply.ok || reply.code === 'version'))
    throw new RemoteError('version', say().versionMismatch(REMOTE_PROTOCOL, reply.protocol))
  if (!reply.ok) throw new RemoteError(reply.code ?? 'refused', refusalText(reply.code, reply.error))
  const { publicKey, name: peerName, epoch, confirmed } = reply
  if (publicKey === identity.publicKey) throw new RemoteError('self', say().selfConnect)
  if (
    typeof publicKey !== 'string' ||
    typeof peerName !== 'string' ||
    (expected !== null && expected !== publicKey) ||
    !validEpoch(epoch) ||
    typeof confirmed !== 'boolean' ||
    !verifySignature(
      publicKey,
      proof('accept', identity.publicKey, challenge, publicKey, peerName, epoch, confirmed),
      reply.signature,
    )
  )
    throw new RemoteError('bad-signature', say().badSignature)
  offer.publicKey = publicKey
  const previous = incoming.get(publicKey)
  const stillWaiting =
    previous !== undefined &&
    Array.isArray(reply.pending) &&
    reply.pending.some(
      (signature) =>
        typeof signature === 'string' &&
        verifySignature(publicKey, proof('pending', reply.signature, previous.challenge), signature),
    )
  const received =
    typeof previous?.received === 'string' &&
    verifySignature(publicKey, proof('received', previous.signature, reply.signature), previous.received)
  return { publicKey, name: peerName.slice(0, 100) || '?', address, epoch, confirmed, stillWaiting, received }
}
