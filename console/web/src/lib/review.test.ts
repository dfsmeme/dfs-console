import { afterEach, expect, it, vi } from 'vitest'
import { handoffDraft, outgoingMessage } from './handoff'
import { planNotes, sortedNotes } from './review'
import { type Note, remaining, reviewKey, reviewScope } from './review-store'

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
  await sent.discard()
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
