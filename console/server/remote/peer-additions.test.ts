import { afterEach, describe, expect, it } from 'vitest'
import { type Database, openDatabase } from '../db.ts'
import { PeerAdditions } from './peer-additions.ts'
import { RemoteStore } from './store.ts'

const databases: Database[] = []
afterEach(() => {
  for (const db of databases.splice(0)) db.close()
})

function add(store: RemoteStore, publicKey: string) {
  const { id } = store.saveRelationship({ publicKey, name: 'same', address: null, epoch: 'first' })
  const peer = store.relationship(id)
  if (!peer) throw Error('missing relationship')
  return peer
}

function pending(publicKey: string) {
  const db = openDatabase(':memory:')
  databases.push(db)
  const store = new RemoteStore(db)
  const state = new PeerAdditions(store)
  const peer = add(store, publicKey)
  const offer = { publicKey, superseded: new Set<string>() }
  state.incoming.set(publicKey, { challenge: 'in', signature: 'local', accepted: 'proposal' })
  state.outgoing.set('out', offer)
  return { state, peer, offer, store }
}

describe('本机添加电脑的核对状态', () => {
  it.each(['A', 'B'])('双方添加时 %s 未完成，另一端的核对不代表双方完成', (key) => {
    const a = pending('B')
    const b = pending('A')
    const [unfinished, completed] = key === 'A' ? [a, b] : [b, a]
    for (const side of [a, b]) expect(side.state.status(side.peer)).toBe('adding')
    completed.state.invalidate(completed.peer.publicKey)
    completed.state.outgoing.clear()
    expect(completed.state.status(completed.peer)).toBe('ready')
    completed.peer.confirmed = true
    unfinished.state.failed(unfinished.offer, 'unreachable')
    unfinished.state.outgoing.clear()
    expect(unfinished.state.status(unfinished.peer)).toBe('interrupted')
    expect(unfinished.peer.confirmed).toBe(false)
    expect(completed.state.status(completed.peer)).toBe('confirmed')
    expect(unfinished.state.status(add(unfinished.store, 'C'))).toBe('ready')
  })

  it('未完成时可重试，错码不会抹掉中断记录，添加完成后仍要本人核对', () => {
    const { state, offer, peer, store } = pending('B')
    state.failed(offer, 'unreachable')
    state.outgoing.clear()
    const retry = { publicKey: 'B', superseded: new Set<string>() }
    state.outgoing.set('retry', retry)
    expect(state.status(peer)).toBe('adding')
    state.failed(retry, 'code-unknown')
    state.outgoing.clear()
    expect(state.status(peer)).toBe('interrupted')
    store.saveRelationship({ ...peer, name: 'same', address: 'local' })
    state.invalidate(peer.publicKey)
    expect(state.status(peer)).toBe('ready')
    expect(peer.confirmed).toBe(false)
  })

  it('两个添加都完成后分别核对，不推断对方也通过了核对', () => {
    const a = pending('B')
    const b = pending('A')
    for (const { state, peer } of [a, b]) {
      state.invalidate(peer.publicKey)
      state.outgoing.clear()
      expect(state.status(peer)).toBe('ready')
      expect(peer.confirmed).toBe(false)
    }
    a.peer.confirmed = true
    expect(a.state.status(a.peer)).toBe('confirmed')
    expect(b.state.status(b.peer)).toBe('ready')
  })

  it('多个本机添加按身份分别结束，已完成的电脑可独立使用', () => {
    const { state, offer, peer, store } = pending('B')
    const third = add(store, 'C')
    state.outgoing.set('other', { publicKey: 'C', superseded: new Set() })
    state.failed(offer, 'unreachable')
    state.outgoing.delete('out')
    expect(state.status(peer)).toBe('interrupted')
    expect(state.status(third)).toBe('adding')
    state.invalidate('C')
    expect(state.status(third)).toBe('ready')
    third.confirmed = true
    expect(state.status(third)).toBe('confirmed')
    expect(state.status(peer)).toBe('interrupted')
  })

  it('单向添加、明确拒绝和未识别目标都不阻止核对', () => {
    const { state, offer, peer } = pending('B')
    state.failed(offer, 'code-unknown')
    state.outgoing.clear()
    expect(state.status(peer)).toBe('ready')
    state.failed({ superseded: new Set() }, 'unreachable')
    expect(state.status(peer)).toBe('ready')
    state.incoming.clear()
    state.failed(offer, 'unreachable')
    expect(state.status(peer)).toBe('ready')
  })

  it('已核对状态保持，已解除的旧添加不影响同一台电脑的新提议', () => {
    const { state, offer, peer, store } = pending('B')
    const checked = { ...peer, confirmed: true }
    state.failed(offer, 'unreachable')
    expect(state.status(checked)).toBe('confirmed')
    store.removeRelationship(peer, false)
    state.invalidate(peer.publicKey)
    const fresh = add(store, peer.publicKey)
    state.incoming.set(peer.publicKey, { challenge: 'new', signature: 'local', accepted: 'new proposal' })
    state.failed(offer, 'unreachable')
    expect(state.status(fresh)).toBe('ready')
  })
})
