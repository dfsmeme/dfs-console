import { expect, it } from 'vitest'
import { MIGRATIONS, openDatabase } from '../db.ts'
import { migrateInPlace } from '../db-migrations.ts'
import { fingerprintOf } from '../remote/identity.ts'
import { RemoteStore } from '../remote/store.ts'
import { workspacePeers } from './workspace-peers.ts'

function computer(id: number, name: string) {
  return { publicKey: Buffer.alloc(32, id).toString('base64'), name, epoch: 'first', address: null }
}

it('按电脑列出两个角色，同名才带指纹，未核对的记录也保留', () => {
  const db = openDatabase(':memory:')
  try {
    const store = new RemoteStore(db)
    expect(workspacePeers(store)).toEqual([])
    const b = store.saveRelationship(computer(1, 'B'))
    store.confirmRelationship(b.id)
    expect(workspacePeers(store)).toEqual(['B'])
    const other = store.saveRelationship(computer(2, 'B'))
    store.saveRelationship(computer(3, 'C'))
    expect(workspacePeers(store)).toEqual([
      `B (${fingerprintOf(b.publicKey)})`,
      `B (${fingerprintOf(other.publicKey)})`,
      'C',
    ])
  } finally {
    db.close()
  }
})

it('重连改名后用新名字，离线仍列出，移除后待通知不占一台', () => {
  const db = openDatabase(':memory:')
  try {
    const store = new RemoteStore(db)
    const b = store.saveRelationship(computer(1, 'B'))
    store.confirmRelationship(b.id)
    const peer = store.relationship(b.id)
    if (!peer) throw Error('missing relationship')
    store.saveRelationship(computer(2, 'C'))
    store.connected(peer, 'C', null)
    expect(workspacePeers(store)).toHaveLength(2)
    expect(workspacePeers(store)[0]).toBe(`C (${fingerprintOf(b.publicKey)})`)
    store.removeRelationship(peer, true)
    expect(store.removals()).toHaveLength(1)
    expect(workspacePeers(store)).toEqual(['C'])
  } finally {
    db.close()
  }
})

it('旧库的单向记录不漏，双向名称不同时沿用电脑设置一侧，迁移后仍按同一公钥去重', () => {
  const db = openDatabase(
    ':memory:',
    MIGRATIONS.filter((step) => step.version <= 9),
  )
  try {
    const store = new RemoteStore(db)
    const add = db.prepare('INSERT INTO remote_peers (id, role, name, public_key, created_at) VALUES (?,?,?,?,?)')
    const b = computer(1, 'B')
    const c = computer(2, 'C')
    const d = computer(3, 'D')
    add.run('b', 'grantee', b.name, b.publicKey, 1)
    add.run('c', 'grantor', c.name, c.publicKey, 2)
    add.run('d1', 'grantor', 'B', d.publicKey, 3)
    add.run('d2', 'grantee', d.name, d.publicKey, 4)
    expect(workspacePeers(store).sort()).toEqual(['B', 'C', 'D'])
    migrateInPlace(db, MIGRATIONS)
    expect(store.peers('grantor')).toHaveLength(3)
    expect(workspacePeers(store)).toEqual(store.peers('grantee').map((peer) => peer.name))
    expect(workspacePeers(store)).toEqual(['B', 'C', 'D'])
  } finally {
    db.close()
  }
})
