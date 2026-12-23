import { EditDoc, EMPTY_EDIT, editEnd } from '@dfs/contracts'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { EditSaveResponse } from '../../../shared/api'
import { DRAG, EditStore } from './edit-store'

const video = { width: 1080, height: 1920, fps: 30, duration: 10 }
const doc = (...texts: string[]) =>
  EditDoc.parse({
    version: 1,
    layers: texts.map((text, at) => ({ kind: 'text', id: `t${at}`, start: 0, duration: 1, text })),
  })
const words = (value: EditDoc) => value.layers.map((layer) => (layer.kind === 'text' ? layer.text : ''))

function setup() {
  const disk = { doc: EMPTY_EDIT, revision: 'none', count: 0, length: 10 }
  const filmed = () => ({ ...video, duration: disk.length })
  const save = vi.fn(
    async (request: { revision: string; doc: EditDoc; duration?: number | null }): Promise<EditSaveResponse> => {
      if (request.revision !== disk.revision) return { ok: false, conflict: true, error: '改过了' }
      disk.doc = request.doc
      disk.revision = `r${++disk.count}`
      disk.length = Math.max(request.duration ?? disk.length, editEnd(disk.doc))
      return { ok: true, doc: disk.doc, revision: disk.revision, video: filmed(), extended: false }
    },
  )
  const events = { live: vi.fn(), conflict: vi.fn() }
  const load = vi.fn(async () => ({ ok: true as const, doc: disk.doc, revision: disk.revision, video: filmed() }))
  const store = new EditStore(
    { load, save, rough: async () => ({ ok: false, conflict: false, error: '', notes: [] }) },
    events,
  )
  return { disk, save, load, events, store }
}

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('剪辑的改动', () => {
  it('停手后存一次，拖动算一步，撤销重做也存', async () => {
    const { store, save, disk } = setup()
    await store.refresh()
    for (const text of ['a', 'ab', 'abc']) store.change(doc(text), `${DRAG}1`)
    expect(save).not.toHaveBeenCalled()
    await vi.runAllTimersAsync()
    expect(save).toHaveBeenCalledTimes(1)
    store.undo()
    expect(store.get()).toMatchObject({ canUndo: false, canRedo: true })
    await vi.runAllTimersAsync()
    expect(words(disk.doc)).toEqual([])
    store.redo()
    await vi.runAllTimersAsync()
    expect(words(disk.doc)).toEqual(['abc'])
  })

  it('别处先改过时换成新的并提示，不盖掉', async () => {
    const { store, disk, events } = setup()
    await store.refresh()
    store.change(doc('mine'))
    Object.assign(disk, { doc: doc('theirs'), revision: 'other' })
    await vi.runAllTimersAsync()
    expect(words(disk.doc)).toEqual(['theirs'])
    expect(words(store.get().doc)).toEqual(['theirs'])
    expect(events.conflict).toHaveBeenCalledOnce()
    expect(store.get().canUndo).toBe(false)
    expect(store.get().epoch).toBeGreaterThan(1)
  })

  it('撤销把图层撑长的片长也退回去，重做再撑长，自己定的片长留着', async () => {
    const { store, disk } = setup()
    await store.refresh()
    const long = doc('a')
    for (const layer of long.layers) layer.duration = 6000
    store.change(long)
    await vi.runAllTimersAsync()
    await store.refresh()
    expect(disk.length).toBe(6000)
    store.undo()
    await vi.runAllTimersAsync()
    expect(disk.length).toBe(10)
    store.redo()
    await vi.runAllTimersAsync()
    expect(disk.length).toBe(6000)
    store.undo()
    store.setDuration(20)
    await vi.runAllTimersAsync()
    store.change(doc('b'))
    store.undo()
    await vi.runAllTimersAsync()
    expect(disk.length).toBe(20)
    disk.length = 15
    await store.refresh()
    store.change(doc('c'))
    store.undo()
    await vi.runAllTimersAsync()
    expect(disk.length).toBe(15)
  })

  it('没连上时留着改动，再试能存上', async () => {
    const { store, save, disk } = setup()
    await store.refresh()
    save.mockRejectedValueOnce(new Error('断了'))
    store.change(doc('a'))
    await vi.runAllTimersAsync()
    expect(store.get()).toMatchObject({ unsaved: '断了' })
    await store.flush()
    expect(words(disk.doc)).toEqual(['a'])
    expect(store.get().unsaved).toBeNull()
  })

  it('自己存的不当成别处的改动；别处的改动直接换上画面', async () => {
    const { store, disk, events } = setup()
    await store.refresh()
    store.change(doc('a'))
    await vi.runAllTimersAsync()
    events.live.mockClear()
    await store.refresh()
    expect(events.live).not.toHaveBeenCalled()
    expect(store.get().canUndo).toBe(true)
    Object.assign(disk, { doc: doc('b'), revision: 'other' })
    await store.refresh()
    expect(events.live).toHaveBeenCalledOnce()
    expect(store.get().canUndo).toBe(false)
  })

  it('文件被写坏时画面不留图层，修好了换回来', async () => {
    const { store, load, disk, events } = setup()
    Object.assign(disk, { doc: doc('a'), revision: 'r1' })
    await store.refresh()
    load.mockResolvedValueOnce({ ok: false, error: '坏了' } as never)
    await store.refresh()
    expect(store.get()).toMatchObject({ phase: 'broken', error: '坏了' })
    expect(events.live).toHaveBeenLastCalledWith(EMPTY_EDIT)
    await store.refresh()
    expect(store.get().phase).toBe('ready')
    expect(words(events.live.mock.lastCall?.[0])).toEqual(['a'])
  })

  it('不合格的改动不收', async () => {
    const { store } = setup()
    await store.refresh()
    const bad = doc('a')
    expect(store.change({ ...bad, layers: bad.layers.map((layer) => ({ ...layer, duration: -1 })) })).toBe(false)
  })
})
