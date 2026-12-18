import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { type Database, openDataDir } from '../db.ts'
import { PeerAdditions } from './peer-additions.ts'
import { RemoteStore } from './store.ts'

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'dfs-additions-'))
  const open = () => {
    const db = openDataDir(dir)
    const store = new RemoteStore(db)
    return { db, store, state: new PeerAdditions(store) }
  }
  let current = open()
  return {
    get current() {
      return current
    },
    reopen() {
      current.db.close()
      current = open()
      return current
    },
    close() {
      current.db.close()
      rmSync(dir, { recursive: true, force: true })
    },
  }
}

function interrupted(state: PeerAdditions, publicKey: string) {
  state.incoming.set(publicKey, { challenge: 'local pending', signature: 'synthetic', accepted: 'pending' })
  state.failed({ publicKey, superseded: new Set() }, 'unreachable')
}

function proposal(publicKey: string, epoch = 'first') {
  return { publicKey, epoch, name: '同名电脑', address: null }
}

function markers(db: Database) {
  return db.prepare("SELECT key, value FROM preferences WHERE key GLOB 'remote.additionInterrupted.*'").all()
}

function relation(store: RemoteStore, id: string) {
  const peer = store.relationship(id)
  if (!peer) throw Error('missing relationship')
  return peer
}

it('已知中断在同一空库重新打开后仍暂停核对，普通待核对项不受影响', () => {
  const data = fixture()
  try {
    const { state, store } = data.current
    const first = store.saveRelationship(proposal('a'))
    const other = store.saveRelationship(proposal('b'))
    interrupted(state, first.publicKey)
    const a = relation(store, first.id)
    const b = relation(store, other.id)
    interrupted(state, first.publicKey)
    expect(markers(data.current.db)).toEqual([
      { key: expect.stringMatching(/^remote\.additionInterrupted\.[a-f0-9]{64}$/), value: '1' },
    ])
    for (const changed of [{ epoch: 'other' }, { grantorId: 'other' }, { granteeId: 'other' }, { publicKey: 'b' }]) {
      expect(state.status({ ...a, ...changed })).toBe('ready')
    }
    expect(state.status(a)).toBe('interrupted')
    expect(state.status(b)).toBe('ready')
    const reopened = data.reopen()
    const again = relation(reopened.store, a.grantorId)
    expect(again).toEqual(a)
    expect(reopened.state.status(again)).toBe('interrupted')
    expect(reopened.state.status(relation(reopened.store, b.granteeId))).toBe('ready')
  } finally {
    data.close()
  }
})

it('重开后重复收到提议或错码不解除暂停，本机添加成功后仍需核对', () => {
  const data = fixture()
  try {
    const { state, store } = data.current
    const initial = store.saveRelationship(proposal('a'))
    const original = relation(store, initial.id)
    interrupted(state, 'a')
    const retry = data.reopen()
    retry.store.saveRelationship(proposal('a'))
    const offer = { publicKey: 'a', superseded: new Set<string>() }
    retry.state.outgoing.set('retry', offer)
    expect(retry.state.status(original)).toBe('adding')
    retry.state.failed(offer, 'code-unknown')
    retry.state.outgoing.clear()
    expect(retry.state.status(original)).toBe('interrupted')
    retry.store.saveRelationship({ ...proposal('a'), address: 'local' })
    expect(retry.state.status(original)).toBe('ready')
    const after = data.reopen()
    const again = relation(after.store, initial.id)
    expect(again).toEqual(original)
    expect(again.confirmed).toBe(false)
    expect(after.state.status(again)).toBe('ready')
    expect(markers(after.db)).toHaveLength(0)
  } finally {
    data.close()
  }
})

it.each(['明确移除后重加', '同编号换代', '换编号换代'])('%s 不继承中断，保留同名另一台的标记', (mode) => {
  const data = fixture()
  try {
    const { state, store } = data.current
    const a = relation(store, store.saveRelationship(proposal('a')).id)
    const b = relation(store, store.saveRelationship(proposal('b')).id)
    interrupted(state, 'a')
    interrupted(state, 'b')
    const before = data.reopen()
    const remove = mode === '明确移除后重加'
    const crossed = mode === '同编号换代'
    if (remove) before.store.removeRelationship(a, true)
    const fresh = remove
      ? before.store.saveRelationship(proposal('a'))
      : before.store.saveRelationship({ ...proposal('a', 'second'), address: 'local' }, 100, { previous: a, crossed })
    const after = data.reopen()
    const next = relation(after.store, fresh.id)
    expect(next.granteeId === a.granteeId).toBe(crossed)
    expect(next.grantorId === a.grantorId).toBe(crossed)
    expect(next.epoch === a.epoch).toBe(remove)
    expect(next.confirmed).toBe(false)
    expect(after.state.status(next)).toBe('ready')
    expect(after.store.additionInterrupted(a)).toBe(false)
    expect(after.state.status(relation(after.store, b.grantorId))).toBe('interrupted')
    expect(markers(after.db)).toHaveLength(1)
  } finally {
    data.close()
  }
})

it('已核对关系和未完成过的普通记录不会凭空标为中断', () => {
  const data = fixture()
  try {
    const { state, store } = data.current
    const a = store.saveRelationship(proposal('a'))
    const b = store.saveRelationship(proposal('b'))
    store.confirmRelationship(a.id, 123)
    interrupted(state, 'a')
    state.failed({ publicKey: 'b', superseded: new Set() }, 'unreachable')
    const after = data.reopen()
    expect(after.state.status(relation(after.store, a.id))).toBe('confirmed')
    expect(after.state.status(relation(after.store, b.id))).toBe('ready')
    expect(markers(after.db)).toHaveLength(0)
  } finally {
    data.close()
  }
})
