import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { DEFAULT_MODEL_TRAITS, type RemoteScope, remoteProjectId, type ThreadStreamMessage } from '../../shared/api.ts'
import { type Database, openDataDir } from '../db.ts'
import { EventHub } from '../events.ts'
import { Projects } from '../projects.ts'
import { FakeSession } from '../testing.ts'
import { Conversations } from '../threads/conversations.ts'
import { ThreadTitles } from '../titles/thread-titles.ts'
import type { Titler } from '../titles/titler.ts'
import { RemoteGrantee } from './grantee.ts'
import { RemoteStore } from './store.ts'

vi.mock('./peer-links.ts', () => ({
  PeerLinks: class {
    socket = vi.fn()
    close() {}
  },
}))

let home: string
let db: Database
let remote: RemoteStore
let chats: Conversations

function open() {
  db = openDataDir(home)
  remote = new RemoteStore(db)
  chats = new Conversations({ db, providers: [], projects: new Projects(db, { home }), hub: new EventHub() })
}

async function close() {
  await chats.shutdown()
  db.close()
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], now: 1700000000000 })
  home = mkdtempSync(join(tmpdir(), 'dfs-history-'))
  open()
})
afterEach(async () => {
  await close()
  vi.useRealTimers()
  rmSync(home, { recursive: true, force: true })
})

function relationship(epoch = 'first', publicKey = 'synthetic', confirmed = true) {
  const peer = remote.saveRelationship({ publicKey, name: '同名电脑', epoch, address: null })
  if (confirmed) remote.confirmRelationship(peer.id)
  const link = remote.relationship(peer.id)
  if (!link) throw Error('missing synthetic relationship')
  return { ...link, project: remoteProjectId(link.grantorId, 'prj_same') }
}

function project(scopes: RemoteScope[], generation = 1, firstGeneration = 1) {
  return {
    projectId: 'prj_same',
    title: null,
    engine: null,
    name: '同名项目',
    scopes,
    expiresAt: Date.now() + 60000,
    generation,
    firstGeneration,
  }
}

function save(projectId: string, id: string) {
  const thread = chats.store.create({
    id,
    projectId,
    title: id,
    provider: 'codex',
    model: 'mock',
    permissionMode: 'supervised',
    traits: DEFAULT_MODEL_TRAITS,
    providerSessionId: null,
  })
  const turnId = `turn_${id}`
  chats.store.append(thread.id, { kind: 'item', itemId: 'question', turnId, data: { type: 'user', text: '问题' } })
  chats.store.append(thread.id, { kind: 'turn', itemId: turnId, turnId, data: { type: 'started' } })
  chats.store.append(thread.id, {
    kind: 'item',
    itemId: 'reply',
    turnId,
    data: { type: 'assistant', text: '已收到', streaming: false },
  })
  chats.store.append(thread.id, { kind: 'turn', itemId: turnId, turnId, data: { type: 'completed' } })
  return thread
}

function replay(id: string, after = 0) {
  const messages: ThreadStreamMessage[] = []
  chats.follow(id, after, (event) => messages.push(event))()
  return messages
}

it.each(['A1', 'A3', 'A2', '直接解除'])(
  '%s 先有读权的会话在权限变化、解除和重开后仍能读到原有范围',
  async (scenario) => {
    const link = relationship()
    remote.replaceGrantedProjects(link.grantorId, [project(scenario === 'A3' ? ['read', 'edit'] : ['read'])])
    const saved = save(link.project, 'thr_saved')
    const previous = replay(saved.id)
    if (scenario === 'A1' || scenario === 'A2') {
      remote.replaceGrantedProjects(link.grantorId, [])
      expect(remote.closedThread(saved.id)).toBe(true)
    }
    if (scenario === 'A1' || scenario === 'A3') {
      remote.replaceGrantedProjects(link.grantorId, [project(['edit'], 2, scenario === 'A1' ? 2 : 1)])
      expect(remote.grantedProjects(link.grantorId)[0].scopes).toEqual(['edit'])
      expect.soft(remote.threadAccess(saved)).toBe('history')
      await close()
      open()
      chats.recover()
      expect(replay(saved.id)).toEqual(previous)
      expect(remote.closedThread(saved.id)).toBe(true)
    }
    remote.removeRelationship(link, false)
    for (const reopen of [false, true]) {
      if (reopen) {
        await close()
        open()
        chats.recover()
      }
      expect(chats.listAll(new Set(), true).map((row) => row.id)).toEqual([saved.id])
      expect(chats.listForBrowser(link.project).map((row) => row.id)).toEqual([saved.id])
      expect(remote.threadAccess(saved)).toBe('history')
      expect(chats.store.lastReply(saved.id)).toBe('已收到')
      expect(replay(saved.id)).toEqual(previous)
      expect(remote.closedThread(saved.id)).toBe(true)
      expect(() => chats.checkAccess(saved, true)).toThrow()
      expect(remote.grantedProjects(link.grantorId)).toEqual([])
    }
  },
)

it('只凭停发标记、未核对、未获读权、已失权后才出现的会话和委托记录都没有阅读依据', () => {
  for (const confirmed of [false, true]) {
    const link = relationship(String(confirmed), 'same', confirmed)
    remote.replaceGrantedProjects(link.grantorId, [project(confirmed ? ['edit'] : ['read'])])
    const denied = save(link.project, `thr_denied_${confirmed}`)
    remote.replaceGrantedProjects(link.grantorId, [])
    expect(remote.closedThread(denied.id)).toBe(true)
    remote.removeRelationship(link, false)
    expect(remote.threadAccess(denied)).toBe('hidden')
    expect(() => replay(denied.id)).toThrow()
  }
  const link = relationship()
  remote.replaceGrantedProjects(link.grantorId, [project(['read'])])
  const delegated = save(link.project, 'thr_delegated_hidden')
  const unknown = save(remoteProjectId(link.grantorId, 'prj_unknown'), 'thr_unknown')
  remote.replaceGrantedProjects(link.grantorId, [])
  const late = save(link.project, 'thr_late')
  remote.removeRelationship(link, false)
  for (const row of [delegated, unknown, late]) {
    expect(remote.threadAccess(row)).toBe('hidden')
    expect(() => replay(row.id)).toThrow()
  }
  expect(chats.listAll(new Set(), true)).toEqual([])
})

it.each(['撤销', '连续改为仅改', '直接解除'])(
  '%s 前按事件序号限定范围，旧链接、预览、原连接和重开都不展示后来内容',
  async (change) => {
    const link = relationship()
    remote.replaceGrantedProjects(link.grantorId, [project(['read', 'edit'])])
    const saved = save(link.project, 'thr_saved')
    const replayed = replay(saved.id)
    const summary = chats.summary(saved)
    const events = chats.store.eventsAfter(saved.id, 0)
    const cursor = events[1].seq
    const partial = replay(saved.id, cursor)
    const live: ThreadStreamMessage[] = []
    const stop = chats.follow(saved.id, 0, (message) => live.push(message))
    if (change === '直接解除') remote.removeRelationship(link, false)
    else remote.replaceGrantedProjects(link.grantorId, change === '撤销' ? [] : [project(['edit'], 2)])
    const late = save(link.project, 'thr_unauthorized')
    const append = (event: Parameters<typeof chats.store.append>[1]) =>
      chats.bus.publish(chats.store.append(saved.id, event, 1))
    const turnId = events[1].turnId
    append({
      kind: 'item',
      itemId: 'reply',
      turnId,
      data: { type: 'assistant', text: '未获准的新版本', streaming: false },
    })
    const hash = 'f'.repeat(64)
    append({
      kind: 'item',
      itemId: 'frame',
      turnId,
      data: {
        type: 'tool',
        name: 'mock',
        input: '',
        output: '迟到的预览',
        status: 'completed',
        images: [{ hash, mimeType: 'image/png', caption: null }],
      },
    })
    append({ kind: 'turn', itemId: turnId, turnId, data: { type: 'failed', error: '迟到的错误' } })
    chats.store.rename(saved.id, '迟到的标题', 'auto')
    chats.store.touch(saved.id, saved.updatedAt + 1000)
    stop()
    expect.soft(live).toEqual(replayed)
    if (change !== '直接解除') remote.removeRelationship(link, false)
    for (const reopen of [false, true]) {
      if (reopen) {
        await close()
        open()
        chats.recover()
      }
      expect.soft(chats.listAll(new Set(), true)).toEqual([{ ...summary, historyThrough: events[3].seq }])
      expect.soft(chats.store.lastReply(saved.id)).toBe('已收到')
      expect.soft(replay(saved.id)).toEqual(replayed)
      expect.soft(replay(saved.id, cursor)).toEqual(partial)
      expect.soft(replay(saved.id, events[3].seq)).toEqual([{ kind: 'backlog', seq: events[3].seq, events: [] }])
      expect.soft(remote.threadAccess(late)).toBe('hidden')
      expect.soft(chats.store.imageReferences(hash).some((ref) => chats.threadAccess(ref) !== 'hidden')).toBe(false)
    }
  },
)

it('重授和同公钥重加不借旧会话读取新数据，同名同 ID 的本机和另一台互不影响', async () => {
  const first = relationship()
  const second = relationship('other', 'other-key')
  for (const link of [first, second]) remote.replaceGrantedProjects(link.grantorId, [project(['read'])])
  const saved = save(first.project, 'thr_first')
  const other = save(second.project, 'thr_other')
  const local = save('prj_same', 'thr_local')
  remote.replaceGrantedProjects(first.grantorId, [])
  remote.replaceGrantedProjects(first.grantorId, [project(['edit'], 2, 2)])
  const never = save(first.project, 'thr_never')
  remote.replaceGrantedProjects(first.grantorId, [project(['read'], 3, 2)])
  expect(remote.closedThread(saved.id)).toBe(true)
  expect(remote.threadAccess(never)).toBe('hidden')
  const fresh = save(first.project, 'thr_fresh')
  expect(remote.threadAccess(fresh)).toBe('current')
  remote.removeRelationship(first, false)
  await close()
  open()
  const again = relationship('new')
  remote.replaceGrantedProjects(again.grantorId, [project(['read'])])
  const next = save(again.project, 'thr_next')
  expect(again.grantorId).not.toBe(first.grantorId)
  remote.removeRelationship(first, false)
  expect(remote.relationship(again.grantorId)).toMatchObject({ epoch: 'new', confirmed: true })
  expect(
    chats
      .list(first.project)
      .map((row) => row.id)
      .sort(),
  ).toEqual([saved.id, fresh.id].sort())
  expect(chats.list(again.project).map((row) => row.id)).toEqual([next.id])
  for (const row of [saved, fresh]) {
    expect(remote.threadAccess(row)).toBe('history')
    expect(remote.closedThread(row.id)).toBe(true)
    expect(() => chats.checkAccess(row, true)).toThrow()
  }
  expect(remote.threadAccess(never)).toBe('hidden')
  for (const row of [next, other, local]) {
    expect(remote.threadAccess(row)).toBe('current')
    expect(remote.closedThread(row.id)).toBe(false)
  }
})

it('同次推送中另一项目代次过旧，整份拒绝，不提前固定仍可读项目的范围', () => {
  const link = relationship()
  const other = { ...project(['read'], 2), projectId: 'prj_other' }
  remote.replaceGrantedProjects(link.grantorId, [project(['read']), other])
  const saved = save(link.project, 'thr_saved')
  remote.replaceGrantedProjects(link.grantorId, [{ ...other, generation: 1 }])
  expect(remote.closedThread(saved.id)).toBe(false)
  chats.store.append(saved.id, {
    kind: 'item',
    itemId: 'reply',
    turnId: 'turn',
    data: { type: 'assistant', text: '仍获准', streaming: false },
  })
  remote.removeRelationship(link, false)
  expect(chats.store.lastReply(saved.id)).toBe('仍获准')
  expect(JSON.stringify(replay(saved.id))).toContain('仍获准')
})

it('同一关系重新获得读权限前没有依据的行不能补成历史，读取过的老会话也不得恢复发送', async () => {
  const link = relationship()
  const before = save(link.project, 'thr_before')
  remote.replaceGrantedProjects(link.grantorId, [project(['read', 'edit'])])
  const readable = save(link.project, 'thr_original')
  remote.replaceGrantedProjects(link.grantorId, [project(['read'], 2)])
  expect(remote.threadAccess(readable)).toBe('current')
  expect(remote.closedThread(readable.id)).toBe(false)
  remote.replaceGrantedProjects(link.grantorId, [project(['edit'], 3)])
  const later = save(link.project, 'thr_later')
  expect(remote.closedThreads(link.project)).toEqual([readable.id])
  remote.replaceGrantedProjects(link.grantorId, [project(['read', 'edit'], 4)])
  const current = save(link.project, 'thr_current')
  expect(remote.threadAccess(current)).toBe('current')
  expect(remote.threadAccess(readable)).toBe('history')
  expect(remote.closedThread(readable.id)).toBe(true)
  expect(chats.listAll(new Set([link.project])).map((row) => row.id)).toEqual([current.id])
  await expect(chats.send(readable.id, '不可续发')).rejects.toThrow()
  expect(() => chats.queue(readable.id, '不可补发', { threadId: 'x', title: 'x' })).toThrow()
  for (const row of [before, later]) expect(remote.threadAccess(row)).toBe('hidden')
  remote.removeRelationship(link, false)
  expect(
    chats
      .list(link.project)
      .map((row) => row.id)
      .sort(),
  ).toEqual([current.id, readable.id].sort())
  expect(chats.store.eventsAfter(readable.id, 0)).toHaveLength(4)
})

it('到期通知晚于本机截止时间，不能把截止之后的事件或会话加入历史', () => {
  const link = relationship()
  const grant = project(['read'])
  remote.replaceGrantedProjects(link.grantorId, [grant])
  const saved = save(link.project, 'thr_expiring')
  const previous = replay(saved.id)
  const late = {
    kind: 'item',
    itemId: 'reply',
    turnId: 'late-turn',
    data: { type: 'assistant', text: '过期后才出现', streaming: false },
  } as const
  chats.store.append(saved.id, late, grant.expiresAt)
  chats.store.rename(saved.id, '到期后才改的标题', 'auto')
  chats.store.touch(saved.id, grant.expiresAt + 15)
  const other = chats.store.create({
    ...saved,
    id: 'thr_after_expiry',
    now: grant.expiresAt,
    traits: DEFAULT_MODEL_TRAITS,
  })
  chats.store.append(other.id, late, grant.expiresAt + 10)
  remote.replaceGrantedProjects(link.grantorId, [], grant.expiresAt + 100)
  remote.removeRelationship(link, false)
  expect(remote.threadAccess(other)).toBe('hidden')
  expect(chats.list(link.project)[0].title).toBe('问题')
  expect(chats.list(link.project)[0].updatedAt).toBeLessThan(grant.expiresAt)
  expect(replay(saved.id)).toEqual(previous)
  expect(chats.store.lastReply(saved.id)).toBe('已收到')
})

it('没有可核对的事件、只有旧停发记录、旧会话删除后复用 ID 都不沿用阅读范围', () => {
  const link = relationship()
  remote.replaceGrantedProjects(link.grantorId, [project(['read'])])
  const saved = save(link.project, 'thr_once')
  const stopped = save(link.project, 'thr_no_evidence')
  db.prepare('INSERT INTO remote_closed_threads (thread_id) VALUES (?)').run(stopped.id)
  const empty = chats.store.create({ ...saved, id: 'thr_empty', traits: DEFAULT_MODEL_TRAITS })
  remote.removeRelationship(link, false)
  expect(remote.threadAccess(saved)).toBe('history')
  expect(remote.threadAccess(empty)).toBe('hidden')
  expect(remote.threadAccess(stopped)).toBe('hidden')
  chats.store.delete(saved.id)
  const replaced = save(link.project, saved.id)
  expect(remote.threadAccess(replaced)).toBe('hidden')
  expect(() => replay(replaced.id)).toThrow()
})

it('缺损的范围、错用另一会话的截止事件或另一项目的依据时，列表和旧链接均拒绝', () => {
  const link = relationship()
  remote.replaceGrantedProjects(link.grantorId, [project(['read'])])
  const saved = save(link.project, 'thr_original')
  const other = save(link.project, 'thr_other')
  remote.removeRelationship(link, false)
  const key = `remote.localHistory.${saved.id}`
  const row = db.prepare('SELECT value FROM preferences WHERE key=?').get(key) as { value: string }
  const proof = JSON.parse(row.value)
  for (const value of [
    '{',
    '{}',
    JSON.stringify({ ...proof, seq: chats.store.eventsAfter(other.id, 0)[0].seq }),
    JSON.stringify({ ...proof, project: remoteProjectId(link.grantorId, 'prj_other') }),
  ]) {
    db.prepare('UPDATE preferences SET value=? WHERE key=?').run(value, key)
    expect(chats.listAll(new Set(), true).map((thread) => thread.id)).toEqual([other.id])
    expect(() => replay(saved.id)).toThrow()
  }
})

it.each([0, 1])('本机到期后 %i 毫秒，未收到清单也按原实收范围读，原订阅、重开和迟到的解除都不扩大', async (offset) => {
  const link = relationship()
  const grant = project(['read', 'edit'])
  remote.replaceGrantedProjects(link.grantorId, [grant])
  const saved = save(link.project, 'thr_limit')
  const frame = (hash: string) =>
    chats.store.append(saved.id, {
      kind: 'item',
      itemId: 'tool',
      turnId: 'turn',
      data: {
        type: 'tool',
        name: 'mock',
        input: '',
        output: 'image',
        status: 'completed',
        images: [{ hash, mimeType: 'image/png', caption: null }],
      },
    })
  const beforeHash = 'a'.repeat(64)
  const afterHash = 'b'.repeat(64)
  const before = frame(beforeHash)
  const events = replay(saved.id)
  const live: ThreadStreamMessage[] = []
  const stop = chats.follow(saved.id, before.seq, (message) => live.push(message))
  vi.setSystemTime(grant.expiresAt - 1)
  expect(chats.threadAccess(saved)).toBe('current')
  expect(chats.summary(saved).historyThrough).toBeUndefined()
  vi.setSystemTime(grant.expiresAt + offset)
  chats.bus.publish(
    chats.store.append(saved.id, {
      kind: 'item',
      itemId: 'reply',
      turnId: 'turn',
      data: { type: 'assistant', text: '截止后的替换', streaming: false },
    }),
  )
  chats.bus.publish(frame(afterHash))
  stop()
  expect.soft(live).toEqual([{ kind: 'backlog', seq: before.seq, events: [] }])
  const late = save(link.project, 'thr_late')
  for (const stage of ['到期', '重开', '解除']) {
    if (stage === '重开') {
      await close()
      open()
      chats.recover()
    }
    if (stage === '解除') remote.removeRelationship(link, false)
    expect.soft(chats.store.lastReply(saved.id)).toBe('已收到')
    expect.soft(chats.threadAccess(saved)).toBe('history')
    expect.soft(chats.summary(saved).historyThrough).toBe(before.seq)
    expect.soft(chats.threadAccess(late)).toBe('hidden')
    expect.soft(chats.store.lastReply(late.id)).toBeNull()
    expect.soft(chats.store.backlog(late.id, 0)).toEqual([])
    expect.soft(chats.listAll(new Set([link.project]), true).map((row) => row.id)).toEqual([saved.id])
    expect.soft(replay(saved.id)).toEqual(events)
    expect.soft(replay(saved.id, before.seq)).toEqual([{ kind: 'backlog', seq: before.seq, events: [] }])
    const visible = (hash: string) =>
      chats.store.imageReferences(hash).some((ref) => chats.threadAccess(ref) !== 'hidden')
    expect.soft(visible(beforeHash)).toBe(true)
    expect.soft(visible(afterHash)).toBe(false)
    expect.soft(remote.closedThread(saved.id)).toBe(true)
    expect.soft(() => chats.checkAccess(saved, true)).toThrow()
  }
})

it('到期后的首次操作是重开恢复，不能追加失败、批准或补发记录', async () => {
  const link = relationship()
  const grant = project(['read'])
  remote.replaceGrantedProjects(link.grantorId, [grant])
  const saved = save(link.project, 'thr_open')
  chats.store.append(saved.id, { kind: 'turn', turnId: 'incomplete', itemId: 'incomplete', data: { type: 'started' } })
  chats.store.append(saved.id, {
    kind: 'approval',
    turnId: 'incomplete',
    itemId: 'approval',
    data: {
      state: 'pending',
      kind: 'tool',
      name: 'mock',
      input: '',
      reason: null,
      turnId: 'incomplete',
      itemId: null,
    },
  })
  chats.store.append(saved.id, {
    kind: 'item',
    turnId: 'incomplete',
    itemId: 'user:steer_mock',
    data: { type: 'user', text: '插话', steer: 'pending' },
  })
  const previous = replay(saved.id)
  const raw = chats.store.eventsAfter(saved.id, 0)
  const last = chats.store.lastTurn(saved.id)
  await close()
  vi.setSystemTime(grant.expiresAt)
  open()
  chats.recover()
  expect.soft(chats.store.eventsAfter(saved.id, 0)).toEqual(raw)
  expect.soft(chats.summary(chats.get(saved.id)).lastTurn).toEqual(last)
  expect.soft(replay(saved.id)).toEqual(previous)
  expect.soft(chats.summary(saved).state).toBe('idle')
  await expect(chats.stop(saved.id)).rejects.toThrow()
})

it('截止时主动通知页面，本机发送及对端请求在进入连接前被拒绝', async () => {
  const link = relationship()
  const grant = project(['read'])
  remote.replaceGrantedProjects(link.grantorId, [grant])
  const saved = save(link.project, 'thr_no_send')
  const publish = vi.fn()
  const grantee = new RemoteGrantee({
    store: remote,
    publish,
    name: () => 'mock',
    identity: { publicKey: 'test', fingerprint: 'test', sign: () => '' },
  })
  try {
    vi.advanceTimersByTime(59999)
    expect(publish).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect.soft(publish).toHaveBeenCalledOnce()
    await expect
      .soft(grantee.call(link.grantorId, grant.projectId, 'project.info', {}))
      .rejects.toMatchObject({ code: 'expired' })
    expect.soft(grantee.links.socket).not.toHaveBeenCalled()
    expect.soft(grantee.closedThreads(link.project)).toEqual([saved.id])
    expect.soft(() => chats.queue(saved.id, '排队', { threadId: 'x', title: 'x' })).toThrow()
    await expect.soft(chats.send(saved.id, '发送')).rejects.toMatchObject({ status: 409 })
    expect(chats.queuedCount()).toBe(0)
  } finally {
    grantee.close()
  }
})

it('按期续读保持当前，过期后才恢复的授权不能复活旧会话或影响另一台电脑', () => {
  const link = relationship()
  const other = relationship('another', 'another-key')
  const grant = project(['read'])
  remote.replaceGrantedProjects(link.grantorId, [grant])
  remote.replaceGrantedProjects(other.grantorId, [{ ...grant, expiresAt: grant.expiresAt + 5000 }])
  const saved = save(link.project, 'thr_continuous')
  const second = save(other.project, 'thr_other')
  vi.setSystemTime(grant.expiresAt - 1)
  remote.replaceGrantedProjects(link.grantorId, [{ ...grant, generation: 2, expiresAt: grant.expiresAt + 100 }])
  vi.setSystemTime(grant.expiresAt)
  expect(chats.threadAccess(saved)).toBe('current')
  expect(remote.closedThread(saved.id)).toBe(false)
  vi.setSystemTime(grant.expiresAt + 100)
  remote.replaceGrantedProjects(link.grantorId, [{ ...grant, generation: 3, expiresAt: grant.expiresAt + 200 }])
  expect.soft(chats.threadAccess(saved)).toBe('history')
  expect.soft(remote.closedThread(saved.id)).toBe(true)
  expect(chats.threadAccess(save(link.project, 'thr_new'))).toBe('current')
  expect(chats.threadAccess(second)).toBe('current')
})

it('到期封存失败时，阅读依据与停发标记一同回滚，重开后依然按原期限处理', async () => {
  const link = relationship()
  const grant = project(['read'])
  remote.replaceGrantedProjects(link.grantorId, [grant])
  const saved = save(link.project, 'thr_rollback')
  db.exec(
    "CREATE TEMP TRIGGER fail_close BEFORE INSERT ON remote_closed_threads BEGIN SELECT RAISE(ABORT, 'interrupted'); END",
  )
  vi.setSystemTime(grant.expiresAt)
  expect(() => chats.threadAccess(saved)).toThrow('interrupted')
  expect(db.prepare('SELECT 1 FROM preferences WHERE key=?').get(`remote.localHistory.${saved.id}`)).toBeUndefined()
  expect(db.prepare('SELECT 1 FROM remote_closed_threads').get()).toBeUndefined()
  await close()
  open()
  expect(chats.threadAccess(saved)).toBe('history')
  expect(chats.store.lastReply(saved.id)).toBe('已收到')
  expect(remote.grantedProjects(link.grantorId)[0].revokedAt).toBeNull()
})

it.each(['自动', '手动重新生成', '直接改名', '底层改名'])(
  '仅有%s的结果迟到，未发生后续事件也不保留迟到标题',
  async (path) => {
    const link = relationship()
    const grant = project(['read'])
    remote.replaceGrantedProjects(link.grantorId, [grant])
    const saved = save(link.project, 'thr_title')
    const before = chats.store.eventsAfter(saved.id, 0)
    const generate = vi.fn(async () => ({ title: '迟到标题', needsRefinement: false }))
    const titles = new ThreadTitles({
      conversations: chats,
      titler: { enabled: true, generate } as unknown as Titler,
      projectName: () => 'mock',
      failedText: () => 'failed',
    })
    if (path === '自动') for (const observer of chats.createObservers) observer(saved, { text: '问题', cards: [] })
    const result = path === '手动重新生成' ? titles.retitle(saved.id) : null
    if (result || path === '自动') expect(generate).toHaveBeenCalledOnce()
    vi.setSystemTime(grant.expiresAt)
    if (path === '直接改名') expect.soft(() => chats.rename(saved.id, '迟到标题')).toThrow()
    if (path === '底层改名') chats.store.rename(saved.id, '迟到标题', 'agent')
    if (result) expect.soft(await result).toMatchObject({ ok: false })
    await titles.idle()
    expect.soft(chats.get(saved.id).title).toBe(saved.title)
    expect.soft(chats.summary(chats.get(saved.id)).title).toBe(saved.title)
    if (path === '自动') remote.replaceGrantedProjects(link.grantorId, [])
    remote.removeRelationship(link, false)
    await close()
    open()
    chats.recover()
    expect(chats.store.eventsAfter(saved.id, 0)).toEqual(before)
    expect(chats.list(link.project)[0].title).toBe(saved.title)
  },
)

it('标题在按期续权后可更新，到期后创建观察和再次请求都不再生成', async () => {
  const link = relationship()
  const grant = project(['read'])
  remote.replaceGrantedProjects(link.grantorId, [grant])
  const saved = save(link.project, 'thr_in_time')
  const generate = vi.fn(async () => ({ title: '正常新标题', needsRefinement: false }))
  const titles = new ThreadTitles({
    conversations: chats,
    titler: { enabled: true, generate } as unknown as Titler,
    projectName: () => 'mock',
    failedText: () => 'failed',
  })
  const first = titles.retitle(saved.id)
  remote.replaceGrantedProjects(link.grantorId, [{ ...grant, generation: 2, expiresAt: grant.expiresAt + 100 }])
  vi.setSystemTime(grant.expiresAt)
  expect(await first).toMatchObject({ ok: true, thread: { title: '正常新标题' } })
  vi.setSystemTime(grant.expiresAt + 100)
  for (const observer of chats.createObservers) observer(saved, { text: '问题', cards: [] })
  expect(await titles.retitle(saved.id)).toMatchObject({ ok: false })
  await titles.idle()
  expect(generate).toHaveBeenCalledOnce()
  expect(chats.list(link.project)[0].title).toBe('正常新标题')
})

it.each(['停止', '等待批准时停止', '自然结束'])(
  '到期时助手仍在运行，%s 后通知页面空闲，不访问对端也不续发',
  async (end) => {
    const link = relationship()
    const grant = project(['read'])
    remote.replaceGrantedProjects(link.grantorId, [grant])
    const saved = save(link.project, 'thr_running')
    await chats.shutdown()
    const hub = new EventHub()
    const publish = vi.fn()
    hub.subscribe(publish)
    const turnChanges = vi.fn(async () => ({ files: [], plugins: [], undone: false }))
    let session!: FakeSession
    chats = new Conversations({
      db,
      hub,
      projects: new Projects(db, { home }),
      providers: [
        {
          id: 'codex',
          open: (ctx) => (session = new FakeSession(ctx)),
          status: vi.fn(),
          invalidate: vi.fn(),
          config: vi.fn(),
          newSessionId: () => null,
          shutdown: async () => {},
        },
      ],
      remote: {
        owns: (id) => id === link.project,
        resolve: (id) => ({ id, name: 'mock', dir: home }),
        place: (id) => ({ home, workDir: home, key: id }),
        servers: () => [],
        instructions: () => '',
        regranted: () => '',
        scopes: () => null,
        ready: async () => null,
        blocked: () => null,
        forget: vi.fn(),
        turnChanges,
        turnPatch: vi.fn(),
        undo: vi.fn(),
      },
    })
    await chats.send(saved.id, '运行中的任务')
    expect(chats.queue(saved.id, '不得补发', { threadId: 'src', title: 'mock' })).toBe('queued')
    const waiting =
      end === '等待批准时停止'
        ? session.ctx.sink.approval(null, { kind: 'tool', name: 'mock', input: '', reason: null })
        : null
    const previous = replay(saved.id)
    vi.setSystemTime(grant.expiresAt)
    expect(chats.threadAccess(saved)).toBe('history')
    expect(chats.summary(saved).state).toBe(waiting ? 'waiting' : 'running')
    publish.mockClear()
    if (waiting) {
      const id = chats.pendingApprovals(saved.id)[0].approvalId
      expect.soft(() => chats.respond(id, { decision: 'accept', feedback: null })).toThrow()
      const late = session.ctx.sink.approval(null, { kind: 'tool', name: 'late', input: '', reason: null })
      expect(chats.pendingApprovals(saved.id)).toHaveLength(1)
      expect(await late).toMatchObject({ decision: 'cancel' })
    }
    if (end !== '自然结束') await chats.stop(saved.id)
    else session.ctx.sink.turnEnded({ status: 'completed' })
    if (waiting) expect.soft(await waiting).toMatchObject({ decision: 'cancel' })
    expect(session.stops).toBe(end === '自然结束' ? 0 : 1)
    expect(chats.summary(saved).state).toBe('idle')
    expect.soft(publish).toHaveBeenCalledWith({ type: 'remote' })
    expect.soft(turnChanges).not.toHaveBeenCalled()
    expect(chats.queuedCount()).toBe(0)
    expect(session.turns).toHaveLength(1)
    expect(replay(saved.id)).toEqual(previous)
    await expect(chats.stop(saved.id)).rejects.toMatchObject({ status: 409 })
  },
)
