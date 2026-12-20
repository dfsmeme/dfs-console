import type { IncomingMessage } from 'node:http'
import type { Duplex } from 'node:stream'
import { copyOf } from '@dfs/contracts'
import { WebSocket, WebSocketServer } from 'ws'
import type { RemotePeerView } from '../../shared/api.ts'
import { remoteCopy } from '../copy/remote.ts'
import { RemoteError } from './files.ts'
import { fingerprintOf, verifySignature } from './identity.ts'
import { PeerAdditions } from './peer-additions.ts'
import { linkUrl, tailnetCheck, trustedSource, verifiedAddress } from './peer-address.ts'
import {
  acceptHandshake,
  nonce,
  type OutgoingOffer,
  type PeerDeps,
  relationshipFor,
  requestHandshake,
  validEpoch,
  validNonce,
} from './peer-handshake.ts'
import {
  CALL_TIMEOUT_MS,
  type Greeting,
  greetingFields,
  LINK_DEAD_MS,
  LINK_HEARTBEAT_MS,
  type LinkMessage,
  parseLinkMessage,
  proof,
  REMOTE_PROTOCOL,
  REMOTE_WRITE_PROTOCOL,
} from './protocol.ts'
import type { PeerRow, Relationship, Removal } from './store.ts'

const say = () => copyOf(remoteCopy)
const AUTH_TIMEOUT_MS = 15_000
const MAX_NOTICES = 4
const PAYLOAD_LIMIT = 32 * 1024 * 1024

interface Link {
  socket: WebSocket
  peer: Relationship
  greeting: Greeting
  outbound: boolean
  gone: AbortController
  heartbeat: ReturnType<typeof setInterval>
}

interface Retry {
  delay: number
  timer?: ReturnType<typeof setTimeout>
  socket?: WebSocket
  problem?: string
  upgrade?: RemotePeerView['upgrade']
}

interface ProjectHost {
  push: (peerId: string) => void
  answer: (peerId: string, message: Extract<LinkMessage, { t: 'req' }>, signal: AbortSignal) => Promise<LinkMessage>
  forget: (peerId: string) => void
}

interface ProjectClient {
  receive: (id: string, message: LinkMessage) => void
  drop: (id: string) => void
}

function send(ws: WebSocket, message: LinkMessage) {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message))
}

function validGreeting(peer: Greeting) {
  return (
    validNonce(peer.nonce) &&
    typeof peer.publicKey === 'string' &&
    typeof peer.name === 'string' &&
    peer.name.length <= 200 &&
    typeof peer.version === 'string' &&
    peer.version.length <= 100 &&
    Number.isSafeInteger(peer.write)
  )
}

export class PeerLinks {
  readonly #deps: PeerDeps
  readonly #client: ProjectClient
  readonly #wss = new WebSocketServer({ noServer: true, maxPayload: PAYLOAD_LIMIT })
  readonly #active = new Map<string, Link>()
  readonly #retries = new Map<string, Retry>()
  readonly #sockets = new Set<WebSocket>()
  readonly #check
  readonly #additions: PeerAdditions
  readonly #notifying = new Set<string>()
  readonly #notices = new Map<string, Removal>()
  #reminder: ReturnType<typeof setInterval> | null = null
  #closed = false
  host?: ProjectHost
  tasks?: (peer: Relationship, request: unknown, signal: AbortSignal) => Promise<unknown>
  readonly #pending = new Map<
    string,
    { link: Link; answer: (reply: Extract<LinkMessage, { t: 'task-reply' }>) => void }
  >()

  constructor(deps: PeerDeps, client: ProjectClient) {
    this.#deps = deps
    this.#additions = new PeerAdditions(deps.store)
    this.#client = client
    this.#check = deps.tailnet ?? tailnetCheck()
  }

  get #now() {
    return (this.#deps.now ?? Date.now)()
  }
  get #store() {
    return this.#deps.store
  }
  get #identity() {
    return this.#deps.identity
  }

  start() {
    if (this.#reminder) return
    this.#closed = false
    this.#notifyPending()
    this.#reminder = setInterval(() => this.#notifyPending(), 10_000)
    this.#reminder.unref()
    for (const peer of this.#store.peers('grantee')) this.#schedule(peer.id, true)
  }

  close() {
    if (this.#closed) return
    this.#closed = true
    this.#notices.clear()
    if (this.#reminder) clearInterval(this.#reminder)
    this.#reminder = null
    for (const id of this.#retries.keys()) this.#cancel(id)
    for (const link of this.#active.values()) this.#drop(link)
    for (const ws of this.#sockets) ws.terminate()
  }

  trusted(address: string | undefined) {
    return trustedSource(address, this.#check)
  }

  handshake(body: unknown) {
    return acceptHandshake(this.#deps, body, this.#additions.outgoing, this.#additions.incoming)
  }

  async connect(address: string, code: string) {
    const known = new Set(this.#store.peers('grantee').map((peer) => peer.id))
    const challenge = nonce()
    const offer: OutgoingOffer = { superseded: new Set() }
    this.#additions.outgoing.set(challenge, offer)
    try {
      const reply = await requestHandshake(
        this.#deps,
        this.#check,
        address,
        code,
        challenge,
        this.#additions.incoming,
        offer,
      )
      if (offer.superseded.has(reply.publicKey)) throw new RemoteError('peer-unknown', say().peerUnknown)
      return this.#acceptReply(reply, known)
    } catch (error) {
      if (error instanceof RemoteError) this.#additions.failed(offer, error.code)
      throw error
    } finally {
      this.#additions.outgoing.delete(challenge)
      if (offer.publicKey) this.#deps.publish()
    }
  }

  #acceptReply(reply: Awaited<ReturnType<typeof requestHandshake>>, known: Set<string>) {
    const { publicKey, epoch, confirmed } = reply
    if (this.#store.redirectRemoval(reply)) {
      this.#additions.invalidate(publicKey)
      this.#notifyPending()
      throw new RemoteError('peer-unknown', say().removalPending)
    }
    const current = relationshipFor(this.#store, publicKey)
    if (confirmed && current?.epoch !== epoch) throw new RemoteError('peer-unknown', say().peerUnknown)
    const different = current !== null && current.epoch !== epoch
    const crossed = different && (reply.received || reply.stillWaiting)
    if (different && !known.has(current.granteeId) && !crossed) throw new RemoteError('peer-unknown', say().peerUnknown)
    if (crossed && current.confirmed) throw new RemoteError('peer-unknown', say().peerUnknown)
    const selected = crossed && this.#identity.publicKey < publicKey ? { ...reply, epoch: current.epoch } : reply
    const change = different ? { previous: current, crossed } : undefined
    const peer = this.#store.saveRelationship(selected, this.#now, change)
    if (different && !crossed) this.#disconnect(current, false)
    else this.#additions.invalidate(publicKey)
    if (peer.confirmedAt !== null && !this.#active.has(peer.id)) {
      this.#cancel(peer.id)
      this.#schedule(peer.id, true)
    }
    return peer
  }

  #relation(id: string) {
    const peer = this.#store.relationship(id)
    if (!peer) throw new RemoteError('no-peer', say().noPeer)
    return peer
  }

  confirm(id: string) {
    const peer = this.#relation(id)
    const state = this.#additions.status(peer)
    if (state === 'adding') throw new RemoteError('handshake-pending', say().handshakePending)
    if (state === 'interrupted') throw new RemoteError('handshake-pending', say().additionInterrupted)
    this.#store.confirmRelationship(id, this.#now)
    const link = this.#active.get(peer.granteeId)
    if (link) link.socket.terminate()
    else {
      this.#cancel(peer.granteeId)
      this.#schedule(peer.granteeId, true)
    }
    this.#deps.publish()
  }

  forget(id: string) {
    const peer = this.#relation(id)
    const link = this.#active.get(peer.granteeId)
    this.#retire(peer, true)
    if (link) {
      send(link.socket, this.#notice('remove', peer))
      link.socket.close()
    } else this.#notifyPending()
    return { offline: !link }
  }

  #retire(peer: Relationship, notify: boolean) {
    this.#store.removeRelationship(peer, notify)
    this.#disconnect(peer, notify)
    this.#deps.publish()
  }

  #disconnect(peer: Relationship, notify: boolean) {
    this.#additions.invalidate(peer.publicKey)
    this.#cancel(peer.granteeId)
    const link = this.#active.get(peer.granteeId)
    if (link) {
      this.#drop(link)
      if (!notify) link.socket.close()
    }
    this.host?.forget(peer.granteeId)
  }

  #notice(t: 'remove' | 'removed', peer: Pick<Removal, 'publicKey' | 'epoch'>): LinkMessage {
    const publicKey = this.#identity.publicKey
    return {
      t,
      publicKey,
      epoch: peer.epoch,
      signature: this.#identity.sign(proof(t, publicKey, peer.publicKey, peer.epoch)),
    }
  }

  #handleNotice(ws: WebSocket, message: Extract<LinkMessage, { t: 'remove' | 'removed' }>) {
    const { t, epoch, signature, publicKey } = message
    if (
      !validEpoch(epoch) ||
      typeof publicKey !== 'string' ||
      !verifySignature(publicKey, proof(t, publicKey, this.#identity.publicKey, epoch), signature)
    )
      return ws.terminate()
    if (t === 'remove') {
      send(ws, this.#notice('removed', message))
      const peer = relationshipFor(this.#store, publicKey)
      if (peer?.epoch === epoch) this.#retire(peer, false)
    }
    if (this.#store.notified(publicKey, epoch)) this.#deps.publish()
    ws.close()
  }

  #notifyPending() {
    if (this.#closed) return
    for (const item of this.#store.removals()) {
      if (!item.address) continue
      const key = JSON.stringify([item.publicKey, item.epoch, item.address])
      if (!this.#notifying.has(key)) this.#notices.set(key, item)
    }
    this.#sendNotices()
  }

  #sendNotices() {
    for (const [key, item] of this.#notices) {
      if (this.#closed || this.#notifying.size >= MAX_NOTICES) break
      this.#notices.delete(key)
      if (!item.address || this.#store.removal(item)?.address !== item.address) continue
      this.#notifying.add(key)
      void verifiedAddress(item.address, this.#check)
        .then((address) => {
          if (this.#closed || this.#store.removal(item)?.address !== item.address) return
          const ws = this.#outgoing(address)
          this.#track(ws, null, item)
          return new Promise<void>((resolve) => ws.once('close', () => resolve()))
        })
        .catch(() => {})
        .finally(() => {
          this.#notifying.delete(key)
          this.#sendNotices()
        })
    }
  }

  view(peer: PeerRow): RemotePeerView {
    const relation = this.#relation(peer.id)
    const greeting = this.#active.get(relation.granteeId)?.greeting
    const online = !!greeting
    const retry = this.#retries.get(relation.granteeId)
    const write = this.#deps.writeProtocol ?? REMOTE_WRITE_PROTOCOL
    let upgrade = online ? undefined : retry?.upgrade
    if (greeting && greeting.write !== write) {
      upgrade =
        greeting.write < write
          ? { side: 'peer', version: this.#deps.version?.() }
          : { side: 'local', version: greeting.version }
    }
    const state = peer.role === 'grantee' && !relation.confirmed ? this.#additions.status(relation) : null
    const problem = retry?.problem ?? (peer.lastSeenAt ? say().offline(peer.name) : null)
    const setupProblem = state === 'interrupted' ? say().additionInterrupted : null
    return {
      id: peer.id,
      name: peer.name,
      fingerprint: fingerprintOf(peer.publicKey),
      confirmed: relation.confirmed,
      ...(state === 'adding' ? { adding: true } : {}),
      online,
      ...(upgrade ? { upgrade } : {}),
      lastSeenAt: peer.lastSeenAt,
      address: peer.address ?? this.#store.peer(relation.grantorId)?.address ?? null,
      problem: state ? setupProblem : online ? null : problem,
    }
  }

  link(id: string) {
    return this.#active.get(id)
  }

  socket(grantorId: string) {
    const peer = this.#store.relationship(grantorId)
    return peer?.confirmed ? this.#active.get(peer.granteeId)?.socket : undefined
  }

  #cancel(id: string) {
    const retry = this.#retries.get(id)
    if (!retry) return
    this.#retries.delete(id)
    if (retry.timer) clearTimeout(retry.timer)
    retry.socket?.terminate()
  }

  #schedule(id: string, immediate = false, problem?: string) {
    if (this.#closed || this.#active.has(id) || !this.#reminder) return
    const peer = this.#store.peer(id)
    if (!peer?.address || peer.confirmedAt === null) return
    const retry: Retry = this.#retries.get(id) ?? { delay: 1000 }
    if (retry.timer || retry.socket) return
    this.#retries.set(id, retry)
    if (problem) retry.problem = problem
    const address = peer.address
    retry.timer = setTimeout(
      () => {
        retry.timer = undefined
        retry.upgrade = undefined
        void verifiedAddress(address, this.#check)
          .then((target) => {
            if (this.#retries.get(id) !== retry) return
            const socket = this.#outgoing(target)
            retry.socket = socket
            this.#track(socket, this.#relation(id))
            socket.once('close', () => {
              if (this.#retries.get(id) !== retry) return
              retry.socket = undefined
              this.#schedule(id, false, retry.problem ?? say().offline(peer.name))
            })
          })
          .catch((error: Error) => {
            if (this.#retries.get(id) === retry) this.#schedule(id, false, error.message)
          })
      },
      immediate ? 0 : retry.delay,
    )
    retry.timer.unref()
    if (!immediate) {
      retry.delay = Math.min(retry.delay * 2, 30_000)
      this.#deps.publish()
    }
  }

  #outgoing(address: string) {
    return new WebSocket(linkUrl(address), { handshakeTimeout: AUTH_TIMEOUT_MS, maxPayload: PAYLOAD_LIMIT })
  }

  upgrade(req: IncomingMessage, socket: Duplex, head: Buffer) {
    if (this.#closed) return socket.destroy()
    this.#wss.handleUpgrade(req, socket, head, (ws) => this.#track(ws, null, undefined, req.socket.remoteAddress))
  }

  #greeting(): Greeting {
    return {
      protocol: REMOTE_PROTOCOL,
      name: this.#deps.name(),
      publicKey: this.#identity.publicKey,
      nonce: nonce(),
      write: this.#deps.writeProtocol ?? REMOTE_WRITE_PROTOCOL,
      version: this.#deps.version?.() || '0.0.0',
    }
  }

  #track(ws: WebSocket, outgoing: Relationship | null, removal?: Removal, origin?: string) {
    const local = this.#greeting()
    this.#sockets.add(ws)
    const timer = setTimeout(() => ws.terminate(), AUTH_TIMEOUT_MS)
    let link: Link | undefined
    let remote: Greeting | undefined
    const problem = (text: string, upgrade?: RemotePeerView['upgrade']) => {
      const retry = outgoing && this.#retries.get(outgoing.granteeId)
      if (retry?.socket === ws) {
        retry.problem = text
        retry.upgrade = upgrade
      }
    }
    ws.on('error', (error) => problem(say().cantReach(error.message)))
    ws.once('close', () => {
      clearTimeout(timer)
      this.#sockets.delete(ws)
      if (link) this.#drop(link)
    })
    if (!outgoing && !removal) send(ws, { t: 'challenge', ...local })
    ws.on('message', (data) => {
      if (this.#closed) return
      const message = parseLinkMessage(data)
      if (!message) return ws.terminate()
      if (message.t === 'remove' || message.t === 'removed') {
        if (removal && (message.publicKey !== removal.publicKey || message.epoch !== removal.epoch))
          return ws.terminate()
        return this.#handleNotice(ws, message)
      }
      if (ws.readyState !== WebSocket.OPEN) return
      if (link) {
        if (this.#active.get(link.peer.granteeId) === link) this.#dispatch(link, message)
        return
      }
      if (removal) {
        if (
          message.t === 'challenge' &&
          message.publicKey === removal.publicKey &&
          this.#store.removal(removal)?.address === removal.address
        )
          send(ws, this.#notice('remove', removal))
        else ws.close()
        return
      }
      const refuse = (code: string, error: string, upgrade?: RemotePeerView['upgrade']) => {
        problem(error, upgrade)
        send(ws, { t: 'refuse', code, error })
        ws.close()
      }
      if (message.t === 'refuse') {
        problem(say().linkRefused(typeof message.error === 'string' ? message.error.slice(0, 500) : say().badReply))
        return ws.close()
      }
      if (message.t === 'challenge' || message.t === 'hello') {
        if (message.protocol !== REMOTE_PROTOCOL) {
          const knownPeer =
            outgoing &&
            message.t === 'challenge' &&
            message.publicKey === outgoing.publicKey &&
            Number.isSafeInteger(message.protocol) &&
            message.protocol > 0
          return refuse(
            'version',
            say().versionMismatch(REMOTE_PROTOCOL, typeof message.protocol === 'number' ? message.protocol : 0),
            knownPeer ? { side: message.protocol < REMOTE_PROTOCOL ? 'peer' : 'local' } : undefined,
          )
        }
        if (!validGreeting(message)) return refuse('bad-reply', say().badReply)
      }
      if (outgoing) {
        if (message.t === 'challenge' && !remote) {
          if (message.publicKey !== outgoing.publicKey) return refuse('identity', say().badSignature)
          remote = message
          const signature = this.#identity.sign(
            proof('hello', outgoing.epoch, ...greetingFields(remote), ...greetingFields(local)),
          )
          return send(ws, { ...local, t: 'hello', epoch: outgoing.epoch, signature })
        }
        if (
          !remote ||
          message.t !== 'welcome' ||
          !verifySignature(
            outgoing.publicKey,
            proof('welcome', outgoing.epoch, ...greetingFields(remote), ...greetingFields(local)),
            message.signature,
          )
        )
          return refuse('bad-signature', say().badSignature)
        const current = this.#store.relationship(outgoing.granteeId)
        if (!current?.confirmed || current.epoch !== outgoing.epoch) return ws.terminate()
        link = this.#adopt(ws, current, remote, true, null)
      } else {
        if (
          message.t !== 'hello' ||
          !validEpoch(message.epoch) ||
          !verifySignature(
            message.publicKey,
            proof('hello', message.epoch, ...greetingFields(local), ...greetingFields(message)),
            message.signature,
          )
        )
          return refuse('bad-signature', say().badSignature)
        const peer = relationshipFor(this.#store, message.publicKey)
        if (!peer || peer.epoch !== message.epoch) {
          if (peer && !this.#store.removal(message)) return refuse('peer-unknown', say().peerUnknown)
          send(ws, this.#notice('remove', message))
          return
        }
        if (!peer.confirmed) return refuse('unconfirmed', say().waitingPeer)
        send(ws, {
          t: 'welcome',
          signature: this.#identity.sign(
            proof('welcome', peer.epoch, ...greetingFields(local), ...greetingFields(message)),
          ),
        })
        link = this.#adopt(ws, peer, message, false, origin ?? null)
      }
      clearTimeout(timer)
    })
  }

  #adopt(ws: WebSocket, peer: Relationship, greeting: Greeting, outbound: boolean, origin: string | null) {
    const id = peer.granteeId
    const old = this.#active.get(id)
    const preferOutbound = this.#identity.publicKey < peer.publicKey
    if (old && old.outbound === preferOutbound) {
      ws.terminate()
      return
    }
    let aliveAt = this.#now
    const heartbeat = setInterval(() => {
      if (this.#now - aliveAt > LINK_DEAD_MS) ws.terminate()
      else if (ws.readyState === WebSocket.OPEN) ws.ping()
    }, LINK_HEARTBEAT_MS)
    heartbeat.unref()
    ws.on('pong', () => {
      aliveAt = this.#now
    })
    const link = { socket: ws, peer, greeting, outbound, heartbeat, gone: new AbortController() }
    if (old) {
      this.#drop(old)
      old.socket.terminate()
    }
    this.#additions.incoming.delete(peer.publicKey)
    this.#active.set(id, link)
    const retry = this.#retries.get(id)
    if (retry?.socket === ws) this.#retries.delete(id)
    else if (!retry?.socket) this.#cancel(id)
    this.#store.connected(peer, greeting.name.slice(0, 100) || '?', origin, this.#now)
    this.host?.push(id)
    this.#deps.publish()
    return link
  }

  #drop(link: Link) {
    const id = link.peer.granteeId
    if (this.#active.get(id) !== link) return
    this.#active.delete(id)
    clearInterval(link.heartbeat)
    link.gone.abort()
    this.#client.drop(link.peer.grantorId)
    if (!this.#closed) {
      this.#schedule(id)
      this.#deps.publish()
    }
  }

  task(peerId: string, request: unknown, timeout = CALL_TIMEOUT_MS): Promise<unknown> {
    const peer = this.#relation(peerId)
    const link = this.#active.get(peer.granteeId)
    const name = this.#store.peer(peerId)?.name ?? ''
    if (!peer.confirmed || !link || link.peer.epoch !== peer.epoch || link.socket.readyState !== WebSocket.OPEN)
      throw new RemoteError('offline', say().offline(name))
    const id = nonce()
    return new Promise((resolve, reject) => {
      const { signal } = link.gone
      const finish = () => {
        clearTimeout(timer)
        this.#pending.delete(id)
        signal.removeEventListener('abort', abort)
      }
      const abort = () => {
        finish()
        reject(new RemoteError('offline', say().offline(name)))
      }
      const timer = setTimeout(() => {
        finish()
        reject(new RemoteError('timeout', say().timeout(name)))
      }, timeout)
      signal.addEventListener('abort', abort, { once: true })
      this.#pending.set(id, {
        link,
        answer(reply) {
          finish()
          if (reply.ok === true) resolve(reply.result)
          else if (reply.ok === false && typeof reply.code === 'string' && typeof reply.error === 'string')
            reject(new RemoteError(reply.code, reply.error))
          else reject(new RemoteError('failed', say().unverifiedTask))
        },
      })
      send(link.socket, { t: 'task', id, request })
    })
  }

  async #answerTask(link: Link, id: string, request: unknown) {
    const { signal } = link.gone
    try {
      if (!this.tasks) throw new RemoteError('unknown-op', say().unknownOp)
      const result = await this.tasks(link.peer, request, signal)
      if (!signal.aborted) send(link.socket, { t: 'task-reply', id, ok: true, result })
    } catch (error) {
      const known = error instanceof RemoteError
      if (!signal.aborted)
        send(link.socket, {
          t: 'task-reply',
          id,
          ok: false,
          code: known ? error.code : 'failed',
          error: known ? error.message : say().unverifiedTask,
        })
    }
  }

  #dispatch(link: Link, message: LinkMessage) {
    if (message.t === 'task' && validNonce(message.id)) {
      void this.#answerTask(link, message.id, message.request)
      return
    }
    if (message.t === 'task-reply') {
      const pending = this.#pending.get(message.id)
      if (pending?.link === link) pending.answer(message)
      return
    }
    if (message.t === 'req') {
      const { signal } = link.gone
      void this.host?.answer(link.peer.granteeId, message, signal).then((reply) => {
        if (!signal.aborted) send(link.socket, reply)
      })
    } else this.#client.receive(link.peer.grantorId, message)
  }
}
