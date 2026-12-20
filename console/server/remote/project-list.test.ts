import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { remoteProjectId } from '../../shared/api.ts'
import { type Database, openDatabase } from '../db.ts'
import { RemoteGrantee } from './grantee.ts'
import type { PeerLinks } from './peer-links.ts'
import { ProjectListSync } from './project-list.ts'
import type { GrantedProjectMessage } from './protocol.ts'
import { RemoteStore } from './store.ts'

let client: ConstructorParameters<typeof PeerLinks>[1]
const sockets = new Map<string, { readyState: number; OPEN: number }>()
vi.mock('./peer-links.ts', () => ({
  PeerLinks: class {
    constructor(_deps: unknown, callbacks: typeof client) {
      client = callbacks
    }
    socket(id: string) {
      return sockets.get(id)
    }
  },
}))

function project(projectId: string, generation: number, firstGeneration = 1): GrantedProjectMessage {
  return {
    projectId,
    name: '演示',
    title: null,
    engine: null,
    scopes: ['read', 'edit'],
    generation,
    firstGeneration,
    expiresAt: 5000,
  }
}

describe('整份项目授权清单', () => {
  let db: Database
  let store: RemoteStore
  let peer: string
  let now: number
  const p = project('p', 2)
  const q = project('q', 1)
  const save = (...items: GrantedProjectMessage[]) => store.replaceGrantedProjects(peer, items, ++now)
  const state = (id: string) => store.grantedProjects(peer).find((item) => item.projectId === id)
  function confirm(publicKey: string) {
    const local = store.saveRelationship({ publicKey, name: '模拟工作台', epoch: 'test', address: null }, now)
    store.confirmRelationship(local.id, now)
    return store.relationship(local.id)?.grantorId ?? ''
  }
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    now = 100
    db = openDatabase(':memory:')
    store = new RemoteStore(db, () => now)
    peer = confirm('example')
    save(p, q)
    for (const id of ['p', 'q'])
      db.prepare(
        "INSERT INTO threads(id, project_id,provider,model,permission_mode,title,created_at,updated_at) VALUES (?,?, 'test','test','test','test',?,?)",
      ).run(id, remoteProjectId(peer, id), now, now)
  })
  afterEach(() => {
    vi.useRealTimers()
    sockets.clear()
    db.close()
  })

  it.each([
    { kind: '无编号', replace: true, conflict: 1, omission: undefined },
    { kind: '较小编号', replace: false, conflict: 6, omission: 5 },
    { kind: '相同编号', replace: false, conflict: 6, omission: 6 },
  ])('清单冲突后，$kind 的缺项清单不能恢复连接或封存 Q', ({ replace, conflict, omission }) => {
    const grantee = new RemoteGrantee({
      store,
      identity: { publicKey: 'local', fingerprint: 'local', sign: vi.fn() },
      name: () => '本机',
      publish: vi.fn(),
      now: () => now,
    })
    const other = confirm('other')
    const receive = (id: string, sequence: number | undefined, ...projects: GrantedProjectMessage[]) =>
      client.receive(id, { t: 'projects', sequence, projects, direct: ['https://example.invalid'] })
    const snapshot = (id: string) => ({
      online: grantee.online(id),
      origins: grantee.direct(id)?.origins.length,
      q: grantee.projects().find((item) => item.peerId === id && item.projectId === 'q')?.status,
    })
    const online = { online: true, origins: 1, q: 'online' }
    const paused = { online: false, origins: 0, q: 'offline' }
    for (const id of [peer, other]) {
      sockets.set(id, { readyState: 1, OPEN: 1 })
      receive(id, 4, p, q)
      expect(snapshot(id)).toEqual(online)
    }
    if (replace) {
      client.drop(peer)
      sockets.set(peer, { readyState: 1, OPEN: 1 })
      expect(snapshot(peer)).toEqual(paused)
    }
    receive(peer, conflict, project('p', 1))
    expect(snapshot(peer)).toEqual(paused)
    expect(store.closedThread('q')).toBe(false)
    const saveList = vi.spyOn(store, 'replaceGrantedProjects')
    receive(peer, omission, p)
    expect.soft(saveList.mock.calls.length).toBe(0)
    saveList.mockRestore()
    expect.soft(snapshot(peer)).toEqual(paused)
    expect.soft(store.closedThread('q')).toBe(false)
    expect(snapshot(other)).toEqual(online)
    receive(peer, conflict + 1, p, q)
    expect.soft(snapshot(peer)).toEqual(online)
    expect.soft(store.closedThread('q')).toBe(false)
    expect(store.closedThread('p')).toBe(false)
    expect(snapshot(other)).toEqual(online)
  })

  it('项目重复的清单也记下序号，无效序号不能抬高或重置最高值', () => {
    const sync = new ProjectListSync()
    const accept = vi.fn(() => true)
    expect(sync.update(3, [p, p], accept)).toBe('uncertain')
    for (const invalid of [0, -1, 4.5, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1])
      expect(sync.update(invalid, [p], accept)).toBe('uncertain')
    expect(sync.update(undefined, [p], accept)).toBe('uncertain')
    expect(sync.update(3, [p], accept)).toBe('older')
    expect(accept).not.toHaveBeenCalled()
    expect(sync.ready).toBe(false)
    expect(sync.update(4, [p, q], accept)).toBe('accepted')
    expect(sync.ready).toBe(true)
  })

  it.each([project('p', 1), { ...p, expiresAt: p.expiresAt + 1 }])(
    '整份清单存在不一致时不永久改变缺项，也不加入新项目 $generation',
    (invalid) => {
      save(invalid, project('r', 1))
      expect(state('p')).toMatchObject({ generation: 2, expiresAt: p.expiresAt, revokedAt: null })
      expect(state('q')?.revokedAt).toBeNull()
      expect(store.closedThread('q')).toBe(false)
      expect(state('r')).toBeUndefined()
      store = new RemoteStore(db, () => now)
      save(p, q)
      expect(state('q')?.revokedAt).toBeNull()
      expect(store.closedThread('q')).toBe(false)
    },
  )

  it('同一连接以整份序号判断先后，旧序号里的项目代次即使一致也不应用缺项', () => {
    const sync = new ProjectListSync()
    expect(sync.ready).toBe(false)
    const update = (sequence: number, ...projects: GrantedProjectMessage[]) =>
      sync.update(sequence, projects, () => save(...projects))
    expect(update(4, p, q)).toBe('accepted')
    expect(update(3, p)).toBe('older')
    expect(update(4, q)).toBe('older')
    expect(sync.ready).toBe(true)
    for (const id of ['p', 'q']) {
      expect(state(id)?.revokedAt).toBeNull()
      expect(store.closedThread(id)).toBe(false)
    }
    expect(update(5, p)).toBe('accepted')
    expect(store.closedThread('q')).toBe(true)
    expect(store.closedThread('p')).toBe(false)
    expect(update(6, p, q)).toBe('uncertain')
    expect(sync.ready).toBe(false)
    expect(state('q')?.revokedAt).not.toBeNull()
    expect(update(7, p, project('q', 2, 2))).toBe('accepted')
    expect(state('q')).toMatchObject({ generation: 2, revokedAt: null })
    expect(store.closedThread('q')).toBe(true)
  })

  it('缺少序号或项目代次矛盾时先暂停，随后有效清单恢复，换连接从等待首份开始', () => {
    const sync = new ProjectListSync()
    const update = (sequence: number | undefined, ...projects: GrantedProjectMessage[]) =>
      sync.update(sequence, projects, () => save(...projects))
    expect(update(9, p, q)).toBe('accepted')
    expect(update(undefined, p)).toBe('uncertain')
    expect(sync.ready).toBe(false)
    expect(update(10, project('p', 1))).toBe('uncertain')
    expect(sync.ready).toBe(false)
    expect(state('q')?.revokedAt).toBeNull()
    expect(store.closedThread('q')).toBe(false)
    expect(update(11, p, q)).toBe('accepted')
    expect(sync.ready).toBe(true)
    const next = new ProjectListSync()
    expect(next.ready).toBe(false)
    expect(next.update(1, [p, p], () => save(p))).toBe('uncertain')
    expect(next.ready).toBe(false)
    expect(next.update(2, [p, q], () => save(p, q))).toBe('accepted')
    expect(next.ready).toBe(true)
    expect(next.versions).toEqual({ storyboard: 1, shotlist: 1, editor: 1 })
    expect(next.update(3, [p, q], () => true, { shotlist: 2, editor: 0 })).toBe('accepted')
    expect(next.update(2, [p, q], () => true)).toBe('older')
    expect(next.versions).toEqual({ storyboard: null, shotlist: 2, editor: null })
    expect(next.update(4, [p, p], () => true)).toBe('uncertain')
    expect(next.versions).toBeUndefined()
    expect(store.closedThread('q')).toBe(false)
  })

  it('旧版无序号时也按整份代次核对，合法缺项仍然封存', () => {
    const sync = new ProjectListSync()
    const update = (...projects: GrantedProjectMessage[]) => sync.update(undefined, projects, () => save(...projects))
    expect(update(p, q)).toBe('accepted')
    expect(update(project('p', 1))).toBe('uncertain')
    expect(store.closedThread('q')).toBe(false)
    expect(update(p)).toBe('accepted')
    expect(store.closedThread('q')).toBe(true)
    expect(sync.ready).toBe(true)
  })

  it('可信清单缺项仍封存对应会话，新一代可以新开，旧会话不会恢复，另一个项目继续', () => {
    save(p)
    const revokedAt = now
    expect(state('q')?.revokedAt).toBe(revokedAt)
    expect(store.closedThread('q')).toBe(true)
    save(p, q)
    expect(state('q')?.revokedAt).toBe(revokedAt)
    save(p, project('q', 2, 2))
    expect(state('q')).toMatchObject({ generation: 2, revokedAt: null })
    expect(store.closedThread('q')).toBe(true)
    expect(store.closedThread('p')).toBe(false)
    expect(state('p')?.revokedAt).toBeNull()
  })
})
