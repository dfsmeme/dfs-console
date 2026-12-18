import { remoteProjectId } from '../../shared/api.ts'
import type { Database } from '../db.ts'
import { RemoteStore } from '../remote/store.ts'

export function grantedTestProject(db: Database) {
  const store = new RemoteStore(db)
  const publicKey = 'codex-remote-fixture'
  const name = '模拟工作台'
  const projectId = 'prj_01ARYZ6S41TSV4RRFFQ69G5FAV'
  const existing = store.peerByKey('grantor', publicKey)
  if (existing) return remoteProjectId(existing.id, projectId)
  const local = store.saveRelationship({ publicKey, name, epoch: 'test', address: null })
  store.confirmRelationship(local.id)
  const peer = store.relationship(local.id)
  if (!peer) throw new Error('模拟关系未建立')
  store.replaceGrantedProjects(peer.grantorId, [
    {
      projectId,
      name,
      title: null,
      engine: null,
      scopes: ['read'],
      generation: 1,
      firstGeneration: 1,
      expiresAt: Date.now() + 60_000,
    },
  ])
  return remoteProjectId(peer.grantorId, projectId)
}
