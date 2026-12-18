import type { IncomingOffer, OutgoingOffer } from './peer-handshake.ts'
import type { Relationship, RemoteStore } from './store.ts'

export class PeerAdditions {
  readonly #store: RemoteStore
  readonly incoming = new Map<string, IncomingOffer>()
  readonly outgoing = new Map<string, OutgoingOffer>()

  constructor(store: RemoteStore) {
    this.#store = store
  }

  failed(offer: OutgoingOffer, code: string) {
    if (code !== 'unreachable' && code !== 'bad-reply' && code !== 'bad-signature') return
    const key = offer.publicKey
    if (!key || offer.superseded.has(key)) return
    if (this.incoming.has(key)) this.#store.markAdditionInterrupted(key)
  }

  status(peer: Relationship) {
    const { publicKey, confirmed } = peer
    if (confirmed) return 'confirmed'
    for (const offer of this.outgoing.values()) {
      if (offer.publicKey === publicKey && !offer.superseded.has(publicKey)) return 'adding'
    }
    return this.#store.additionInterrupted(peer) ? 'interrupted' : 'ready'
  }

  invalidate(publicKey: string) {
    this.incoming.delete(publicKey)
    for (const { superseded } of this.outgoing.values()) superseded.add(publicKey)
  }
}
