import type { UploadBatchSummary, UploadSession } from '@dfs/contracts'
import { UploadTarget } from '@dfs/contracts/uploads'
import type { LocalItem, UploadSnapshot } from '@dfs/ui/lib/upload-center'
import { describe, expect, it } from 'vitest'
import { draftThreadKey, newAgentDraft } from '../agent-draft'
import { deliveredHeldItem, statusOf, uploadDrafts, uploadToCancel } from './card-state'
import { draftSnapshot, threadSnapshot, threadUploads } from './center'
import { ThreadSelection } from './thread-selection'

const ME = 'dev#tab1'

function item(patch: Partial<UploadSession> = {}): UploadSession {
  return {
    id: 'u1',
    batchId: 'b1',
    ordinal: 0,
    name: 'big.mp4',
    size: 100,
    lastModified: null,
    offset: 12,
    state: 'uploading',
    projectId: null,
    folderPath: null,
    assetId: null,
    duplicate: false,
    expired: false,
    error: null,
    sender: null,
    createdAt: 1,
    updatedAt: 1,
    ...patch,
  }
}

function local(patch: Partial<LocalItem> = {}): LocalItem {
  return {
    id: 'u1',
    batchId: 'b1',
    name: 'big.mp4',
    size: 100,
    sent: 30,
    speed: null,
    phase: 'sending',
    error: null,
    fixes: [],
    pageOnly: false,
    ...patch,
  }
}

function snapshot(patch: Partial<UploadSnapshot>): UploadSnapshot {
  const localByBatch = new Map<string, LocalItem[]>()
  for (const item of Object.values(patch.local ?? {}))
    localByBatch.set(item.batchId, [...(localByBatch.get(item.batchId) ?? []), item])
  const batch = {
    id: 'b1',
    deviceId: 'dev',
    target: { kind: 'thread', projectId: 'p1', threadKey: 't1', title: null },
  } as UploadBatchSummary
  return {
    held: [],
    loaded: true,
    device: 'dev',
    batches: [batch],
    items: {},
    local: {},
    localByBatch,
    moving: false,
    error: null,
    resumable: [],
    unmatched: {},
    sender: ME,
    ...patch,
  }
}

describe('输入框上方文件卡片的状态', () => {
  it('这个页面在送：正在上传，用页面上的字节数', () => {
    expect(statusOf(item({ sender: ME }), local(), ME)).toEqual({ status: 'sending', sent: 30, error: null })
  })

  it('刷新、关掉浏览器以后这台设备没人在送：没传完，停在服务端收到的位置', () => {
    expect(statusOf(item(), undefined, ME)).toMatchObject({ status: 'stopped', sent: 12 })
    expect(statusOf(item({ sender: ME }), undefined, ME)).toMatchObject({ status: 'stopped' })
  })

  it('同一台设备的别的页面在送：正在上传，不算没传完；这边排着的也一样', () => {
    expect(statusOf(item({ sender: 'dev#tab2' }), undefined, ME)).toMatchObject({ status: 'sending', sent: 12 })
    expect(statusOf(item({ sender: 'dev#tab2' }), local({ phase: 'pending' }), ME)).toMatchObject({
      status: 'sending',
    })
  })

  it('暂停、断网、排队、校验各写各的', () => {
    expect(statusOf(item({ state: 'paused' }), undefined, ME).status).toBe('paused')
    expect(statusOf(item({ state: 'paused' }), local({ phase: 'pending' }), ME).status).toBe('paused')
    expect(statusOf(item(), local({ phase: 'retrying', error: '网络中断，稍后自动继续上传' }), ME)).toEqual({
      status: 'problem',
      sent: 30,
      error: '网络中断，稍后自动继续上传',
    })
    expect(statusOf(item(), local({ phase: 'pending' }), ME).status).toBe('waiting')
    expect(statusOf(item(), local({ sent: 100 }), ME).status).toBe('verifying')
  })

  it('只列这个会话还没交付的，记着浏览器能不能直接拿回原来的文件', () => {
    const drafts = uploadDrafts(
      threadUploads(
        snapshot({
          items: { b1: [item(), item({ id: 'u2', state: 'done' }), item({ id: 'u3', state: 'failed' })] },
          resumable: ['b1'],
        }),
        ['t1'],
      ),
      () => 'finished',
    )
    expect(drafts).toEqual([
      {
        key: 'u1',
        name: 'big.mp4',
        size: 100,
        sent: 12,
        status: 'stopped',
        error: null,
        batchId: 'b1',
        resumable: true,
      },
    ])
    expect(uploadDrafts(threadUploads(snapshot({ items: { b1: [item()] } }), ['t2']))).toEqual([])
  })

  it('过了 7 天被清掉的：留一张已过期的卡片，不算传了一半', () => {
    const expired = item({ state: 'failed', expired: true, offset: 0 })
    expect(statusOf(expired, undefined, ME)).toEqual({ status: 'expired', sent: 0, error: null })
    expect(uploadDrafts(threadUploads(snapshot({ items: { b1: [expired] } }), ['t1']))).toMatchObject([
      { status: 'expired' },
    ])
  })
})

it('files kept while the project machine is unreachable show on the thread they were dropped in', () => {
  const held = {
    id: 'held-1',
    target: { kind: 'thread' as const, projectId: 'remote~m~p', threadKey: 't1', title: null },
  }
  const key = 'held-1-0'
  const error = '连不上 剪辑电脑，文件还没传'
  const data = snapshot({
    held: [held],
    local: { [key]: local({ id: key, batchId: held.id, phase: 'retrying', error }) },
  })
  expect(uploadDrafts(threadUploads(data, ['t1']))).toMatchObject([{ key, status: 'problem', error }])
  expect(uploadDrafts(threadUploads(data, ['t2']))).toEqual([])
})

describe('普通和委托会话等素材卡片就绪才发消息', () => {
  it('已完成的上传仍需取卡，交付或移除后才解锁', () => {
    const done = item({ state: 'done', assetId: 'asset' })
    const data = snapshot({ items: { b1: [done] } })
    const scoped = threadUploads(data, ['t1'])
    expect(
      uploadDrafts(
        scoped,
        () => 'pending',
        () => false,
      ),
    ).toEqual([])
    expect(uploadDrafts(scoped)).toMatchObject([{ key: done.id, batchId: 'b1', attachment: 'waiting' }])
    expect(uploadDrafts(scoped, () => 'finished')).toEqual([])
    expect(uploadDrafts(threadUploads(data, ['other']), () => 'pending')).toEqual([])
    expect(uploadDrafts(scoped, () => 'failed')).toMatchObject([{ attachment: 'failed' }])
  })
  it('旧批迟到的完成明细不能盖掉换批后同编号的正在传输行', () => {
    const data = snapshot({})
    const current = { ...data.batches[0], id: 'b2' }
    const old = item({ state: 'done', assetId: 'old' })
    const mixed = {
      ...data,
      batches: [current, ...data.batches],
      items: { b1: [old] },
      local: { u1: local({ batchId: 'b2' }) },
    }
    const selected = (batch: string | null, id: string) => batch === 'b2' && id === 'u1'
    expect(uploadDrafts(threadUploads(mixed, ['t1']), () => 'pending', selected)).toMatchObject([
      { key: 'u1', batchId: 'b2', status: 'sending' },
    ])
  })

  it('明细暂缺时保留桌面明确报告的失败，完成明细优先', () => {
    const data = snapshot({ local: { u1: local({ phase: 'failed', error: '文件已变更' }) } })
    expect(uploadDrafts(threadUploads(data, ['t1']))).toMatchObject([
      { key: 'u1', batchId: 'b1', attachment: 'failed' },
    ])
    const done = item({ state: 'done', assetId: 'asset' })
    expect(uploadDrafts(threadUploads({ ...data, items: { b1: [done] } }, ['t1']), () => 'pending')).toMatchObject([
      { attachment: 'waiting' },
    ])
  })

  it('缺少素材引用或上传失败时保留可移除的失败项', () => {
    for (const state of ['done', 'failed'] as const) {
      const data = snapshot({ items: { b1: [item({ state })] } })
      expect(uploadDrafts(threadUploads(data, ['t1']), () => 'pending')).toMatchObject([{ attachment: 'failed' }])
    }
  })
})

describe('委托附件只归属提交它的那份草稿', () => {
  const stamp = 'a'.repeat(64)

  it('草稿切回或复核沿用原批次，授权变化、建成会话或同会话下一轮都不沿用', () => {
    const first = newAgentDraft()
    const key = draftThreadKey(first, stamp)
    expect(UploadTarget.safeParse({ kind: 'thread', threadKey: key, projectId: 'p1', title: null }).success).toBe(true)
    expect(draftThreadKey({ ...first, text: 'new' }, stamp)).toBe(key)
    expect(draftThreadKey(first, null)).toBe('')
    expect(draftThreadKey(first, 'b'.repeat(64))).not.toBe(key)
    const second = newAgentDraft(first.session)
    const third = newAgentDraft(first.session)
    expect(new Set([key, draftThreadKey(second, stamp), draftThreadKey(third, stamp)]).size).toBe(3)
  })

  it('移除后已发纯文字，旧上传无论仍在等取消还是先完成，都不占用下一轮或参与取卡', () => {
    const first = newAgentDraft()
    const oldKey = draftThreadKey(first, stamp)
    const next = newAgentDraft(first.session)
    const newKey = draftThreadKey(next, stamp)
    const batch = (id: string, threadKey: string) =>
      ({
        id,
        deviceId: 'dev',
        target: { kind: 'thread', projectId: 'p1', threadKey, title: null },
      }) as UploadBatchSummary
    const batches = [batch('old', oldKey), batch('new', newKey)]
    const fresh = item({ batchId: 'new', id: 'new-file', state: 'done', assetId: 'new-asset' })
    for (const state of ['uploading', 'done'] as const) {
      const old = item({ batchId: 'old', id: 'removed', state, assetId: state === 'done' ? 'old-asset' : null })
      const stale = snapshot({
        batches,
        items: { old: [old] },
        local: { removed: local({ batchId: 'old', id: 'removed' }) },
      })
      expect(uploadDrafts(threadUploads(stale, [newKey]), () => 'pending')).toEqual([])
      expect(threadUploads(stale, [newKey]).items).toEqual([])
      const mixed = { ...stale, items: { ...stale.items, new: [fresh] } }
      expect(uploadDrafts(threadUploads(mixed, [newKey]), () => 'pending')).toMatchObject([{ key: fresh.id }])
      expect(threadUploads(mixed, [newKey]).items).toEqual([fresh])
    }
  })
})

it('普通远程与委托草稿只从当前设备和同项目同代批次取卡，缺设备或授权时不采信快照', () => {
  const target = { kind: 'thread', projectId: 'p1', threadKey: 't1', title: null, grantGeneration: 2 }
  const batch = { id: 'b1', deviceId: 'dev', target } as UploadBatchSummary
  const data = snapshot({ batches: [batch], items: { b1: [item()] } })
  const current = 'remote~peer~p1'
  expect(threadUploads(draftSnapshot(data, current, 2), ['t1']).items).toHaveLength(1)
  expect(threadUploads(draftSnapshot(data, current, 1), ['t1']).items).toEqual([])
  expect(threadUploads(draftSnapshot(data, current), ['t1']).items).toEqual([])
  expect(threadUploads(draftSnapshot(data, 'remote~peer~other', 2), ['t1']).items).toEqual([])
  for (const device of [null, 'other', ''])
    expect(threadUploads(draftSnapshot({ ...data, device }, current, 2), ['t1']).items).toEqual([])
  expect(threadUploads(draftSnapshot(data, current, 2), ['old']).items).toEqual([])
  expect(threadUploads(draftSnapshot(snapshot({ items: data.items }), 'p1'), ['t1']).items).toHaveLength(1)
})

it('远程新对话只认本代的批次和明细，不收旧批名下的行和缺少授权的临时批', () => {
  const projectId = 'remote~peer_one~p1'
  const threadKey = `new:${projectId}`
  const target = { kind: 'thread' as const, projectId, threadKey, title: null }
  const batch = (id: string, grantGeneration?: number) =>
    ({ id, deviceId: 'dev', target: { ...target, grantGeneration } }) as UploadBatchSummary
  const fresh = item({ batchId: 'fresh', id: 'new', state: 'done', assetId: 'chosen' })
  const old = item({ batchId: 'old', id: 'old', state: 'done', assetId: 'stale' })
  const data = snapshot({
    batches: [batch('old', 1), batch('fresh', 2), batch('unknown')],
    held: [
      { id: 'held-old', target: { ...target, grantGeneration: 1 } },
      { id: 'held-unknown', target },
    ],
    items: { fresh: [fresh, old], old: [old], unknown: [item({ batchId: 'unknown' })] },
    local: { old: local({ batchId: 'old' }), held: local({ batchId: 'held-old' }) },
  })
  const current = threadSnapshot(data, projectId, 2)
  expect(threadUploads(current, [threadKey]).items).toEqual([fresh])
  expect(uploadDrafts(threadUploads(current, [threadKey]))).toMatchObject([{ key: 'new', attachment: 'waiting' }])
  expect(current.held).toEqual([])
  expect(threadSnapshot(data, 'p1')).toBe(data)
  expect(threadUploads(threadSnapshot(data, 'remote~peer_two~p1', 2), [threadKey]).items).toEqual([])
})

it('其他页先读到完成条目时，缺标识的新批次不能当作旧批取卡', () => {
  const target = { kind: 'thread-selection', projectId: 'p1', threadKey: 't1', title: null }
  const batch = { id: 'b1', deviceId: 'dev', target } as UploadBatchSummary
  const done = item({ state: 'done', assetId: 'asset' })
  const data = snapshot({ batches: [batch], items: { b1: [done] } })
  expect(threadUploads(data, ['t1']).items).toEqual([])
  expect(uploadDrafts(threadUploads(data, ['t1']))).toEqual([])
  const legacy = { ...batch, target: { ...target, kind: 'thread' } }
  expect(threadUploads({ ...data, batches: [legacy] }, ['t1']).items).toEqual([done])
})

it.each(['thread', 'thread-selection'])(
  '%s 回执前按目标与明细序号认领，缺项不移位，其他会话与已换批的明细不参与',
  (kind) => {
    const selectionIds = ['a'.repeat(32), 'b'.repeat(32)]
    const target = UploadTarget.parse({ kind: 'thread', projectId: 'p1', threadKey: 't1', title: null, selectionIds })
    const batch = { id: 'b1', deviceId: 'dev', target: { ...target, kind } } as UploadBatchSummary
    const data = snapshot({
      batches: [batch],
      items: { b1: [item({ ordinal: 1 }), item({ batchId: 'moved' })] },
    })
    expect(threadUploads({ ...data, device: 'other' }, ['t1']).choices.size).toBe(0)
    const choices = threadUploads(data, ['t1']).choices
    expect(choices).toEqual(new Map([['b1:u1', selectionIds[1]]]))
    expect(threadUploads(data, ['t2']).choices.size).toBe(0)
    const files = new ThreadSelection()
    files.remove('p1', null, selectionIds[1])
    expect(files.includes('p1', ['t1'], 'b1', 'u1', choices.get('b1:u1'))).toBe(false)
    expect(files.includes('p1', ['t1'], 'b1', 'u2', selectionIds[0])).toBe(true)
    expect(files.includes('p1', ['t1'], 'b2', 'u1', 'new')).toBe(true)
    expect(files.includes('p1', ['t1'], 'legacy', 'u1')).toBe(true)
  },
)

it('暂存重试被拒后按原选择移除一件，另一件仍在，正式批的同名附件不取消', () => {
  const selectionIds = ['a'.repeat(32), 'b'.repeat(32)]
  const target = { kind: 'thread' as const, projectId: 'p1', threadKey: 't1', title: null, selectionIds }
  const batchId = 'held-1'
  const failed = (id: string, selectionId: string) =>
    local({ id, batchId, phase: 'failed', error: 'bad-args', selectionId })
  const data = snapshot({
    held: [{ id: batchId, target }],
    local: { a: failed('a', selectionIds[0]), b: failed('b', selectionIds[1]) },
    items: { b1: [item({ state: 'done', assetId: 'asset' })] },
  })
  const choices = threadUploads(data, ['t1']).choices
  expect(choices).toEqual(
    new Map([
      ['held-1:a', selectionIds[0]],
      ['held-1:b', selectionIds[1]],
    ]),
  )
  expect(threadUploads(data, ['t2']).choices.size).toBe(0)
  const files = new ThreadSelection()
  const drafts = () =>
    uploadDrafts(threadUploads(data, ['t1']), undefined, (batch, id) =>
      files.includes('p1', ['t1'], batch, id, choices.get(`${batch}:${id}`)),
    )
  const [first, second, done] = drafts()
  expect(first.attachment).toBe('failed')
  const choice = choices.get('held-1:a')
  expect(uploadToCancel(data, first)).toBeNull()
  expect(uploadToCancel(data, first, selectionIds[1])).toBeNull()
  expect(uploadToCancel(data, first, choice)).toEqual({ batchId, itemId: 'a' })
  expect(uploadToCancel(data, done, choice)).toBeNull()
  expect(uploadToCancel({ ...data, held: [] }, first, choice)).toBeNull()
  expect(uploadToCancel({ ...data, local: { a: { ...data.local.a, batchId: 'b1' } } }, first, choice)).toBeNull()
  files.remove('p1', null, selectionIds[0])
  expect(drafts()).toEqual([second, done])
})

it('正式批交卡只清理本设备同代、同会话、同选择的暂存行，不按同名或上传编号认领', () => {
  const project = 'remote~peer_one~p1'
  const original = 'a'.repeat(32)
  const kept = 'b'.repeat(32)
  const target = {
    kind: 'thread' as const,
    projectId: project,
    threadKey: 't1',
    title: null,
    grantGeneration: 3,
    selectionIds: [original, kept],
  }
  const batchId = 'held-1'
  const data = snapshot({
    batches: [
      {
        id: 'b1',
        deviceId: 'dev',
        target: { ...target, projectId: 'p1', kind: 'thread-selection' },
      } as UploadBatchSummary,
    ],
    items: { b1: [item({ state: 'done', assetId: 'asset', ordinal: 1 })] },
    held: [{ id: batchId, target }],
    local: {
      a: local({ batchId, id: 'a', phase: 'failed', selectionId: original }),
      b: local({ batchId, id: 'b', phase: 'failed', selectionId: kept }),
    },
  })
  const upload = { batchId: 'b1', id: 'u1', selectionId: kept }
  const find = (patch: Partial<UploadSnapshot> = {}) =>
    deliveredHeldItem(threadSnapshot({ ...data, ...patch }, project, 3), upload)
  expect(find()).toEqual({ batchId, itemId: 'b' })
  expect(find({ device: 'other' })).toBeNull()
  expect(find({ items: { b1: [item({ state: 'done', assetId: 'asset', ordinal: 0 })] } })).toBeNull()
  expect(find({ items: { b1: [item({ ordinal: 1 })] } })).toBeNull()
  expect(find({ local: { a: data.local.a } })).toBeNull()
  for (const patch of [{ threadKey: 'other' }, { grantGeneration: 4 }, { projectId: 'remote~other~p1' }])
    expect(find({ held: [{ id: batchId, target: { ...target, ...patch } }] })).toBeNull()
  expect(deliveredHeldItem(data, { ...upload, selectionId: undefined })).toBeNull()
  expect(deliveredHeldItem(data, { ...upload, batchId: 'earlier' })).toBeNull()
})
