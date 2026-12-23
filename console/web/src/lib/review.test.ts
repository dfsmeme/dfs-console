import { IDBFactory, IDBObjectStore } from 'fake-indexeddb'
import { afterEach, expect, it, vi } from 'vitest'
import { handoffDraft, outgoingMessage } from './handoff'
import { refreshProjectList } from './projects'
import { planNotes, sortedNotes } from './review'
import { type Note, remaining, reviewKey, reviewScope } from './review-store'
import { newChoiceId } from './uploads/choice-store'
import { pendingFilesForDraft } from './uploads/pending-files'
import { ThreadSelection, threadSelection } from './uploads/thread-selection'

const api = vi.hoisted(() => vi.fn())
vi.mock('./api', () => ({ api }))

const image = { data: 'YQ==', mimeType: 'image/jpeg' as const }
function note(key: string, extra: Partial<Note> = {}): Note {
  return {
    key,
    revision: 0,
    text: key,
    targets: [key],
    where: key,
    plugin: 'board',
    params: { id: key },
    group: 1,
    heading: 'Group',
    order: 0,
    cluster: key,
    instructions: { guide: 'only once' },
    detail: 'detail',
    focused: false,
    image,
    missing: 'grab again',
    ...extra,
  }
}
afterEach(() => {
  vi.unstubAllGlobals()
})
function browser() {
  const store = new Map<string, string>()
  vi.stubGlobal('location', { origin: 'https://a', pathname: '/projects/p/plugins/board/' })
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key),
    removeItem: (key: string) => store.delete(key),
    setItem: (key: string, value: string) => store.set(key, value),
  })
  vi.stubGlobal('navigator', {
    locks: {
      request: (_: string, work: () => unknown, send?: (lock: object) => unknown) => (send ? send({}) : work()),
    },
  })
  return store
}
it('isolates frames with the same path, settles the draft and routes a delayed write', async () => {
  browser()
  const draft = reviewScope('p', null)
  await draft.change(() => [note('a')])
  expect((await draft.load()).limited).toBe(true)
  await draft.settle('A')
  const second = reviewScope('p', 'B')
  expect((await second.load()).notes).toEqual([])
  await second.change(() => [note('b')])
  const batch = (await second.load()).notes
  const deliver = vi.fn(async () => false)
  expect(await second.send(batch, [], deliver)).toBe(false)
  expect((await second.load()).notes).toEqual(batch)
  await second.change(() => [note('b', { revision: 1 })])
  expect(await second.send(batch, [], deliver)).toBe(false)
  expect(deliver).toHaveBeenCalledTimes(1)
  await draft.change((before) => [...before, note('late')])
  expect((await reviewScope('p', 'A').load()).notes.map((n) => n.text)).toEqual(['a', 'late'])
  expect((await second.load()).notes.map((n) => n.text)).toEqual(['b'])
  expect((await reviewScope('p', null).load()).notes).toEqual([])
  expect((await reviewScope('other', 'A').load()).notes).toEqual([])
  expect(reviewKey('a', 'p', 'A')).not.toEqual(reviewKey('b', 'p', 'A'))
})
it('removes only submitted versions', () => {
  const a = note('a'),
    b = note('b'),
    c = note('c'),
    edited = { ...a, revision: 1, text: 'changed' }
  expect(remaining([edited, b, c], [a, b])).toEqual([edited, c])
})
it('groups by stable target, deduplicates instructions and budgets focused captures after attachments', () => {
  const notes = sortedNotes([
    note('last', { group: 3, focused: true }),
    note('m1', { group: 2, order: 9, cluster: 'm' }),
    note('first'),
    note('s', { group: 2, order: 2 }),
    note('m2', { group: 2, order: 1, cluster: 'm' }),
  ])
  expect(notes.map((n) => n.key)).toEqual(['first', 'm1', 'm2', 's', 'last'])
  const existing = handoffDraft({ text: 'attachment', images: [image, image] }, 'a')
  const { chosen, card } = planNotes(notes, [existing])
  expect([...chosen].map((n) => n.key)).toEqual(['last', 'first'])
  expect(card.text.match(/only once/g)).toHaveLength(1)
  expect(card.text.match(/grab again/g)).toHaveLength(3)
  expect(outgoingMessage([existing, card], '')?.message.cards?.map((c) => c.images?.length)).toEqual([2, 2])
  expect(outgoingMessage([card], 'task')?.message.text).toBe('task')
})

it('文字不等异步清单，发送和旧窗口不能回写别的版本', async () => {
  browser()
  const a = reviewScope('p', null),
    b = reviewScope('p', null)
  const pending = a.load()
  const first = { text: '刚输入的中文', revision: 'a' }
  a.saveText(first)
  expect(b.readText()).toEqual(first)
  const next = { ...first, revision: 'b' }
  b.saveText(next)
  await pending
  a.saveText({ ...first, text: '' }, first.revision)
  expect(a.readText()).toEqual(next)
  await a.settle('new')
  b.saveText(first)
  expect(reviewScope('p', 'new').readText()).toEqual(next)
  expect(reviewScope('p', null).readText().text).toBe('')
  expect(reviewScope('q', 'new').readText().text).toBe('')
  const sent = reviewScope('p', 'new')
  const pendingFiles = pendingFilesForDraft(sent.key)
  const key = newChoiceId('p')
  pendingFiles.add('', [
    { key, name: 'a.mp3', size: 1, sent: 0, status: 'waiting', error: null, batchId: null, resumable: false },
  ])
  await sent.discard()
  expect(pendingFiles.has(key)).toBe(false)
  expect(threadSelection.selectionStatus('p', key)).toBe('removed')
  a.saveText(first)
  await a.change(() => [note('late')])
  expect(reviewScope('p', 'new').readText().text).toBe('')
  expect((await reviewScope('p', 'new').load()).notes).toEqual([])
})

it('兼容旧意见，去图保留定位，存不了上传不确认交付', async () => {
  const store = browser()
  const scope = reviewScope('p', 't')
  store.set(scope.key, JSON.stringify({ notes: [note('legacy')], limited: false }))
  const card = handoffDraft({ title: 'A', text: 'p01', handoff: 'p01', images: [image] }, 'a')
  await scope.add(card)
  expect(await scope.load()).toMatchObject({
    limited: true,
    notes: [{ key: 'legacy', targets: ['legacy'] }],
    cards: [{ key: 'a', handoff: 'p01', text: 'p01', images: [] }],
  })
  await expect(scope.add({ ...card, key: 'upload-1', handoff: 'asset-1' }, '1')).rejects.toBeDefined()
  expect((await scope.load()).cards).toHaveLength(1)
  expect(store.has('upload:1')).toBe(false)
})

it('发送中替换同一引用、改意见、加卡片，成功只清发出版本', async () => {
  browser()
  const a = reviewScope('p', 't'),
    b = reviewScope('p', 't')
  const ref = handoffDraft({ title: 'A', text: 'p01', handoff: 'p01' }, 'a')
  await a.add(ref)
  await a.add({ ...ref, key: 'x', handoff: 'x' })
  const { notes, cards } = await a.change(() => [note('before'), note('sent')])
  expect(await a.send(notes, cards, async () => false)).toBe(false)
  expect(
    await a.send(notes, cards, async () => {
      await b.add({ ...ref, key: 'replacement' })
      await b.add({ ...ref, key: 'new', handoff: 'new' })
      await b.change((before) => before.map((n) => (n.key === 'before' ? { ...n, revision: 1 } : n)))
      await a.delivered(notes, cards)
      return true
    }),
  ).toBe(true)
  expect(await b.load()).toMatchObject({
    cards: [{ key: 'replacement' }, { key: 'new' }],
    notes: [{ key: 'before', revision: 1 }],
  })
  expect(await b.send([], cards, async () => true)).toBe(false)
  await a.discard()
  await b.add(ref)
  expect((await reviewScope('p', 't').load()).cards).toEqual([])
})

const remote = 'remote~peer_one~p'
const other = 'remote~peer_two~p'
const selected = handoffDraft({ title: 'A', text: 'Asset ID: remote~peer_one~ast_A', handoff: 'asset-A' }, 'upload-a')

function projects(generation: number, status = 'online', closedThreads: string[] = []) {
  return {
    projects: [remote, other].map((id) => ({
      id,
      remote: {
        status: id === remote ? status : 'online',
        generation: id === remote ? generation : 1,
        scopes: ['read'],
        closedThreads,
      },
    })),
  }
}

async function refresh(generation: number, status?: string, closedThreads?: string[]) {
  api.mockResolvedValue(projects(generation, status, closedThreads))
  await refreshProjectList()
}

it.each([null, 'open'])('远程草稿 %s 换代只保留文字，拒收迟到卡片和发送旧快照', async (thread) => {
  browser()
  await refresh(1)
  const first = reviewScope(remote, thread)
  const text = { text: '原有文字', revision: 'v' }
  first.saveText(text)
  await first.add(selected)
  const old = (await first.load()).cards
  expect(old).toMatchObject([{ grantGeneration: 1 }])
  const send = vi.fn(async () => true)
  api.mockResolvedValue(projects(2))
  expect(await first.send([], old, send)).toBe(false)
  const next = reviewScope(remote, thread)
  expect(next.readText()).toEqual(text)
  expect((await next.load()).cards).toEqual([])
  expect(await first.add(selected)).toBe(false)
  expect(await next.add(old[0])).toBe(false)
  expect(await next.add(selected)).toBe(true)
  await first.removeCard(selected.key)
  await first.delivered([], old)
  expect(await next.send([], old, send)).toBe(false)
  expect(send).not.toHaveBeenCalled()
  const cards = (await next.load()).cards
  expect(cards).toMatchObject([{ grantGeneration: 2 }])
  expect(outgoingMessage(cards, text.text)?.message).toEqual({
    text: text.text,
    cards: [{ text: selected.text, title: selected.title }],
  })
  expect(await next.send([], cards, send)).toBe(true)
  await next.delivered([], cards)
  expect(await next.send([], cards, send)).toBe(false)
  expect(send).toHaveBeenCalledTimes(1)
})

it('临时离线不删除同代合法卡，重连后旧发送回调失效，已封存会话不可再发', async () => {
  browser()
  await refresh(1)
  const first = reviewScope(remote, 't')
  await first.add(selected)
  const { cards } = await first.load()
  await refresh(1, 'offline')
  expect((await reviewScope(remote, 't').load()).cards).toEqual([])
  await refresh(1)
  const restored = reviewScope(remote, 't')
  expect((await restored.load()).cards).toEqual(cards)
  const send = vi.fn(async () => true)
  expect(await first.send([], cards, send)).toBe(false)
  await refresh(2, 'online', ['t'])
  expect(await restored.send([], cards, send)).toBe(false)
  expect(await reviewScope(remote, 't').send([], [], send)).toBe(false)
  expect(send).not.toHaveBeenCalled()
})

it('旧远程缓存无代次不领用，旧页不能清理新代卡，同名同 ID 的其他关系及本机不受影响', async () => {
  const store = browser()
  await refresh(2)
  for (const project of ['p', remote, other]) {
    const scope = reviewScope(project, null)
    store.set(scope.key, JSON.stringify({ cards: [selected], notes: [note('keep')] }))
  }
  const fresh = reviewScope(remote, null)
  expect(await fresh.load()).toMatchObject({ cards: [], notes: [{ key: 'keep' }] })
  expect(JSON.parse(store.get(fresh.key) ?? '{}').cards).toEqual([])
  await fresh.add(selected)
  await reviewScope(other, null).add({ ...selected, text: 'other' })
  await refresh(1)
  const lagging = reviewScope(remote, null)
  expect((await lagging.load()).cards).toEqual([])
  expect(await lagging.add(selected)).toBe(false)
  await refresh(2)
  expect((await reviewScope(remote, null).load()).cards).toMatchObject([{ grantGeneration: 2 }])
  expect((await reviewScope(other, null).load()).cards).toMatchObject([{ text: 'other' }])
  expect((await reviewScope('p', null).load()).cards).toEqual([selected])
})

it('另一页已保存选择对应的卡，移除后旧发送回调也失效，保留旧卡及重选的卡', async () => {
  browser()
  vi.stubGlobal('indexedDB', new IDBFactory())
  const first = reviewScope('p', 't')
  const second = reviewScope('p', 't')
  const original = handoffDraft({ title: 'original', text: 'old', handoff: 'old' }, 'original')
  const card = { ...selected, upload: { batchId: 'batch', id: 'same', selectionId: 'waiting' } }
  await first.add(original)
  await second.add(card)
  const { cards } = await first.load()
  expect(cards).toHaveLength(2)
  const send = vi.fn(async () => true)
  expect(await second.send([], [original], send)).toBe(false)
  threadSelection.remove('p', null, 'waiting')
  expect(await second.send([], cards, send)).toBe(false)
  expect(send).not.toHaveBeenCalled()
  expect((await second.load()).cards).toEqual([original])
  expect(await second.add(card)).toBe(false)
  const again = { ...card, upload: { ...card.upload, batchId: 'fresh', selectionId: 'new' } }
  expect(await first.add(again)).toBe(true)
  expect((await second.load()).cards).toEqual([original, again])
  expect(outgoingMessage([again], '')?.message.cards).toEqual([{ title: card.title, text: card.text }])
})

it('发送前重新读取移除选择，不等广播，不把旧快照交给助手，不改文字', async () => {
  browser()
  vi.stubGlobal('indexedDB', new IDBFactory())
  const scope = reviewScope('p', 'stale')
  scope.saveText({ text: '我的草稿', revision: 'revision' })
  const write = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
    throw new Error()
  })
  const other = new ThreadSelection()
  const selectionId = newChoiceId('p')
  const card = { ...selected, upload: { batchId: 'b', id: 'late', selectionId } }
  expect(await other.reserve('p', [selectionId])).toBe(true)
  expect(await scope.add(card, 'late')).toBe(true)
  const { cards } = await scope.load()
  expect(cards).toEqual([card])
  other.remove('p', null, selectionId)
  await other.sync()
  const send = vi.fn(async () => true)
  expect(await scope.send([], cards, send)).toBe(false)
  expect(send).not.toHaveBeenCalled()
  expect((await scope.load()).cards).toEqual([])
  expect(await scope.add(card, 'late')).toBe(false)
  expect(scope.readText().text).toBe('我的草稿')
  expect(await scope.send([], [], send)).toBe(true)
  expect(send).toHaveBeenCalledOnce()
  write.mockRestore()
})

it('纯文字只按手动提交发送，撤销写不进时保留提醒，恢复后下次提交前补存', async () => {
  browser()
  vi.stubGlobal('indexedDB', new IDBFactory())
  const scope = reviewScope('p', 'plain')
  const selectionId = newChoiceId('p')
  await threadSelection.reserve('p', [selectionId])
  const blocked = () => {
    throw new Error()
  }
  const remove = vi.spyOn(localStorage, 'removeItem').mockImplementation(blocked)
  const save = vi.spyOn(localStorage, 'setItem').mockImplementation(blocked)
  const put = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(blocked)
  try {
    threadSelection.remove('p', null, selectionId)
    await threadSelection.sync()
    const work = vi.fn(async () => true)
    await scope.load()
    expect(work).not.toHaveBeenCalled()
    expect(await scope.send([], [], work)).toBe(true)
    expect(threadSelection.unsaved('p')).toBe(true)
    remove.mockRestore()
    expect(
      await scope.send([], [], async () => {
        expect(threadSelection.unsaved('p')).toBe(false)
        return work()
      }),
    ).toBe(true)
    expect(work).toHaveBeenCalledTimes(2)
    const other = new ThreadSelection()
    await other.sync()
    expect(other.status('p', { batchId: 'batch', id: 'file', selectionId })).toBe('removed')
  } finally {
    remove.mockRestore()
    save.mockRestore()
    put.mockRestore()
  }
})

it('普通远程草稿只恢复同代未交的选择，移除、确认写卡、发送或放弃后不再拉批', async () => {
  browser()
  vi.stubGlobal('indexedDB', new IDBFactory())
  await refresh(3)
  const scope = reviewScope(remote, 'recover')
  const [a, b, c] = [newChoiceId(remote), newChoiceId(remote), newChoiceId(remote)]
  await threadSelection.reserve(remote, [a, b, c])
  const uploads = [a, b, c].map((selectionId) => ({ selectionId, grantGeneration: 3, name: 'same', size: 1 }))
  await scope.rememberUploads(uploads)
  threadSelection.release(remote, a)
  const pending = async (source = reviewScope(remote, 'recover')) => (await source.load()).uploads
  expect(await pending()).toEqual(uploads.slice(1))
  const send = vi.fn(async () => true)
  expect(await scope.send([], [], send)).toBe(false)
  expect(send).not.toHaveBeenCalled()
  expect(await pending(reviewScope(other, 'recover'))).toEqual([])
  expect(await pending(reviewScope(remote, 'other'))).toEqual([])
  await refresh(3, 'offline')
  expect(await pending()).toEqual([])
  await refresh(3)
  const current = reviewScope(remote, 'recover')
  expect(await pending(current)).toEqual(uploads.slice(1))
  const card = { ...selected, upload: { batchId: 'b', id: 'recovered', selectionId: b } }
  const write = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
    throw new Error()
  })
  await expect(current.add(card, 'recovered')).rejects.toBeDefined()
  write.mockRestore()
  expect(await pending()).toEqual(uploads.slice(1))
  expect(await current.add(card, 'recovered')).toBe(true)
  expect(await pending()).toEqual(uploads.slice(2))
  await current.delivered([], [card])
  expect(await pending()).toEqual(uploads.slice(2))
  await refresh(4)
  expect(await pending()).toEqual([])
  await current.discard()
  expect(await pending()).toEqual([])
})
