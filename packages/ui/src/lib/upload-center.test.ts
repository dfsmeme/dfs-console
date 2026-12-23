import { setAmbientLanguage, UPLOAD_GRANT_HEADER, type UploadBatchSummary, type UploadSession } from '@dfs/contracts'
import { type DesktopUploadState, type DfsUploadsApi, UPLOAD_BATCH_LIMIT } from '@dfs/contracts/uploads'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { UploadPanel } from '../components/uploads/upload-panel'
import * as eventSocket from './event-socket'
import { batchTarget, UploadBatchNotCreated, UploadCenter } from './upload-center'
import { remainingSeconds, uploadTotals } from './upload-format'
import type { HandleStore } from './upload-handles'

const MB = 1024 * 1024

interface Item extends UploadSession {
  paused?: boolean
}

let items: Map<string, Item>
let batches: Map<string, UploadBatchSummary>
let patches: {
  grant: string | null
  id: string
  offset: number
  size: number
  progress: (loaded: number) => void
  respond: () => void
  fail: () => void
}[]
let count = 0
let senders: Set<string>
let prechecks: string[]
let knownHashes: Set<string>

function summary(id: string, target: unknown): UploadBatchSummary {
  return {
    id,
    deviceId: 'local',
    backend: 'browser',
    target,
    projectId: null,
    folder: null,
    state: 'active',
    counts: { total: 0, done: 0, failed: 0, queued: 0, paused: 0, duplicate: 0, expired: 0 },
    bytes: { total: 0, received: 0 },
    speed: 0,
    leased: false,
    createdAt: ++count,
    updatedAt: count,
  } as UploadBatchSummary
}

function reply(body: unknown) {
  return Promise.resolve(new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } }))
}

function fakeFetch(url: string, init?: RequestInit) {
  const path = url.replace(/^\/a\//, '')
  if (path === 'api/upload-batches' && init?.method === 'POST') {
    const body = JSON.parse(String(init.body)) as { target: unknown; items: { name: string; size: number }[] }
    const batch = summary(`b${++count}`, body.target)
    batch.bytes.total = body.items.reduce((sum, input) => sum + input.size, 0)
    batch.counts = { ...batch.counts, total: body.items.length, queued: body.items.length }
    batches.set(batch.id, batch)
    const created = body.items.map((input, ordinal) => {
      const item: Item = {
        id: `u${++count}`,
        batchId: batch.id,
        ordinal,
        name: input.name,
        size: input.size,
        lastModified: null,
        offset: 0,
        state: 'queued',
        projectId: null,
        folderPath: null,
        assetId: null,
        duplicate: false,
        expired: false,
        error: null,
        sender: null,
        createdAt: count,
        updatedAt: count,
      }
      items.set(item.id, item)
      return item
    })
    return reply({ ok: true, batch, items: created })
  }
  if (path === 'api/upload-batches') return reply({ device: 'local', batches: [...batches.values()] })
  const listed = /^api\/upload-batches\/(\w+)\/items\?/.exec(path)
  if (listed) return reply({ items: [...items.values()].filter((item) => item.batchId === listed[1]), next: null })
  const checked = /^api\/uploads\/(\w+)\/precheck$/.exec(path)
  if (checked) {
    const item = items.get(checked[1] as string) as Item
    const { sha256 } = JSON.parse(String(init?.body)) as { sha256: string }
    prechecks.push(sha256)
    if (knownHashes.has(sha256)) Object.assign(item, { state: 'done', assetId: 'a-known', duplicate: true })
    return reply({ session: { ...item } })
  }
  const single = /^api\/uploads\/(\w+)$/.exec(path)
  if (single) return reply({ session: items.get(single[1] as string) ?? null })
  return reply({ ok: true })
}

class FakeXhr {
  upload: { onprogress: ((event: { loaded: number }) => void) | null } = { onprogress: null }
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  onabort: (() => void) | null = null
  responseType = ''
  status = 0
  response: unknown = null
  #url = ''
  #offset = 0
  grant: string | null = null

  open(_method: string, url: string) {
    this.#url = url
  }

  setRequestHeader(name: string, value: string) {
    if (name === UPLOAD_GRANT_HEADER) this.grant = value
    if (name === 'upload-offset') this.#offset = Number(value)
    if (name === 'x-dfs-upload-sender') senders.add(value)
  }

  abort() {
    this.onabort?.()
  }

  send(blob: Blob) {
    const id = this.#url.split('/').pop() as string
    patches.push({
      grant: this.grant,
      id,
      offset: this.#offset,
      size: blob.size,
      progress: (loaded) => this.upload.onprogress?.({ loaded }),
      respond: () => {
        const item = items.get(id) as Item
        this.status = 200
        if (item.paused) {
          item.state = 'paused'
          this.response = { ok: false, reason: 'paused', error: 'paused', session: { ...item } }
        } else {
          item.offset = this.#offset + blob.size
          if (item.offset >= item.size) {
            item.state = 'done'
            item.assetId = `a-${id}`
          }
          this.response = { ok: true, session: { ...item }, asset: null }
        }
        this.onload?.()
      },
      fail: () => this.onerror?.(),
    })
  }
}

function panelText(center: UploadCenter) {
  return renderToStaticMarkup(createElement(UploadPanel, { center, labels: { deviceName: () => null } })).replace(
    /<[^>]*>/g,
    ' ',
  )
}

function gate() {
  let resolve = () => {}
  const promise = new Promise<void>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

async function settle() {
  await new Promise<void>((resolve) => setTimeout(resolve, 0))
}

async function confirmPatch(index: number) {
  patches[index].respond()
  await settle()
}

function file(name: string, size: number) {
  return { file: new File([new Uint8Array(size)], name), folderPath: null }
}

beforeEach(() => {
  items = new Map()
  batches = new Map()
  patches = []
  senders = new Set()
  prechecks = []
  knownHashes = new Set()
  vi.stubGlobal('fetch', vi.fn(fakeFetch))
  vi.stubGlobal('XMLHttpRequest', FakeXhr)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('上传引擎', () => {
  it('库上传超过每次登记的上限时分次追加，不裁掉末件', async () => {
    const center = new UploadCenter({ base: '/a/', live: false })
    const sizes: number[] = []
    vi.mocked(fetch).mockImplementation(async (url, init) => {
      if (init?.method !== 'POST') return fakeFetch(String(url), init)
      const { items: inputs } = JSON.parse(String(init.body))
      sizes.push(inputs.length)
      if (sizes.length === 1) return fakeFetch(String(url), init)
      const [batch] = batches.values()
      expect(String(url)).toBe(`/a/api/upload-batches/${batch.id}/items`)
      const [first] = items.values()
      const last = { ...first, id: 'last', ordinal: UPLOAD_BATCH_LIMIT, name: inputs[0].name }
      items.set(last.id, last)
      return reply({ ok: true, batch, items: [last] })
    })
    const files = Array.from({ length: UPLOAD_BATCH_LIMIT + 1 }, (_, i) => file(String(i), 1))
    const { itemIds } = await center.submit(files, { kind: 'library', projectId: null })
    expect(sizes).toEqual([UPLOAD_BATCH_LIMIT, 1])
    expect(itemIds).toHaveLength(files.length)
    expect(itemIds.at(-1)).toBe('last')
  })

  it('一台设备同时只传一个文件，按顺序传完', async () => {
    const center = new UploadCenter({ base: '/a/', live: false })
    const done: string[] = []
    center.onDone((item) => done.push(item.name))
    await center.submit([file('a.mov', 10), file('b.mov', 10)], { kind: 'library', projectId: null })
    expect(patches).toHaveLength(1)
    await confirmPatch(0)
    expect(patches).toHaveLength(2)
    await confirmPatch(1)
    expect(done).toEqual(['a.mov', 'b.mov'])
    expect(center.hasLocalWork()).toBe(false)
  })

  it('会话里的文件在当前一段传完后插到前面，素材库的再接着传', async () => {
    const center = new UploadCenter({ base: '/a/', live: false })
    await center.submit([file('big.mov', 9 * MB)], { kind: 'library', projectId: null })
    const big = patches[0]
    expect(big).toMatchObject({ offset: 0, size: 4 * MB })
    await center.submit([file('shot.png', 10)], {
      kind: 'thread',
      projectId: null,
      threadKey: 't1',
      title: null,
      selectionIds: ['a'.repeat(32)],
    })
    expect(patches).toHaveLength(1)
    await confirmPatch(0)
    expect(patches[1]?.id).not.toBe(big?.id)
    await confirmPatch(1)
    expect(patches[2]).toMatchObject({ id: big?.id, offset: 4 * MB })
  })

  it('每段带上页面标识，快照里是服务端记的"设备#页面"，好认出是不是自己在送', async () => {
    const center = new UploadCenter({ base: '/a/', live: false, sender: 'tab1' })
    await center.refresh()
    expect(center.snapshot().sender).toBe('local#tab1')
    await center.submit([file('a.mov', 10)], { kind: 'library', projectId: null })
    expect([...senders]).toEqual(['tab1'])
  })

  it('已完成、整批暂停、逐件暂停和失败批次只保留计数、字节与状态', async () => {
    vi.useFakeTimers()
    try {
      const center = new UploadCenter({ base: '/a/', live: false })
      const add = (id: string, size: number, received: number, speed: number) => {
        const batch = summary(id, null)
        batch.counts.total = 1
        batch.bytes = { total: size * MB, received: received * MB }
        batch.speed = speed * MB
        batch.leased = true
        batches.set(id, batch)
        return batch
      }
      const done = add('done', 2, 2, 5 / 3)
      done.state = 'done'
      done.counts.done = 1
      const paused = add('paused', 100, 20, 2)
      paused.state = 'paused'
      paused.counts.paused = 1
      add('one', 40, 10, 3).counts.paused = 1
      const failed = add('failed', 8, 1, 2)
      failed.state = 'done'
      failed.counts.failed = 1
      const next = add('next', 102, 2, 1)
      next.counts.queued = 1
      const totals = () => uploadTotals(center.snapshot().batches)
      await center.refresh()
      expect(totals()).toMatchObject({
        done: 1,
        total: 5,
        failed: 1,
        received: 35 * MB,
        bytes: 252 * MB,
        speed: MB,
        paused: true,
        active: true,
      })
      expect(remainingSeconds(totals())).toBeNull()
      vi.advanceTimersByTime(9999)
      next.bytes.received = 11 * MB
      await center.refresh()
      expect(remainingSeconds(totals())).toBeNull()
      vi.advanceTimersByTime(1)
      next.bytes.received = 12 * MB
      await center.refresh()
      expect(remainingSeconds(totals())).toBe(90)
      const parallel = add('parallel', 100, 2, 2)
      parallel.counts.queued = 1
      await center.refresh()
      expect(totals().speed).toBe(3 * MB)
      expect(remainingSeconds(totals())).toBeNull()
      vi.advanceTimersByTime(10_000)
      parallel.bytes.received = 22 * MB
      next.bytes.received = 22 * MB
      await center.refresh()
      expect(remainingSeconds(totals())).toBe(158 / 3)
      parallel.speed = 0
      await center.refresh()
      expect(remainingSeconds(totals())).toBe(80)
      parallel.speed = 2 * MB
      parallel.bytes.received += MB
      await center.refresh()
      expect(remainingSeconds(totals())).toBeNull()
      batches.delete(parallel.id)
      next.state = 'done'
      next.bytes.received = 102 * MB
      Object.assign(next.counts, { done: 1, queued: 0 })
      const last = add('last', 20, 1, 2)
      last.counts.queued = 1
      await center.refresh()
      expect(totals()).toMatchObject({ speed: 2 * MB, done: 2, active: true })
      expect(remainingSeconds(totals())).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('浏览器分片重试重新累计采样，断网时不显示上次的速度', async () => {
    vi.useFakeTimers()
    try {
      const center = new UploadCenter({ base: '/a/', live: false })
      const { batchId } = await center.submit([file('slow.mov', 8 * MB)], { kind: 'library', projectId: null })
      const batch = batches.get(batchId) as UploadBatchSummary
      const totals = () => uploadTotals(center.snapshot().batches)
      vi.advanceTimersByTime(1000)
      patches[0]?.progress(MB)
      batch.speed = MB
      batch.bytes.received = MB
      await center.refresh()
      expect(remainingSeconds(totals())).toBeNull()
      vi.advanceTimersByTime(10_000)
      patches[0]?.progress(2 * MB)
      expect(remainingSeconds(totals())).toBe(7)
      patches[0]?.fail()
      await vi.advanceTimersByTimeAsync(0)
      expect(totals().speed).toBe(0)
      expect(remainingSeconds(totals())).toBeNull()
      await vi.advanceTimersByTimeAsync(2000)
      patches[1]?.progress(MB)
      expect(totals().speed).toBe(MB)
      expect(remainingSeconds(totals())).toBeNull()
      vi.advanceTimersByTime(10_000)
      patches[1]?.progress(2 * MB)
      expect(remainingSeconds(totals())).toBe(7)
    } finally {
      vi.useRealTimers()
    }
  })

  it('末段已发完到收到批次汇总前只写校验，确认后不再提示重选文件', async () => {
    const center = new UploadCenter({ base: '/a/', live: false })
    const { batchId } = await center.submit([file('clip.wav', 10)], { kind: 'library', projectId: null })
    const batch = batches.get(batchId) as UploadBatchSummary
    batch.bytes.received = 4
    batch.speed = 1
    batch.leased = true
    await center.refresh()
    patches[0]?.progress(6)
    expect(panelText(center)).toMatch(/正在上传.*clip.*wav.*60%/)
    patches[0]?.progress(10)
    expect(panelText(center)).toContain('正在校验')
    expect(panelText(center)).not.toMatch(/100%|上传成功|B\/s/)
    await confirmPatch(0)
    expect(panelText(center)).not.toMatch(/正在校验|重新选择|B\/s/)
    expect(uploadTotals(center.snapshot().batches)).toMatchObject({ done: 0, received: 4, speed: 0 })
  })

  it.each(['汇总先到', '分片确认先到'])('浏览器发送进度和分片回执不重复计入已收字节：%s', async (order) => {
    const center = new UploadCenter({ base: '/a/', live: false })
    const { batchId, itemIds } = await center.submit([file('a.mov', 5 * MB)], { kind: 'library', projectId: null })
    const batch = batches.get(batchId) as UploadBatchSummary
    const received = () => center.snapshot().batches[0]?.bytes.received
    patches[0]?.progress(2 * MB)
    batch.bytes.received = 2 * MB
    await center.refresh()
    expect(center.snapshot().items[batchId]).toBeUndefined()
    expect(received()).toBe(2 * MB)
    patches[0]?.progress(4 * MB)
    batch.bytes.received = 4 * MB
    if (order === '汇总先到') await center.refresh()
    await confirmPatch(0)
    expect(received()).toBe(order === '汇总先到' ? 4 * MB : 2 * MB)
    if (order === '分片确认先到') await center.refresh()
    patches[1]?.progress(MB)
    expect(center.snapshot().local[itemIds[0] as string]?.sent).toBe(5 * MB)
    expect(received()).toBe(4 * MB)
    await confirmPatch(1)
    expect(received()).toBe(4 * MB)
    expect(center.snapshot().batches[0]?.counts.done).toBe(0)
    batch.bytes.received = 5 * MB
    batch.state = 'done'
    Object.assign(batch.counts, { done: 1, queued: 0 })
    await center.refresh()
    expect(uploadTotals(center.snapshot().batches)).toMatchObject({ done: 1, received: 5 * MB, active: false })
  })

  it('别的设备暂停了：下一段收到 paused 就停，不再送这个文件', async () => {
    const center = new UploadCenter({ base: '/a/', live: false })
    const { itemIds } = await center.submit([file('big.mov', 9 * MB)], { kind: 'library', projectId: null })
    await settle()
    const item = items.get(itemIds[0] as string) as Item
    patches[0]?.progress(MB)
    item.paused = true
    await confirmPatch(0)
    expect(patches).toHaveLength(1)
    expect(center.snapshot().local[item.id]?.phase).toBe('pending')
    expect(center.snapshot().batches[0]?.bytes.received).toBe(0)
  })

  it.each([0, 3])('断网后从服务端已收的 %i 字节处重试，不把重发进度加进汇总', async (offset) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const center = new UploadCenter({ base: '/a/', live: false })
      const { batchId, itemIds } = await center.submit([file('a.mov', 10)], { kind: 'library', projectId: null })
      await vi.advanceTimersByTimeAsync(0)
      patches[0]?.progress(8)
      const id = itemIds[0] as string
      const item = items.get(id) as Item
      item.offset = offset
      item.state = 'uploading'
      const batch = batches.get(batchId) as UploadBatchSummary
      batch.bytes.received = offset
      await center.refresh()
      patches[0]?.fail()
      await vi.advanceTimersByTimeAsync(0)
      expect(center.snapshot().local[id]?.phase).toBe('retrying')
      expect(center.snapshot().batches[0]?.bytes.received).toBe(offset)
      await vi.advanceTimersByTimeAsync(60_000)
      expect(patches).toHaveLength(2)
      expect(patches[1]).toMatchObject({ id, offset })
      patches[1]?.progress(4)
      expect(center.snapshot().local[id]?.sent).toBe(offset + 4)
      expect(center.snapshot().batches[0]?.bytes.received).toBe(offset)
    } finally {
      vi.useRealTimers()
    }
  })
})

async function hex(bytes: Uint8Array<ArrayBuffer>) {
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

describe('浏览器重复选择未完成的文件', () => {
  const target = {
    kind: 'thread' as const,
    projectId: null,
    threadKey: 't',
    title: null,
    selectionIds: ['a'.repeat(32)],
  }
  const make = () => new UploadCenter({ base: '/a/', live: false })

  async function moveFile(url: string, init?: RequestInit) {
    const previous = [...items.values()].find((item) => item.name === 'a.wav' && item.state !== 'done')
    const response = await fakeFetch(url, init)
    if (!previous || init?.method !== 'POST' || url !== '/a/api/upload-batches') return response
    const body = await response.json()
    const [item] = body.items
    if (item.name !== previous.name || item.size !== previous.size) return reply(body)
    items.delete(item.id)
    previous.batchId = body.batch.id
    previous.ordinal = item.ordinal
    body.items[0] = previous
    return reply(body)
  }

  beforeEach(() => {
    vi.mocked(fetch).mockImplementation((url, init) => moveFile(String(url), init))
  })

  it('普通会话首次明细晚于分片完成时保留完成事件和同批旁件，不需要聚焦刷新', async () => {
    const center = make()
    const delay = gate()
    vi.mocked(fetch).mockImplementation(async (url, init) => {
      const response = await fakeFetch(String(url), init)
      if (String(url).includes('/items?')) await delay.promise
      return response
    })
    const { batchId, itemIds } = await center.submit([file('a.wav', 10), file('b.wav', 12)], {
      ...target,
      selectionIds: ['a'.repeat(32), 'b'.repeat(32)],
    })
    const loading = center.loadItems(batchId)
    await confirmPatch(0)
    delay.resolve()
    await loading
    expect(center.snapshot().items[batchId]).toMatchObject([
      { id: itemIds[0], state: 'done', assetId: `a-${itemIds[0]}` },
      { id: itemIds[1], state: 'queued' },
    ])
    center.forgetItems(batchId)
    expect(center.snapshot().items[batchId]?.[0].state).toBe('done')
  })

  it('换批保留同一段的进度和旧批旁件，迟到的旧明细和取消不能改回旧批', async () => {
    const center = make()
    const same = file('a.wav', 5 * MB)
    const first = await center.submit([same, file('b.wav', 8)], {
      ...target,
      selectionIds: ['b'.repeat(32), 'c'.repeat(32)],
    })
    const id = first.itemIds[0] as string
    const previous = batches.get(first.batchId) as UploadBatchSummary
    previous.bytes.received = MB
    await center.refresh()
    await center.loadItems(first.batchId)
    expect(center.snapshot().batches[0]?.bytes.received).toBe(MB)
    const release = gate()
    vi.mocked(fetch).mockImplementationOnce(async (url, init) => {
      const before = await fakeFetch(String(url), init)
      await release.promise
      return before
    })
    const stale = center.loadItems(first.batchId)
    patches[0]?.progress(MB)
    previous.bytes = { received: 0, total: 8 }
    Object.assign(previous.counts, { total: 1, queued: 1 })
    const fresh = await center.submit([same], target)
    const cancel = center.cancel({ batchId: first.batchId, itemId: id })
    release.resolve()
    await Promise.all([stale, cancel])
    expect(center.snapshot().local[id]).toMatchObject({ batchId: fresh.batchId, sent: MB, phase: 'sending' })
    expect(center.snapshot().items[first.batchId]?.map((item) => item.id)).toEqual([first.itemIds[1]])
    expect(center.snapshot().items[fresh.batchId]).toMatchObject([{ id }])
    expect(center.snapshot().batches[0]?.bytes).toEqual({ received: 0, total: 8 })
    await confirmPatch(0)
    expect(patches.map((patch) => [patch.id, patch.offset])).toEqual([
      [id, 0],
      [id, 4 * MB],
    ])
    const final = await center.submit([same], target)
    expect(center.snapshot().local[id]).toMatchObject({ batchId: final.batchId, sent: 4 * MB })
    expect(center.snapshot().items[fresh.batchId]).toEqual([])
    await confirmPatch(1)
    expect(center.snapshot().items[final.batchId]).toMatchObject([{ id, state: 'done' }])
    expect(patches.map((patch) => patch.id)).toEqual([id, id, first.itemIds[1]])
  })

  it('旧批分片的完成回复迟到，核对当前进度后只交新批', async () => {
    const center = make()
    const done = vi.fn()
    center.onDone(done)
    const same = file('a.wav', 10)
    const first = await center.submit([same], target)
    const id = first.itemIds[0] as string
    const original = { ...(items.get(id) as Item) }
    const fresh = await center.submit([same], target)
    const current = items.get(id) as Item
    items.set(id, original)
    patches[0]?.respond()
    items.set(id, { ...current, offset: 10, state: 'done', assetId: 'current' })
    await settle()
    expect(done).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ batchId: fresh.batchId, assetId: 'current' }),
    )
    expect(patches).toHaveLength(1)
  })

  it('已移到新批的唯一一件只需按显示行取消一次', async () => {
    const center = make()
    const same = file('a.wav', 10)
    const first = await center.submit([same], target)
    await center.loadItems(first.batchId)
    const fresh = await center.submit([same], target)
    const itemId = first.itemIds[0] as string
    const { batchId } = center.snapshot().local[itemId]
    await center.cancel({ batchId, itemId })
    expect(
      vi
        .mocked(fetch)
        .mock.calls.filter(([, init]) => init?.method === 'DELETE')
        .map(([url]) => url),
    ).toEqual([`/a/api/upload-batches/${fresh.batchId}/items/${itemId}`])
    expect(center.snapshot().local).toEqual({})
    expect(center.snapshot().items[first.batchId]).toEqual([])
    expect(center.snapshot().items[fresh.batchId]).toEqual([])
    expect(patches).toHaveLength(1)
  })

  it('旧批取消在途时重选，取消前取到的明细迟到也不能使旧批多出同一行', async () => {
    const center = make()
    const same = file('a.wav', 10)
    const first = await center.submit([same], target)
    const id = first.itemIds[0] as string
    await center.loadItems(first.batchId)
    const release = gate()
    vi.mocked(fetch)
      .mockImplementationOnce(async () => {
        await release.promise
        return reply({ ok: true, cancelled: false })
      })
      .mockImplementationOnce(async (url, init) => {
        const before = await moveFile(String(url), init)
        await release.promise
        return before
      })
    const cancel = center.cancel({ batchId: first.batchId, itemId: id })
    const stale = center.loadItems(first.batchId)
    const fresh = await center.submit([same], target)
    release.resolve()
    await Promise.all([cancel, stale])
    expect(center.snapshot().items[first.batchId]).toEqual([])
    expect(center.snapshot().local[id]?.batchId).toBe(fresh.batchId)
    await confirmPatch(1)
    expect(center.snapshot().items[fresh.batchId]).toMatchObject([{ id, state: 'done' }])
    expect(patches).toHaveLength(2)
  })

  function holdCheck() {
    const ready = gate()
    const release = gate()
    vi.mocked(fetch)
      .mockImplementationOnce((url, init) => moveFile(String(url), init))
      .mockImplementationOnce(async (url, init) => {
        const before = await moveFile(String(url), init)
        ready.resolve()
        await release.promise
        return before
      })
    return { ready, release }
  }

  it('核对第二批时又换批，第二批迟到的明细不能把发送者带回去', async () => {
    const center = make()
    const same = file('a.wav', 10)
    const first = await center.submit([same], target)
    const id = first.itemIds[0] as string
    const { ready, release } = holdCheck()
    const pending = center.submit([same], target)
    await ready.promise
    const fresh = await center.submit([same], target)
    release.resolve()
    const middle = await pending
    expect(middle.itemIds).toEqual([null])
    expect(center.snapshot().local[id]?.batchId).toBe(fresh.batchId)
    expect(patches).toHaveLength(1)
  })

  it('核对新批期间已经传完，迟到的明细不能再次发出分片', async () => {
    const center = make()
    const same = file('a.wav', 10)
    await center.submit([same], target)
    const { ready, release } = holdCheck()
    const pending = center.submit([same], target)
    await ready.promise
    await confirmPatch(0)
    release.resolve()
    const fresh = await pending
    expect(patches).toHaveLength(1)
    expect(center.snapshot().items[fresh.batchId]).toMatchObject([{ state: 'done' }])
  })

  it.each(['项目', '授权代次'])('同号回执的%s不符时不移交发送者', async (change) => {
    const remote = change === '授权代次'
    const projectId = remote ? 'remote~peer~prj_1' : 'p1'
    const center = new UploadCenter({
      base: '/a/',
      live: false,
      remote: remote ? { projectId, check: async () => 'current' } : undefined,
    })
    const same = file('a.wav', 10)
    const first = await center.submit([same], { ...target, projectId, grantGeneration: remote ? 1 : undefined })
    await expect(
      center.submit([same], {
        ...target,
        projectId: remote ? projectId : 'p2',
        grantGeneration: remote ? 2 : undefined,
      }),
    ).rejects.toThrow()
    expect(center.snapshot().local[first.itemIds[0] as string]?.batchId).toBe(first.batchId)
    expect(patches).toHaveLength(1)
  })

  it.each([true, false])('建批回执倒序，旧回执只接回旁件，新批已取消 %s', async (remove) => {
    const center = make()
    const same = file('a.wav', 10)
    const ready = gate()
    const release = gate()
    vi.mocked(fetch).mockImplementationOnce(async (url, init) => {
      const before = await moveFile(String(url), init)
      ready.resolve()
      await release.promise
      return before
    })
    const pending = center.submit([same, file('b.wav', 8)], {
      ...target,
      selectionIds: ['b'.repeat(32), 'c'.repeat(32)],
    })
    await ready.promise
    const fresh = await center.submit([same], target)
    const id = fresh.itemIds[0] as string
    if (remove) {
      await center.cancel({ batchId: fresh.batchId, itemId: id })
      items.delete(id)
    }
    release.resolve()
    const first = await pending
    expect(first.itemIds).toEqual([null, expect.any(String)])
    expect(center.snapshot().local[id]?.batchId).toBe(remove ? undefined : fresh.batchId)
    expect(center.snapshot().items[first.batchId]?.map((item) => item.id)).toEqual([first.itemIds[1]])
    expect(patches.filter((patch) => patch.id === id)).toHaveLength(1)
  })
})

describe('上传任务保留创建时的授权（0205）', () => {
  const projectId = 'remote~peer~prj_1'
  const target = {
    kind: 'thread' as const,
    projectId,
    threadKey: 't',
    title: null,
    grantGeneration: 1,
    selectionIds: ['a'.repeat(32)],
  }
  let generation = 1
  const make = () =>
    new UploadCenter({
      base: '/a/',
      live: false,
      hashFirst: true,
      remote: { projectId, check: async (expected: number) => (generation === expected ? 'current' : 'changed') },
    })
  beforeEach(() => {
    generation = 1
  })

  function remoteReplies() {
    let device = 'device-1'
    const respond = async (url: string, init?: RequestInit) => {
      if (url !== '/a/api/upload-batches') return fakeFetch(url, init)
      if (init?.method !== 'POST')
        return reply({ device, batches: [...batches.values()].filter((batch) => batch.deviceId === device) })
      const body = await (await fakeFetch(url, init)).json()
      body.batch.deviceId = device
      batches.set(body.batch.id, body.batch)
      return reply(body)
    }
    vi.mocked(fetch).mockImplementation((url, init) => respond(String(url), init))
    return {
      respond,
      change() {
        generation += 1
        device = `device-${generation}`
        return { ...target, grantGeneration: generation }
      },
    }
  }

  const selectionIds = ['df5217011097ce36b9f2831434d8db45', 'df5217022c1c1bbc6d194e0d76cd3aa5']
  const selected = { ...target, selectionIds }
  const queue = () =>
    new UploadCenter({
      base: '/a/',
      live: false,
      hashFirst: true,
      holdOffline: true,
      remote: { projectId, check: async () => 'current' },
    })

  it.each([
    '中转拒绝',
    '直传拒绝',
    '素材拒绝',
    '空回执',
    '拒绝却带批次',
    '丢标识',
    '交换标识',
    '少一项',
    '错序',
    '换目标',
    '串批',
    '重复编号',
    '其他项目',
  ])('%s 时给出更新提示，不暂存、不预检、不上传', async (reason) => {
    const center = queue()
    vi.mocked(fetch).mockImplementation(async (url, init) => {
      if (init?.method !== 'POST') return fakeFetch(String(url), init)
      if (reason === '中转拒绝') return reply({ refused: true, code: 'bad-args', error: 'bad args' })
      if (reason === '直传拒绝') return Response.json({ error: 'bad args' }, { status: 400 })
      if (reason === '空回执') return reply({})
      if (reason === '素材拒绝') return reply({ ok: false, error: 'bad target' })
      const body = await (await fakeFetch(String(url), init)).json()
      expect(body.batch.target).toEqual({ ...selected, kind: 'thread-selection' })
      if (reason === '拒绝却带批次') body.ok = false
      if (reason === '丢标识') delete body.batch.target.selectionIds
      if (reason === '交换标识') body.batch.target.selectionIds.reverse()
      if (reason === '少一项') body.items.pop()
      if (reason === '错序') body.items.reverse()
      if (reason === '换目标') body.batch.target.kind = 'thread'
      if (reason === '串批') body.items[1].batchId = 'elsewhere'
      if (reason === '重复编号') body.items[1].id = body.items[0].id
      if (reason === '其他项目') body.batch.target.projectId = 'prj_2'
      batches.set(body.batch.id, body.batch)
      return reply(body)
    })
    const result = center.submit([file('a', 7), file('b', 8)], selected)
    await expect(result).rejects.toThrow(/更新|Update/)
    if (reason === '中转拒绝' || reason === '素材拒绝')
      await expect(result).rejects.toBeInstanceOf(UploadBatchNotCreated)
    else await expect(result).rejects.not.toBeInstanceOf(UploadBatchNotCreated)
    expect(center.snapshot()).toMatchObject({ held: [], local: {} })
    expect(prechecks).toEqual([])
    expect(patches).toEqual([])
    if (reason === '丢标识') {
      const other = queue()
      await other.refresh()
      const [batch] = other.snapshot().batches
      expect(batchTarget(batch)).toBeNull()
    }
  })

  it('只有首次建批前的明确拒绝能释放本次选择，版本错误与已执行的写请求有别', async () => {
    const center = make()
    const submit = () => center.submit([file('a', 7), file('b', 8)], selected)
    vi.mocked(fetch).mockRejectedValueOnce(new Error('offline'))
    await expect(submit()).rejects.not.toBeInstanceOf(UploadBatchNotCreated)
    vi.mocked(fetch).mockResolvedValueOnce(Response.json({ error: 'x', code: 'write-done' }, { status: 409 }))
    await expect(submit()).rejects.not.toBeInstanceOf(UploadBatchNotCreated)
    vi.mocked(fetch).mockResolvedValueOnce(Response.json({ error: 'x', code: 'stale-page' }, { status: 409 }))
    await expect(submit()).rejects.toBeInstanceOf(UploadBatchNotCreated)
    vi.mocked(fetch).mockResolvedValueOnce(Response.json({ refused: true, code: 'stale-generation', error: 'x' }))
    await expect(submit()).rejects.not.toBeInstanceOf(UploadBatchNotCreated)
    for (const code of ['version', 'plugin-not-running']) {
      vi.mocked(fetch).mockResolvedValueOnce(Response.json({ refused: true, code, error: 'x' }))
      await expect(submit()).rejects.toBeInstanceOf(UploadBatchNotCreated)
    }
    generation++
    await expect(submit()).rejects.toBeInstanceOf(UploadBatchNotCreated)
    expect(fetch).toHaveBeenCalledTimes(6)
    expect(patches).toEqual([])
  })

  it('掉线暂存后恢复遇到旧中转，结束本次登记并显示原因', async () => {
    const center = queue()
    vi.mocked(fetch).mockRejectedValueOnce(new Error('offline'))
    const { batchId, itemIds } = await center.submit([file('a', 7), file('b', 8)], selected)
    const settled = vi.fn()
    center.onHeldResult(batchId, settled)
    vi.mocked(fetch).mockResolvedValueOnce(Response.json({ refused: true, code: 'bad-args', error: 'bad args' }))
    await center.retry({ batch: batchId })
    expect(settled).toHaveBeenCalledWith({ batchId, itemIds: [] })
    expect(center.snapshot().local[itemIds[0] as string]).toMatchObject({
      phase: 'failed',
      error: expect.stringMatching(/更新|Update/),
    })
    expect(prechecks).toEqual([])
    expect(patches).toEqual([])
  })

  it('普通选择件数不符时不发起登记', async () => {
    await expect(queue().submit([file('a', 1)], selected)).rejects.toBeInstanceOf(UploadBatchNotCreated)
    await expect(queue().submit([file('a', 1)], { ...target, selectionIds: undefined })).rejects.toThrow(/更新|Update/)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('重授后首批立即可见，建批前的旧列表迟到也不回退，完成时无需等轮询', async () => {
    const center = make()
    const { respond, change } = remoteReplies()
    await center.submit([file('before.wav', 10)], target)
    await settle()
    await confirmPatch(0)
    const list = gate()
    const ready = gate()
    vi.mocked(fetch).mockImplementationOnce(async (url, init) => {
      const response = await respond(String(url), init)
      ready.resolve()
      await list.promise
      return response
    })
    const stale = center.refresh()
    await ready.promise
    const { batchId, itemIds } = await center.submit([file('after.wav', 10)], change())
    await settle()
    list.resolve()
    await stale
    expect(center.snapshot().device).toBe('device-2')
    expect(center.snapshot().batches.map((batch) => batch.id)).toEqual([batchId])
    expect(center.snapshot().items[batchId]?.[0]?.id).toBe(itemIds[0])
    expect(patches.map((patch) => patch.grant)).toEqual(['1', '2'])
    const delayed = gate()
    vi.mocked(fetch).mockImplementationOnce(async (url, init) => {
      const response = await respond(String(url), init)
      await delayed.promise
      return response
    })
    const staleItems = center.loadItems(batchId)
    await confirmPatch(1)
    delayed.resolve()
    await staleItems
    expect(center.snapshot().items[batchId]?.[0]?.state).toBe('done')
  })

  it('旧建批回执晚于新授权的首批时不切回旧设备，不预检旧文件', async () => {
    const center = make()
    const { respond, change } = remoteReplies()
    const release = gate()
    const ready = gate()
    vi.mocked(fetch).mockImplementationOnce(async (url, init) => {
      const response = await respond(String(url), init)
      ready.resolve()
      await release.promise
      return response
    })
    const old = center.submit([file('same.wav', 10)], target)
    await ready.promise
    const fresh = await center.submit([file('same.wav', 20)], change())
    release.resolve()
    await expect(old).rejects.toThrow()
    await settle()
    expect(center.snapshot().device).toBe('device-2')
    expect(center.snapshot().batches.map((batch) => batch.id)).toEqual([fresh.batchId])
    expect(patches.map((patch) => patch.grant)).toEqual(['2'])
  })

  it('新列表没有设备依据时不沿用旧设备，重新读到有效列表后恢复同批次', async () => {
    const center = make()
    remoteReplies()
    const { batchId } = await center.submit([file('waiting.wav', 10)], target)
    await settle()
    vi.mocked(fetch).mockImplementationOnce(() => reply({ device: '', batches: [...batches.values()] }))
    await center.refresh()
    expect(center.snapshot().device).toBeNull()
    await center.refresh()
    expect(center.snapshot().device).toBe('device-1')
    expect(center.snapshot().batches.map((batch) => batch.id)).toEqual([batchId])
    expect(patches).toHaveLength(1)
  })

  it('缺少设备、代次或设备核对不符时不上传，后续新批仍可单独确认', async () => {
    const center = make()
    const { respond, change } = remoteReplies()
    await center.refresh()
    const next = change()
    for (const reason of ['设备为空', '授权不明', '其他设备', '另一草稿']) {
      vi.mocked(fetch).mockImplementationOnce(async (url, init) => {
        const body = await (await respond(String(url), init)).json()
        if (reason === '设备为空') body.batch.deviceId = ''
        if (reason === '授权不明') delete body.batch.target.grantGeneration
        if (reason === '其他设备') body.batch.deviceId = 'other'
        if (reason === '另一草稿') body.batch.target.threadKey = 'other'
        return reply(body)
      })
      await expect(center.submit([file('after.wav', 10)], next)).rejects.toThrow()
      expect(center.snapshot().device).toBe('device-1')
    }
    await center.submit([file('after.wav', 10)], next)
    await settle()
    expect(center.snapshot().device).toBe('device-2')
    expect(patches.map((patch) => patch.grant)).toEqual(['2'])
  })

  it.each(['预报哈希后', '两块之间', '授权不变'])('%s，任务仍按最初代次决定能否继续', async (phase) => {
    const center = make()
    vi.mocked(fetch).mockImplementation(async (url, init) => {
      const result = await fakeFetch(String(url), init)
      if (String(url).endsWith('/precheck') && phase === '预报哈希后') generation = 2
      return result
    })
    const first = await center.submit([file('clip.mov', 5 * MB)], target)
    await settle()
    if (phase !== '预报哈希后') {
      expect(patches[0]).toMatchObject({ offset: 0, size: 4 * MB })
      if (phase === '两块之间') generation = 2
      await confirmPatch(0)
    }
    expect(patches.map((p) => p.size)).toEqual(
      phase === '授权不变' ? [4 * MB, MB] : phase === '两块之间' ? [4 * MB] : [],
    )
    expect(patches.every((p) => p.grant === '1')).toBe(true)
    if (generation === 2) {
      expect(center.snapshot().local[first.itemIds[0] as string]?.phase).toBe('failed')
      await center.submit([file('new.mov', 20)], { ...target, grantGeneration: 2 })
      await settle()
      expect(patches.at(-1)).toMatchObject({ grant: '2', size: 20 })
    }
  })

  it.each([true, false])('重新选择文件时先固定批次权限，等待样本期间换代 %s', async (change) => {
    const picked = file('a.mp3', 65536)
    const { batchId } = await make().submit([picked], target)
    await settle()
    const restored = make()
    await restored.refresh()
    const claims: (string | null)[] = []
    vi.mocked(fetch).mockImplementation((url, init) => {
      if (String(url).endsWith('/claim')) {
        claims.push(new Headers(init?.headers).get(UPLOAD_GRANT_HEADER))
        return reply({ matches: [...items.values()] })
      }
      return fakeFetch(String(url), init)
    })
    const pending = restored.resumeWith(batchId, [picked])
    if (change) generation = 2
    if (change) await expect(pending).rejects.toThrow()
    else expect(await pending).toBe(1)
    expect(claims).toEqual(change ? [] : ['1'])
    await settle()
  })

  it('等待哈希期间授权变化，不继续预报哈希，直传改为中转仍用同一代', async () => {
    let route = 'direct'
    const seen: string[] = []
    const center = new UploadCenter({
      base: (grant) => {
        seen.push(`${route}:${grant}`)
        return '/a/'
      },
      live: false,
      hashFirst: true,
      remote: { projectId, check: async (expected) => (generation === expected ? 'current' : 'changed') },
    })
    await center.submit([file('one.mov', 10)], target)
    generation = 2
    await settle()
    expect(prechecks).toEqual([])
    expect(patches).toEqual([])
    const submitted = await center.submit([file('other.mov', 5 * MB)], { ...target, grantGeneration: 2 })
    await settle()
    route = 'relay'
    await confirmPatch(0)
    expect(patches.map((p) => p.grant)).toEqual(['2', '2'])
    expect(seen.at(-1)).toBe('relay:2')
    generation = 3
    const calls = seen.length
    await center.resume({ batch: submitted.batchId })
    await center.retry({ item: submitted.itemIds[0] as string })
    await center.cancel({ batchId: submitted.batchId, itemId: submitted.itemIds[0] as string })
    await center.cancel({ batch: submitted.batchId })
    expect(seen).toHaveLength(calls)
  })

  it('同一文件重加复用正式编号，迟到的旧回执不能认领或取消新批的条目', async () => {
    const center = make()
    const ready = gate()
    const release = gate()
    let reused = ''
    vi.mocked(fetch).mockImplementation(async (url, init) => {
      const response = await fakeFetch(String(url), init)
      if (init?.method !== 'POST' || !String(url).endsWith('/upload-batches')) return response
      const body = await response.json()
      const [item] = body.items
      if (!reused) {
        reused = item.id
        ready.resolve()
        await release.promise
      } else {
        items.delete(item.id)
        item.id = reused
        items.set(reused, item)
      }
      return reply(body)
    })
    const same = file('same.wav', 7)
    const old = center.submit([same, file('other.wav', 8)], {
      ...target,
      selectionIds: ['b'.repeat(32), 'c'.repeat(32)],
    })
    await ready.promise
    const fresh = await center.submit([same], { ...target, threadKey: 'new' })
    await settle()
    release.resolve()
    const previous = await old
    expect(previous.itemIds).toEqual([null, expect.any(String)])
    expect(center.snapshot().items[previous.batchId]?.map((item) => item.id)).toEqual([previous.itemIds[1]])
    expect(fresh.itemIds).toEqual([reused])
    await center.cancel({ batchId: previous.batchId, itemId: reused })
    expect(fetch).toHaveBeenCalledWith(
      `/a/api/upload-batches/${previous.batchId}/items/${reused}`,
      expect.objectContaining({ method: 'DELETE', headers: { [UPLOAD_GRANT_HEADER]: '1' } }),
    )
    expect(center.snapshot().local[reused]?.batchId).toBe(fresh.batchId)
    await confirmPatch(0)
    expect(patches.map((patch) => patch.id)).toEqual([reused, previous.itemIds[1]])
    expect(center.snapshot().items[fresh.batchId]?.[0]?.state).toBe('done')
  })

  it('预检核权期间明确取消，DELETE 完成再放行核验也不发旧预检', async () => {
    const checking = gate()
    const release = gate()
    let checks = 0
    const center = new UploadCenter({
      base: '/a/',
      live: false,
      hashFirst: true,
      remote: {
        projectId,
        async check() {
          if (++checks === 2) {
            checking.resolve()
            await release.promise
          }
          return 'current'
        },
      },
    })
    const { batchId, itemIds } = await center.submit([file('one.wav', 7), file('two.wav', 8)], {
      ...target,
      selectionIds: ['b'.repeat(32), 'c'.repeat(32)],
    })
    await checking.promise
    await center.cancel({ batchId, itemId: itemIds[0] as string })
    expect(fetch).toHaveBeenCalledWith(
      `/a/api/upload-batches/${batchId}/items/${itemIds[0]}`,
      expect.objectContaining({ method: 'DELETE', headers: { [UPLOAD_GRANT_HEADER]: String(generation) } }),
    )
    release.resolve()
    await settle()
    expect(prechecks).toEqual([await hex(new Uint8Array(8))])
    expect(patches.map((patch) => patch.id)).toEqual([itemIds[1]])
  })

  it('已在途的预检即使命中现有素材，取消后也不回填完成状态或触发交付', async () => {
    const center = make()
    const done = vi.fn()
    center.onDone(done)
    const sent = gate()
    const release = gate()
    knownHashes.add(await hex(new Uint8Array(7)))
    vi.mocked(fetch).mockImplementation(async (url, init) => {
      const response = await fakeFetch(String(url), init)
      if (String(url).endsWith('/precheck')) {
        sent.resolve()
        await release.promise
      }
      return response
    })
    const { batchId, itemIds } = await center.submit([file('one.wav', 7)], target)
    await sent.promise
    await center.cancel({ batchId, itemId: itemIds[0] as string })
    release.resolve()
    await settle()
    expect(prechecks).toHaveLength(1)
    expect(center.snapshot().items[batchId]).toEqual([])
    expect(done).not.toHaveBeenCalled()
    expect(patches).toEqual([])
  })

  it('未取消的预检返回 404，保留服务端错误且不传分片', async () => {
    const center = make()
    vi.mocked(fetch).mockImplementation(async (url, init) =>
      String(url).endsWith('/precheck')
        ? Response.json({ error: 'missing upload' }, { status: 404 })
        : fakeFetch(String(url), init),
    )
    const { itemIds } = await center.submit([file('one.wav', 7)], target)
    await settle()
    expect(center.snapshot().local[itemIds[0] as string]).toMatchObject({ phase: 'failed', error: 'missing upload' })
    expect(patches).toEqual([])
  })

  it.each([0, 1, 'all'] as const)('暂存重试中移除 %s，保留原位回执，清理未返回也能继续', async (remove) => {
    let offline = true
    const created = gate()
    const release = gate()
    const cleanup = gate()
    const cancelled: string[] = []
    const center = new UploadCenter({
      base: '/a/',
      live: false,
      holdOffline: true,
      remote: { projectId, check: async () => (offline ? 'offline' : 'current') },
    })
    vi.mocked(fetch).mockImplementation(async (url, init) => {
      if (init?.method === 'DELETE') {
        cancelled.push(String(url))
        await cleanup.promise
        throw new TypeError('offline')
      }
      const response = await fakeFetch(String(url), init)
      if (init?.method === 'POST') {
        created.resolve()
        await release.promise
      }
      return response
    })
    const selectionIds = ['a', 'b', 'c'].map((letter) => letter.repeat(32))
    const { batchId, itemIds } = await center.submit([file('same', 7), file('same', 8), file('same', 9)], {
      ...target,
      selectionIds,
    })
    expect(itemIds.map((id) => center.snapshot().local[id as string].selectionId)).toEqual(selectionIds)
    const result = vi.fn()
    center.onHeldResult(batchId, result)
    const gaps: string[] = []
    center.subscribe(() => {
      if (!center.snapshot().held.length && !result.mock.calls.length && remove !== 'all') gaps.push(batchId)
    })
    await center.cancel({ batchId, itemId: itemIds[0] as string })
    offline = false
    const retry = center.retry({ batch: batchId })
    await created.promise
    const ids = [...items.keys()]
    expect([...batches.values()][0]?.target).toEqual({
      ...target,
      kind: 'thread-selection',
      selectionIds: selectionIds.slice(1),
    })
    expect(center.snapshot().local[itemIds[2] as string].selectionId).toBe(selectionIds[2])
    if (remove === 'all') await center.cancel({ batch: batchId })
    else await center.cancel({ batchId, itemId: itemIds[remove + 1] as string })
    release.resolve()
    await settle()
    const kept = ids.filter((_, index) => remove !== 'all' && index !== remove)
    const dropped = ids.filter((id) => !kept.includes(id))
    try {
      expect(cancelled).toEqual(dropped.map((id) => `/a/api/upload-batches/${[...batches.keys()][0]}/items/${id}`))
      expect(result).toHaveBeenCalledWith({
        batchId: [...batches.keys()][0],
        itemIds: [null, ...ids.map((id) => (kept.includes(id) ? id : null))],
      })
      expect(patches.map((patch) => patch.id)).toEqual(kept)
    } finally {
      cleanup.resolve()
      await retry
    }
    await settle()
    expect(gaps).toEqual([])
    expect(result).toHaveBeenCalledTimes(1)
    expect(center.heldIds()).toEqual(kept)
  })

  it('暂存的文件遇到授权变更后结束，用户可另起新上传', async () => {
    let offline = true
    const center = new UploadCenter({
      base: '/a/',
      live: false,
      holdOffline: true,
      remote: { projectId, check: async (g) => (offline ? 'offline' : g === generation ? 'current' : 'changed') },
    })
    const { batchId, itemIds } = await center.submit([file('queued.mp3', 50)], target)
    const pending = vi.fn()
    center.onHeldResult(batchId, pending)
    offline = false
    generation = 2
    await center.retry({ batch: batchId })
    expect(pending).toHaveBeenCalledWith({ batchId, itemIds: [] })
    expect(center.snapshot().local[itemIds[0] as string]?.phase).toBe('failed')
    expect(center.hasLocalWork()).toBe(false)
    expect(batches.size).toBe(0)
    await center.submit([file('new.mp3', 50)], { ...target, grantGeneration: 2 })
    await settle()
    expect(patches.map((p) => p.grant)).toEqual(['2'])
  })

  it('缺少原授权或项目不符时拒绝，不能从当前授权补上', async () => {
    const center = make()
    const files = [file('a.mov', 10)]
    await expect(center.submit(files, { ...target, grantGeneration: undefined })).rejects.toThrow()
    await expect(center.submit(files, { ...target, projectId: 'remote~other~prj_1' })).rejects.toThrow()
    await expect(center.resumeWith('missing', files)).rejects.toThrow()
    expect(batches.size).toBe(0)
    expect(patches).toEqual([])
  })
})

describe('传到别的机器的库（0210）', () => {
  it('先算哈希问一声：那边已有就一个字节都不传；没有的再从头传', async () => {
    const center = new UploadCenter({ base: '/a/', live: false, hashFirst: true })
    const done: string[] = []
    center.onDone((item) => done.push(item.name))
    const reading = new Set<number>()
    const unsubscribe = center.subscribe(() => {
      const snapshot = center.snapshot()
      if (Object.values(snapshot.local).some((item) => item.phase === 'reading' && item.sent > 0)) {
        reading.add(uploadTotals(snapshot.batches).received)
      }
    })
    knownHashes.add(await hex(new Uint8Array(10)))
    await center.submit([file('same.mp3', 10)], { kind: 'library', projectId: null })
    await settle()
    expect(prechecks).toHaveLength(1)
    expect(patches).toHaveLength(0)
    expect(done).toEqual(['same.mp3'])
    unsubscribe()
    expect([...reading]).toEqual([0])
    await center.submit([file('other.mp3', 12)], { kind: 'library', projectId: null })
    await settle()
    expect(prechecks).toHaveLength(2)
    expect(patches).toHaveLength(1)
    expect(patches[0]).toMatchObject({ offset: 0, size: 12 })
  })

  it('连不上：文件留在页面上写明还没传，给重试；连上后重试才建批次开始传，去处还是原来那个项目', async () => {
    let offline = true
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) =>
        offline ? Promise.reject(new TypeError('Failed to fetch')) : fakeFetch(url, init),
      ),
    )
    const center = new UploadCenter({
      base: '/a/',
      live: false,
      holdOffline: true,
      offlineText: () => '连不上剪辑电脑，文件还没传',
    })
    const target = {
      kind: 'thread',
      projectId: 'remote~p2~prj_1',
      threadKey: 'thr_delegated_session:stamp:draft',
      title: null,
    } as const
    const { batchId, itemIds } = await center.submit([file('a.mp3', 10)], target)
    const snapshot = center.snapshot()
    expect(snapshot.held).toEqual([{ id: batchId, target }])
    expect(snapshot.local[itemIds[0] as string]).toMatchObject({
      phase: 'retrying',
      error: '连不上剪辑电脑，文件还没传',
    })
    expect(batches.size).toBe(0)
    offline = false
    const real = vi.fn()
    center.onHeldResult(batchId, real)
    await center.retry({ batch: batchId })
    await settle()
    expect(center.snapshot().held).toEqual([])
    expect(real).toHaveBeenCalledWith({ batchId: [...batches.keys()][0], itemIds: [...items.keys()] })
    expect([...batches.values()][0]?.target).toEqual(target)
    expect(patches).toHaveLength(1)
  })

  it('连着点两次重试只交一次；交的途中取消的文件不传；中转回连不上时照断网处理', async () => {
    let offline = true
    let unreachable = false
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (offline) throw new TypeError('Failed to fetch')
        if (unreachable)
          return new Response(JSON.stringify({ unreachable: true, error: 'link down' }), {
            headers: { 'content-type': 'application/json' },
          })
        return fakeFetch(url, init)
      }),
    )
    const center = new UploadCenter({
      base: '/a/',
      live: false,
      holdOffline: true,
      offlineText: () => '连不上剪辑电脑，文件还没传',
    })
    const { batchId, itemIds } = await center.submit([file('a.mp3', 10), file('b.mp3', 10)], {
      kind: 'library',
      projectId: null,
    })
    offline = false
    unreachable = true
    await center.retry({ batch: batchId })
    expect(center.snapshot().local[itemIds[0] as string]).toMatchObject({
      phase: 'retrying',
      error: '连不上剪辑电脑，文件还没传',
    })
    unreachable = false
    const settled = vi.fn()
    center.onHeldResult(batchId, settled)
    const first = center.retry({ item: itemIds[0] as string })
    const second = center.retry({ batch: batchId })
    await center.cancel({ batchId, itemId: itemIds[1] as string })
    await Promise.all([first, second])
    expect(batches.size).toBe(1)
    expect(settled).toHaveBeenCalledWith({ batchId: [...batches.keys()][0], itemIds: [patches[0]?.id, null] })
    expect(patches.map((patch) => items.get(patch.id)?.name)).toEqual(['a.mp3'])
  })

  it('留着的文件取消后不再传', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))),
    )
    const center = new UploadCenter({ base: '/a/', live: false, holdOffline: true })
    const { batchId } = await center.submit([file('a.mp3', 10)], { kind: 'library', projectId: null })
    await center.cancel({ batch: batchId })
    expect(center.snapshot().held).toEqual([])
    expect(center.hasLocalWork()).toBe(false)
  })
})

describe('桌面程序里的上传', () => {
  function fakeDesktop(canCancelBatchItem = true) {
    const acts: unknown[][] = []
    let push: ((state: DesktopUploadState) => void) | null = null
    let state: DesktopUploadState = { items: [] }
    const api: DfsUploadsApi = {
      add: async (files, _folders, target) => {
        const created = await fakeFetch('/a/api/upload-batches', {
          method: 'POST',
          body: JSON.stringify({ target, items: files.map((one) => ({ name: one.name, size: one.size })) }),
        }).then((res) => res.json())
        const ids = (created.items as Item[]).map((item) => item.id)
        state = {
          items: [
            {
              id: ids[0] as string,
              batchId: created.batch.id,
              name: 'a.mov',
              size: 10,
              offset: 2,
              sent: 6,
              speed: 1,
              phase: 'sending',
              problem: null,
              error: null,
              fixes: [],
            },
          ],
        }
        return { ok: true, batchId: created.batch.id, itemIds: ids, pageIndexes: [1] }
      },
      act: async (...args) => {
        acts.push(args)
        if (args[0] === 'cancel' && 'itemId' in args[1]) {
          items.delete(args[1].itemId)
          return 'cancelled'
        }
      },
      clearFinished: async () => {},
      state: async () => (canCancelBatchItem ? { ...state, canCancelBatchItem } : state),
      onState: (listener) => {
        push = listener
        return () => {}
      },
      onOpenPanel: () => () => {},
      reselect: async () => null,
    }
    return { api, acts, push: (next: DesktopUploadState) => push?.(next) }
  }

  const desktopTarget = {
    kind: 'thread' as const,
    title: null,
    threadKey: 'new',
    projectId: null,
    selectionIds: ['a'.repeat(32)],
  }
  const desktopPairTarget = { ...desktopTarget, selectionIds: ['a'.repeat(32), 'b'.repeat(32)] }

  it.each([true, false])('准备素材库失败时尚未建批，桌面桥 %s', async (desktop) => {
    const { api } = fakeDesktop()
    const add = vi.spyOn(api, 'add')
    const ensure = vi.fn().mockRejectedValue(new Error('not ready'))
    const center = new UploadCenter({ base: '/a/', live: false, desktop: desktop ? api : null, ensure })
    const target = desktopTarget
    await expect(center.submit([file('a', 7)], target)).rejects.toBeInstanceOf(UploadBatchNotCreated)
    expect(fetch).not.toHaveBeenCalled()
    expect(add).not.toHaveBeenCalled()
  })

  it.each(['ensure', 'state'] as const)('桌面上传前的 %s 失联后解除等待，迟到不建批', async (step) => {
    vi.useFakeTimers()
    onTestFinished(() => {
      vi.useRealTimers()
    })
    const { api } = fakeDesktop()
    const add = vi.spyOn(api, 'add')
    const wait = gate()
    api.state = async () => {
      if (step === 'state') await wait.promise
      return { items: [], canUploadSelections: true }
    }
    const ensure = async () => {
      if (step === 'ensure') await wait.promise
    }
    const center = new UploadCenter({ base: '/a/', live: false, desktop: api, ensure })
    const result = center.submit([file('a', 7)], desktopTarget)
    const failed = expect(result).rejects.toBeInstanceOf(UploadBatchNotCreated)
    await vi.advanceTimersByTimeAsync(45_000)
    await failed
    wait.resolve()
    await vi.advanceTimersByTimeAsync(0)
    expect(add).not.toHaveBeenCalled()
  })

  it('旧桌面不接收会话文件，支持时才按新目标登记', async () => {
    const { api } = fakeDesktop()
    const add = vi.spyOn(api, 'add')
    const center = new UploadCenter({ base: '/a/', live: false, desktop: api })
    const target = desktopPairTarget
    const files = [file('a', 7), file('b', 8)]
    const first = center.submit(files, target)
    await expect(first).rejects.toThrow(/桌面程序|desktop app/)
    await expect(first).rejects.toBeInstanceOf(UploadBatchNotCreated)
    expect(add).not.toHaveBeenCalled()
    vi.spyOn(api, 'state').mockResolvedValue({ items: [], canUploadSelections: true })
    add.mockResolvedValueOnce({ ok: false, error: 'x' }).mockRejectedValueOnce(new Error('x'))
    await expect(center.submit(files, target)).rejects.not.toBeInstanceOf(UploadBatchNotCreated)
    await expect(center.submit(files, target)).rejects.not.toBeInstanceOf(UploadBatchNotCreated)
    await center.submit(files, target)
    expect(add.mock.calls[2]?.[2]).toEqual({ ...target, kind: 'thread-selection' })
  })

  async function desktopHandoff() {
    vi.stubGlobal('window', new EventTarget())
    const socket = vi.spyOn(eventSocket, 'openEventSocket').mockReturnValue({ close: () => {} })
    onTestFinished(() => socket.mockRestore())
    const { api, push } = fakeDesktop()
    const center = new UploadCenter({ base: '/a/', desktop: api, ensure: async () => {} })
    const stop = center.watch()
    onTestFinished(stop)
    await center.refresh()
    const target = { kind: 'library' as const, projectId: null }
    const announce = (batch: UploadBatchSummary) => {
      batches.set(batch.id, batch)
      socket.mock.calls[0][0].onMessage({ type: 'uploads-changed', batchId: batch.id, batch }, () => {})
    }
    const state = vi.spyOn(api, 'state')
    const submit = async (id: string, failure?: string) => {
      const started = gate()
      const receipt = gate()
      const batch = summary(id, target)
      batch.backend = 'desktop'
      batch.counts.total = batch.counts.queued = 1
      batch.bytes.total = 10
      const item = {
        id: `i${id}`,
        batchId: id,
        name: 'take.wav',
        size: 10,
        sent: 0,
        offset: 0,
        speed: null,
        phase: 'pending' as const,
        problem: null,
        error: null,
        fixes: [],
      }
      api.add = async () => {
        started.resolve()
        await receipt.promise
        if (failure === '拒绝') return { ok: false, error: 'ipc' }
        if (failure) throw new Error('ipc')
        return { ok: true, batchId: id, itemIds: [item.id], pageIndexes: [] }
      }
      const result = center.submit([file(item.name, item.size)], target)
      await started.promise
      return { batch, item, result, reply: receipt.resolve }
    }
    return { center, submit, state, push, announce }
  }

  it.each(['事件', '列表', '回执'])('桌面建批交接时%s先到，不等首次推送也不提示重选', async (first) => {
    const { center, submit, state, announce } = await desktopHandoff()
    const prompts: string[] = []
    center.subscribe(() => {
      if (panelText(center).includes('重新选择')) prompts.push(center.snapshot().batches[0].id)
    })
    const { batch, item, reply, result } = await submit('a')
    batches.set(batch.id, batch)
    if (first === '事件') announce(batch)
    if (first === '列表') await center.refresh()
    state.mockResolvedValue({ items: [item] })
    reply()
    await result
    expect(prompts).toEqual([])
    expect(center.snapshot().local[item.id]).toMatchObject({ batchId: batch.id, phase: 'pending' })
  })

  it('桌面交接只等本次新增的同设备桌面批，旧批、其他设备、目标和页面批仍能接续', async () => {
    const { center, submit, state, announce } = await desktopHandoff()
    const old = summary('old', { kind: 'library', projectId: null })
    old.backend = 'desktop'
    old.counts.total = old.counts.queued = 1
    old.bytes.total = 10
    announce(old)
    const { batch, item, reply, result } = await submit('current')
    announce(batch)
    announce({ ...batch, id: 'other', deviceId: 'other' })
    announce({ ...batch, id: 'browser', backend: 'browser' })
    announce({ ...batch, id: 'different', bytes: { total: 12, received: 0 } })
    announce({ ...batch, id: 'project', target: { kind: 'library', projectId: 'prj' } })
    const prompts = () =>
      renderToStaticMarkup(createElement(UploadPanel, { center, labels: { deviceName: () => null } })).match(
        /data-upload-reselect/g,
      )
    expect(prompts()).toHaveLength(5)
    state.mockResolvedValue({ items: [item] })
    reply()
    await result
    expect(prompts()).toHaveLength(5)
  })

  it.each(['无队列', '查询失败'])('桌面回执后%s，未接手的批次恢复重选', async (reason) => {
    const { center, submit, state, announce } = await desktopHandoff()
    const { batch, reply, result } = await submit('a')
    announce(batch)
    if (reason === '查询失败') state.mockRejectedValue(new Error('ipc'))
    reply()
    await result
    expect(panelText(center)).toContain('重新选择文件继续')
  })

  it.each(['拒绝', '异常'])('桌面先收到批次再遇到建批%s，及时恢复重选', async (failure) => {
    const { center, submit, announce } = await desktopHandoff()
    const { batch, reply, result } = await submit('a', failure)
    announce(batch)
    expect(panelText(center)).not.toContain('重新选择')
    reply()
    await expect(result).rejects.toThrow('ipc')
    expect(panelText(center)).toContain('重新选择文件继续')
  })

  it('建批回执前已有桌面进度时沿用通知，不再查询覆盖', async () => {
    const { center, submit, announce, state, push } = await desktopHandoff()
    const { batch, item, reply, result } = await submit('a')
    push({ items: [{ ...item, phase: 'sending', sent: 5 }] })
    announce(batch)
    reply()
    await result
    expect(panelText(center)).toContain('50%')
    expect(state).not.toHaveBeenCalled()
  })

  it.each(['推送', '取消'])('建批回执后的查询不阻塞提交，迟到不能覆盖%s结果', async (change) => {
    const { center, submit, announce, state, push } = await desktopHandoff()
    const { batch, item, reply, result } = await submit('a')
    announce(batch)
    const pending = gate()
    state.mockImplementationOnce(async () => {
      await pending.promise
      return { items: [item] }
    })
    reply()
    await result
    expect(state).toHaveBeenCalledOnce()
    expect(panelText(center)).not.toContain('重新选择')
    if (change === '推送') push({ items: [{ ...item, phase: 'sending', sent: 5 }], canCancelBatchItem: true })
    else expect(await center.cancel({ batchId: batch.id, itemId: item.id })).toBe(true)
    pending.resolve()
    await settle()
    if (change === '推送') expect(panelText(center)).toContain('50%')
    else expect(center.snapshot().local[item.id]).toBeUndefined()
  })

  it('同目标并行交接，先交回的无队列批不再等另一批，旧查询不覆盖新队列', async () => {
    const { center, submit, announce, state } = await desktopHandoff()
    const first = await submit('first')
    const second = await submit('second')
    announce(first.batch)
    first.reply()
    await first.result
    expect(panelText(center)).toContain('重新选择文件继续')
    const pending = gate()
    state.mockImplementationOnce(async () => {
      await pending.promise
      return { items: [second.item] }
    })
    announce(second.batch)
    second.reply()
    await second.result
    const third = await submit('third')
    state.mockResolvedValue({ items: [{ ...second.item, phase: 'sending', sent: 6 }, third.item] })
    announce(third.batch)
    third.reply()
    await third.result
    pending.resolve()
    await settle()
    expect(center.snapshot().local[second.item.id].sent).toBe(6)
    expect(center.snapshot().local[third.item.id].phase).toBe('pending')
  })

  it('启动时的桌面空队列晚于进度通知，保留进度和单件取消能力', async () => {
    const { api, push } = fakeDesktop()
    const pending = gate()
    api.state = async () => {
      await pending.promise
      return { items: [] }
    }
    const center = new UploadCenter({ base: '/a/', live: false, desktop: api })
    const refresh = center.refresh()
    const item = {
      id: 'i',
      batchId: 'b',
      name: 'a',
      size: 10,
      sent: 5,
      offset: 0,
      speed: null,
      phase: 'sending' as const,
      problem: null,
      error: null,
      fixes: [],
    }
    push({ items: [item], canCancelBatchItem: true })
    await refresh
    pending.resolve()
    await settle()
    expect(center.snapshot().local.i?.sent).toBe(5)
    expect(await center.cancel({ batchId: 'b', itemId: 'i' })).toBe(true)
  })

  async function desktopPair() {
    vi.stubGlobal('window', new EventTarget())
    const socket = vi.spyOn(eventSocket, 'openEventSocket').mockReturnValue({ close: () => {} })
    onTestFinished(() => socket.mockRestore())
    const desktop = fakeDesktop()
    const center = new UploadCenter({ base: '/a/', desktop: desktop.api, ensure: async () => {} })
    await fakeFetch('/a/api/upload-batches', {
      method: 'POST',
      body: JSON.stringify({
        target: { kind: 'library' },
        items: ['take', 'cue', 'tail'].map((name) => ({ name, size: 10 })),
      }),
    })
    const [first, removed, tail] = [...items.values()]
    const [batch] = [...batches.values()]
    Object.assign(batch, { backend: 'desktop', speed: 5, leased: true })
    await center.refresh()
    const bridge = (item: Item, sent: number) => ({
      id: item.id,
      batchId: batch.id,
      name: item.name,
      size: item.size,
      offset: 0,
      sent,
      speed: 2,
      phase: sent ? ('sending' as const) : ('pending' as const),
      problem: null,
      error: null,
      fixes: [],
    })
    const send = (...files: DesktopUploadState['items']) => desktop.push({ items: files, canCancelBatchItem: true })
    send(bridge(first, 6), bridge(removed, 0), bridge(tail, 0))
    await center.loadItems(batch.id)
    Object.assign(batch.counts, { total: 2, queued: 2 })
    batch.bytes = { total: 20, received: 4 }
    expect(await center.cancel({ batchId: batch.id, itemId: removed.id })).toBe(true)
    await center.refresh()
    const event = (item: Item, state: Item['state']) => {
      item.state = state
      socket.mock.calls[0][0].onMessage({ type: 'upload-item', item: { ...item } }, () => {})
    }
    return { center, batch, first, tail, send, bridge, event, desktop }
  }

  it.each([
    { folded: true, leased: true },
    { folded: true, leased: false },
    { folded: false, leased: true },
    { folded: false, leased: false },
  ])('桌面取消第二件后，首件离桥、尾件完成只等汇总（收起 $folded，租约 $leased）', async ({ folded, leased }) => {
    const clock = vi.spyOn(performance, 'now').mockReturnValue(0)
    onTestFinished(() => clock.mockRestore())
    const { center, batch, first, tail, send, bridge, event } = await desktopPair()
    if (folded) center.forgetItems(batch.id)
    const totals = () => uploadTotals(center.snapshot().batches)
    expect(totals().speed).toBe(5)
    clock.mockReturnValue(9999)
    send(bridge(first, 8), bridge(tail, 0))
    expect(remainingSeconds(totals())).toBeNull()
    clock.mockReturnValue(10_000)
    send(bridge(first, 9), bridge(tail, 0))
    expect(remainingSeconds(totals())).toBe(16 / 5)
    event(first, 'finishing')
    expect(panelText(center)).toContain('正在校验')
    event(first, 'done')
    send(bridge(tail, 0))
    if (!leased) {
      batch.leased = false
      Object.assign(batch.counts, { done: 1, queued: 1 })
      batch.bytes.received = 10
    }
    await center.refresh()
    event(tail, 'uploading')
    send(bridge(tail, 4))
    expect(panelText(center)).toContain('40%')
    expect(totals().speed).toBe(5)
    expect(remainingSeconds(totals())).toBeNull()
    event(tail, 'finishing')
    expect(panelText(center)).toContain('正在校验')
    event(tail, 'done')
    send()
    expect(panelText(center)).not.toMatch(/正在校验|重新选择|B\/s|还剩/)
    expect(totals()).toMatchObject({ total: 2, done: leased ? 0 : 1, received: leased ? 4 : 10, bytes: 20, speed: 0 })
    expect(center.snapshot().batches[0].awaitingSummary).toBe(true)
    if (folded) expect(center.snapshot().items[batch.id]).toBeUndefined()
    batch.state = 'done'
    Object.assign(batch.counts, { queued: 0, done: 2 })
    batch.bytes.received = 20
    await center.refresh()
    expect(totals()).toMatchObject({ done: 2, received: 20, speed: 0, active: false })
    expect(panelText(center)).toContain('2 / 2 个')
  })

  it('收起后重复的完成通知不能顶替缺失的尾件，校验失败和重试会更新原件状态', async () => {
    const { center, batch, first, tail, event, send, bridge } = await desktopPair()
    event(first, 'done')
    center.forgetItems(batch.id)
    send()
    event(first, 'done')
    expect(panelText(center)).toContain('重新选择文件继续')
    event(tail, 'finishing')
    expect(panelText(center)).toContain('正在校验')
    event(tail, 'failed')
    expect(center.snapshot().batches[0].awaitingSummary).toBe(false)
    expect(panelText(center)).not.toContain('正在校验')
    event(tail, 'queued')
    send(bridge(tail, 3))
    expect(uploadTotals(center.snapshot().batches).speed).toBe(5)
    event(tail, 'done')
    send()
    expect(panelText(center)).not.toContain('重新选择')
    batches.delete(batch.id)
    await center.refresh()
    batches.set(batch.id, batch)
    await center.refresh()
    expect(panelText(center)).toContain('重新选择文件继续')
  })

  it('收起后取消的条目已换批，原批保留重选，同号文件按新批次测速', async () => {
    const { center, batch, first, tail, event, send, bridge, desktop } = await desktopPair()
    center.forgetItems(batch.id)
    event(first, 'finishing')
    send()
    desktop.api.act = async () => 'not-in-batch'
    expect(await center.cancel({ batchId: batch.id, itemId: first.id })).toBe(false)
    expect(panelText(center)).not.toContain('正在校验')
    Object.assign(batch.counts, { total: 1, queued: 1 })
    batch.bytes.total = tail.size
    batch.leased = false
    const next = summary('next', null)
    next.backend = 'desktop'
    Object.assign(next.counts, { total: 1, queued: 1 })
    next.bytes.total = first.size
    batches.set(next.id, next)
    await center.refresh()
    send({ ...bridge(first, 4), batchId: next.id })
    expect(panelText(center)).toContain('重新选择文件继续')
    expect(center.snapshot().batches).toMatchObject([
      { id: batch.id, awaitingSummary: false, speed: 0 },
      { id: next.id, awaitingSummary: false, sendingId: first.id, speed: 2 },
    ])
  })

  it('桌面暂停、掉线与重开面板按当前批次实际在送的时间估计，不从旧速度或重复快照计时', async () => {
    vi.useFakeTimers()
    try {
      const desktop = fakeDesktop()
      const center = new UploadCenter({ base: '/a/', live: false, desktop: desktop.api })
      const batch = summary('old', null)
      batch.backend = 'desktop'
      Object.assign(batch.counts, { total: 1, queued: 1 })
      batch.bytes = { total: 100 * MB, received: 2 * MB }
      batch.speed = MB
      batches.set(batch.id, batch)
      await center.refresh()
      const totals = () => uploadTotals(center.snapshot().batches)
      const eta = () => remainingSeconds(totals())
      const send = (sent: number, phase: 'sending' | 'retrying' | 'reading' = 'sending') =>
        desktop.push({
          items: [
            {
              id: 'file',
              name: 'a.mov',
              batchId: batch.id,
              size: batch.bytes.total,
              offset: 2 * MB,
              sent: sent * MB,
              speed: 2 * MB,
              phase,
              problem: phase === 'retrying' ? 'offline' : null,
              error: null,
              fixes: [],
            },
          ],
        })
      send(2, 'reading')
      expect(totals().speed).toBe(0)
      vi.advanceTimersByTime(60_000)
      send(3)
      expect(totals().speed).toBe(2 * MB)
      expect(eta()).toBeNull()
      const close = center.watch()
      await vi.advanceTimersByTimeAsync(10_000)
      close()
      send(23)
      expect(eta()).toBe(49)
      const reopen = center.watch()
      await vi.advanceTimersByTimeAsync(0)
      expect(eta()).toBe(49)
      reopen()
      batch.state = 'paused'
      Object.assign(batch.counts, { paused: 1, queued: 0 })
      await center.refresh()
      expect(totals().speed).toBe(0)
      expect(eta()).toBeNull()
      vi.advanceTimersByTime(30_000)
      batch.state = 'active'
      Object.assign(batch.counts, { paused: 0, queued: 1 })
      await center.refresh()
      send(24)
      expect(eta()).toBeNull()
      vi.advanceTimersByTime(10_000)
      send(44)
      expect(eta()).toBe(49)
      send(44, 'retrying')
      expect(totals().speed).toBe(0)
      expect(eta()).toBeNull()
      vi.advanceTimersByTime(30_000)
      send(45)
      vi.advanceTimersByTime(10_000)
      await center.refresh()
      expect(eta()).toBeNull()
      send(65)
      expect(eta()).toBe(49)
      vi.advanceTimersByTime(21_000)
      await center.refresh()
      expect(totals().speed).toBe(0)
      expect(eta()).toBeNull()
      vi.advanceTimersByTime(10_000)
      send(66)
      expect(eta()).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('桌面桥仍在报发送进度，服务端校验和完成状态先到', async () => {
    const desktop = fakeDesktop()
    const center = new UploadCenter({ base: '/a/', live: false, desktop: desktop.api })
    const { batchId, itemIds } = await center.submit([file('a.mov', 10)], { kind: 'library', projectId: null })
    const item = items.get(itemIds[0] as string) as Item
    const batch = batches.get(batchId) as UploadBatchSummary
    expect(panelText(center)).toContain('60%')
    item.state = 'finishing'
    item.offset = item.size
    await center.loadItems(batchId)
    expect(panelText(center)).toContain('正在校验')
    expect(panelText(center)).not.toMatch(/60%|B\/s|上传成功/)
    item.state = 'done'
    await center.loadItems(batchId)
    expect(panelText(center)).not.toMatch(/正在校验|60%|B\/s|重新选择/)
    center.forgetItems(batchId)
    expect(panelText(center)).not.toMatch(/正在校验|60%|B\/s|重新选择/)
    batch.state = 'done'
    Object.assign(batch.counts, { queued: 0, done: 1 })
    batch.bytes.received = 10
    await center.refresh()
    expect(panelText(center)).not.toMatch(/正在校验|60%|B\/s|重新选择/)
    expect(panelText(center)).toContain('1 / 1 个')
  })

  it('会话已有进度时漏掉完成事件，批次汇总补查明细，不被更早的查询挡住', async () => {
    const { center, announce } = await desktopHandoff()
    await fakeFetch('/a/api/upload-batches', {
      method: 'POST',
      body: JSON.stringify({
        target: { ...desktopTarget, kind: 'thread-selection' },
        items: [{ name: 'take.wav', size: 10 }],
      }),
    })
    const [batch] = batches.values()
    const [item] = items.values()
    batch.backend = 'desktop'
    Object.assign(item, { state: 'uploading', offset: 5 })
    announce(batch)
    await center.loadItems(batch.id)
    const hold = gate()
    vi.mocked(fetch).mockImplementationOnce(async (url, init) => {
      const before = await fakeFetch(String(url), init)
      await hold.promise
      return before
    })
    const old = center.loadItems(batch.id)
    Object.assign(item, { state: 'done', assetId: 'asset', offset: 10 })
    announce({ ...batch, state: 'done', counts: { ...batch.counts, done: 1, queued: 0 } })
    await settle()
    expect(center.snapshot().items[batch.id]?.[0]?.assetId).toBe('asset')
    hold.resolve()
    await old
    expect(center.snapshot().items[batch.id]?.[0]?.state).toBe('done')
  })

  it('桌面回执后列表卡在响应头、首次明细失败，仍交回批号并在原窗口恢复', async () => {
    const { api } = fakeDesktop()
    const add = vi.spyOn(api, 'add')
    vi.spyOn(api, 'state').mockResolvedValue({ items: [], canUploadSelections: true, canCancelBatchItem: true })
    const center = new UploadCenter({ base: '/a/', live: false, desktop: api })
    const target = desktopPairTarget
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    onTestFinished(() => {
      vi.useRealTimers()
    })
    const hold = gate()
    vi.mocked(fetch).mockImplementation(async (url, init) => {
      const response = await fakeFetch(String(url), init)
      if (String(url).endsWith('/upload-batches')) {
        expect(init?.signal).toBeInstanceOf(AbortSignal)
        const json = response.json.bind(response)
        response.json = () => hold.promise.then(json)
      }
      return response
    })
    const submitted = vi.fn()
    void center.submit([file('a.mov', 10), file('b.png', 10)], target).then(submitted)
    await vi.advanceTimersByTimeAsync(0)
    expect(submitted).toHaveBeenCalledOnce()
    const [native, page] = [...items.values()]
    expect(submitted).toHaveBeenCalledWith({ batchId: native.batchId, itemIds: [native.id, page.id] })
    expect(center.snapshot().local[page.id]).toMatchObject({ pageOnly: true })
    vi.mocked(fetch).mockRejectedValueOnce(new TypeError('offline'))
    hold.resolve()
    await vi.advanceTimersByTimeAsync(5000)
    expect(center.snapshot().items[native.batchId as string]).toHaveLength(2)
    expect(patches.map(({ id }) => id)).toEqual([page.id])
    expect(add).toHaveBeenCalledOnce()
    patches[0].respond()
  })

  it('页面代传按无进度时长让出队列，重查断点后只送余下的字节', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    onTestFinished(() => {
      vi.useRealTimers()
    })
    const { api } = fakeDesktop()
    const center = new UploadCenter({ base: '/a/', live: false, desktop: api })
    const submit = () => center.submit([file('a.mov', 10), file('b.png', 10)], { kind: 'library', projectId: null })
    const first = await submit()
    const next = await submit()
    const item = items.get(first.itemIds[1] as string) as Item
    for (const bytes of [2, 4, 6]) {
      await vi.advanceTimersByTimeAsync(40_000)
      patches[0].progress(bytes)
      expect(patches).toHaveLength(1)
    }
    item.offset = 5
    await vi.advanceTimersByTimeAsync(60_000)
    expect(patches[1]?.id).toBe(next.itemIds[1])
    await center.cancel({ batchId: next.batchId, itemId: patches[1].id })
    await vi.advanceTimersByTimeAsync(1000)
    expect(patches[2]).toMatchObject({ id: item.id, offset: 5, size: 5 })
    patches[2].respond()
    await vi.advanceTimersByTimeAsync(120_000)
    expect(patches).toHaveLength(3)
    expect(center.hasLocalWork()).toBe(false)
  })

  it('有本机路径的交给桌面程序传，交回来的由页面传；暂停走桌面程序', async () => {
    const desktop = fakeDesktop()
    const center = new UploadCenter({ base: '/a/', live: false, desktop: desktop.api })
    const { batchId, itemIds } = await center.submit([file('a.mov', 10), file('b.png', 10)], {
      kind: 'library',
      projectId: null,
    })
    await settle()
    expect(patches.map((patch) => patch.id)).toEqual([itemIds[1]])
    const snapshot = center.snapshot()
    expect(snapshot.local[itemIds[0] as string]).toMatchObject({ phase: 'sending', sent: 6, fixes: [] })
    expect(snapshot.batches[0]).toMatchObject({ bytes: { received: 0 }, speed: 1 })
    await center.pause({ batch: batchId })
    await center.cancel({ batchId, itemId: itemIds[0] as string })
    expect(desktop.acts).toEqual([
      ['pause', { batch: batchId }],
      ['cancel', { batchId, itemId: itemIds[0] }],
    ])
    desktop.push({ items: [] })
    expect(center.snapshot().local[itemIds[0] as string]).toBeUndefined()
  })

  it('桌面与页面同时传时只计一次服务端汇总，取消单件不影响另一连接的同名文件', async () => {
    const desktop = fakeDesktop()
    const center = new UploadCenter({ base: '/a/', live: false, desktop: desktop.api })
    const { batchId, itemIds } = await center.submit([file('a.mov', 10), file('b.png', 10), file('c.png', 10)], {
      kind: 'library',
      projectId: null,
    })
    const batch = batches.get(batchId) as UploadBatchSummary
    batch.backend = 'desktop'
    const [native, page, done] = itemIds.map((id) => items.get(id as string) as Item)
    Object.assign(native, { offset: 5, state: 'uploading' })
    Object.assign(page, { offset: 3, state: 'uploading' })
    Object.assign(done, { offset: 10, state: 'done' })
    Object.assign(batch.counts, { done: 1, queued: 2 })
    batch.bytes.received = 18
    batch.speed = 12
    await center.refresh()
    patches[0]?.progress(4)
    const totals = () => uploadTotals(center.snapshot().batches)
    expect(center.snapshot().items[batchId]).toBeUndefined()
    expect(totals()).toMatchObject({ received: 18, bytes: 30, speed: 12, done: 1 })
    expect(remainingSeconds(totals())).toBeNull()
    await center.loadItems(batchId)
    expect(center.snapshot().local[native.id].sent).toBe(6)
    expect(center.snapshot().local[page.id].sent).toBe(4)
    expect(totals().received).toBe(18)

    const other = fakeDesktop()
    const peer = new UploadCenter({ base: '/b/', live: false, desktop: other.api })
    const remote = { ...batch, bytes: { total: 30, received: 12 } }
    vi.mocked(fetch).mockResolvedValueOnce(await reply({ device: 'local', batches: [remote] }))
    await peer.refresh()
    other.push({ items: [{ ...center.snapshot().local[native.id], offset: 1, sent: 2, problem: null }] })

    center.forgetItems(batchId)
    batch.bytes = { total: 20, received: 13 }
    Object.assign(batch.counts, { total: 2, queued: 1 })
    await center.cancel({ batchId, itemId: native.id })
    await settle()
    expect(totals()).toMatchObject({ received: 13, bytes: 20 })
    expect(peer.snapshot().batches[0].bytes.received).toBe(12)
    expect(peer.snapshot().local[native.id].sent).toBe(2)
  })

  it.each(['zh', 'en'] as const)('旧桌面拒绝单件取消时在面板提示升级，保留队列和其他指令 %s', async (language) => {
    setAmbientLanguage(language)
    onTestFinished(() => setAmbientLanguage('zh'))
    const desktop = fakeDesktop(false)
    const onCancelWarning = vi.fn()
    const center = new UploadCenter({ base: '/a/', live: false, desktop: desktop.api, onCancelWarning })
    const { batchId, itemIds } = await center.submit([file('a.mov', 10)], { kind: 'library', projectId: null })
    const itemId = itemIds[0] as string
    await center.loadItems(batchId)
    expect(await center.cancel({ batchId, itemId })).toBe(false)
    expect(center.snapshot().items[batchId]).toMatchObject([{ id: itemId }])
    expect(center.snapshot().local[itemId]?.phase).toBe('sending')
    const html = renderToStaticMarkup(createElement(UploadPanel, { center, labels: { deviceName: () => null } }))
    expect(html).toContain('role="alert"')
    expect(html).toContain(language === 'zh' ? '仍可能上传' : 'may still upload')
    expect(html).toContain('data-upload-batch="active"')
    expect(center.snapshot().cancelWarning).toContain(language === 'zh' ? '更新桌面程序' : 'Update')
    expect(onCancelWarning).toHaveBeenCalledWith(center.snapshot().cancelWarning)
    await center.pause({ item: itemId })
    await center.resume({ item: itemId })
    await center.retry({ item: itemId })
    await center.restart(itemId)
    expect(desktop.acts).toEqual(['pause', 'resume', 'retry', 'restart'].map((action) => [action, { item: itemId }]))
  })

  it('旧桌面不能单件取消时，保留交给页面发送的文件', async () => {
    const { api } = fakeDesktop(false)
    const center = new UploadCenter({ base: '/a/', live: false, desktop: api })
    const { batchId, itemIds } = await center.submit([file('a.mov', 10), file('b.png', 10)], {
      kind: 'library',
      projectId: null,
    })
    await center.loadItems(batchId)
    const itemId = itemIds[1] as string
    expect(await center.cancel({ batchId, itemId })).toBe(false)
    expect(center.snapshot().local[itemId]).toMatchObject({ phase: 'sending', pageOnly: true })
    expect(center.snapshot().items[batchId]).toHaveLength(2)
    await confirmPatch(0)
    expect(items.get(itemId)?.state).toBe('done')
  })

  it.each(['failed', 'unsupported', 'local-only', 'not-in-batch', 'cancelled', 'missing', 'rejected'] as const)(
    '只按明确回执处理原批次的明细和发送者 %s',
    async (result) => {
      const desktop = fakeDesktop()
      const center = new UploadCenter({ base: '/a/', live: false, desktop: desktop.api })
      const { batchId, itemIds } = await center.submit([file('a.mov', 10)], { kind: 'library', projectId: null })
      const itemId = itemIds[0] as string
      await center.loadItems(batchId)
      const pending = gate()
      desktop.api.act = async () => {
        await pending.promise
        if (result === 'missing') return
        if (result === 'rejected') throw new Error('ipc')
        if (result === 'cancelled' || result === 'not-in-batch') items.delete(itemId)
        return result
      }
      const cancelled = center.cancel({ batchId, itemId })
      expect(center.snapshot().items[batchId]).toMatchObject([{ id: itemId }])
      const local = center.snapshot().local[itemId]
      if (result === 'not-in-batch' && local) {
        desktop.push({ items: [{ ...local, batchId: 'new', offset: 2, problem: null }] })
      }
      pending.resolve()
      expect(await cancelled).toBe(result === 'cancelled')
      const after = center.snapshot()
      expect(after.items[batchId]).toHaveLength(result === 'cancelled' || result === 'not-in-batch' ? 0 : 1)
      if (result === 'not-in-batch') expect(after.local[itemId]?.batchId).toBe('new')
      else if (result === 'cancelled' || result === 'local-only') expect(after.local[itemId]).toBeUndefined()
      else expect(after.local[itemId]?.batchId).toBe(batchId)
      if (result === 'cancelled') expect(after.cancelWarning).toBeNull()
      else if (result === 'local-only') expect(after.cancelWarning).toContain('仅从本机')
      else if (result === 'not-in-batch') expect(after.cancelWarning).toContain('不在原批次')
      else expect(after.cancelWarning).toContain('仍可能上传')
    },
  )

  it('取消前发出的旧明细迟到，不能恢复已确认取消的条目', async () => {
    const { api, push } = fakeDesktop()
    const center = new UploadCenter({ base: '/a/', live: false, desktop: api })
    const { batchId, itemIds } = await center.submit([file('a.mov', 10)], { kind: 'library', projectId: null })
    const stale = await api.state()
    await center.loadItems(batchId)
    const hold = gate()
    vi.mocked(fetch).mockImplementationOnce(async (url, init) => {
      const before = await fakeFetch(String(url), init)
      await hold.promise
      return before
    })
    const pending = center.loadItems(batchId)
    expect(await center.cancel({ batchId, itemId: itemIds[0] as string })).toBe(true)
    hold.resolve()
    await pending
    await settle()
    push(stale)
    expect(center.snapshot().local[itemIds[0] as string]).toBeUndefined()
    expect(center.snapshot().items[batchId]).toEqual([])
  })

  it('桌面程序传完时素材插件正在重启、读不到：过一会儿再读，不留着没传完', async () => {
    const desktop = fakeDesktop()
    const center = new UploadCenter({ base: '/a/', live: false, desktop: desktop.api })
    const { batchId, itemIds } = await center.submit([file('a.mov', 10)], { kind: 'library', projectId: null })
    await settle()
    await center.loadItems(batchId)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const item = items.get(itemIds[0] as string) as Item
      item.state = 'done'
      item.offset = 10
      vi.mocked(fetch).mockImplementation(() => Promise.reject(new TypeError('Failed to fetch')))
      desktop.push({ items: [] })
      await vi.advanceTimersByTimeAsync(0)
      expect(center.snapshot().items[batchId]?.[0]?.state).toBe('queued')
      vi.mocked(fetch).mockImplementation((url, init) => fakeFetch(String(url), init))
      await vi.advanceTimersByTimeAsync(5_000)
      expect(center.snapshot().items[batchId]?.[0]?.state).toBe('done')
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('刷新后按存下的句柄接着传', () => {
  function memoryHandles(): HandleStore {
    const saved = new Map<string, FileSystemHandle[]>()
    return {
      batches: async () => [...saved.keys()],
      get: async (id) => saved.get(id) ?? null,
      put: async (id, roots) => {
        saved.set(id, [...roots])
      },
      remove: async (id) => {
        saved.delete(id)
      },
    }
  }

  function fileHandle(picked: { file: File }, permission: 'granted' | 'denied') {
    return {
      kind: 'file',
      name: picked.file.name,
      getFile: async () => picked.file,
      queryPermission: async () => 'prompt',
      requestPermission: async () => permission,
    } as unknown as FileSystemHandle
  }

  it('存下这一批的句柄；新页面点继续上传，授权后认领没传完的接着传', async () => {
    const handles = memoryHandles()
    const picked = file('a.mov', 10)
    const root = fileHandle(picked, 'granted')
    const first = new UploadCenter({ base: '/a/', live: false, handles })
    const { batchId } = await first.submit([{ ...picked, root }], { kind: 'library', projectId: null })
    expect(await handles.get(batchId)).toEqual([root])
    const second = new UploadCenter({ base: '/a/', live: false, handles })
    await second.refresh()
    expect(second.snapshot().resumable).toEqual([batchId])
    const claims: unknown[] = []
    vi.mocked(fetch).mockImplementation((url, init) => {
      if (String(url).endsWith('/claim')) {
        claims.push(JSON.parse(String(init?.body)))
        return reply({ matches: [...items.values()] })
      }
      return fakeFetch(String(url), init)
    })
    expect(await second.resumeSaved(batchId)).toEqual({ ok: true, matched: 1 })
    expect(claims).toHaveLength(1)
  })

  it('重选时对不上的单独列出、不送；移除后不再列', async () => {
    const first = new UploadCenter({ base: '/a/', live: false })
    const { batchId, itemIds } = await first.submit([file('a.mov', 10), file('b.mov', 20)], {
      kind: 'library',
      projectId: null,
    })
    const fresh = new UploadCenter({ base: '/a/', live: false })
    await fresh.refresh()
    vi.mocked(fetch).mockImplementation((url, init) => {
      if (String(url).endsWith('/claim')) return reply({ matches: [items.get(itemIds[0] as string), null] })
      return fakeFetch(String(url), init)
    })
    const changed = file('b.mov', 21)
    expect(await fresh.resumeWith(batchId, [file('a.mov', 10), changed])).toBe(1)
    expect(panelText(fresh)).toContain('b.mov')
    expect(patches.every((patch) => patch.id !== itemIds[1])).toBe(true)
    await fresh.cancel({ batchId, itemId: itemIds[1] as string })
    expect(panelText(fresh)).not.toContain('b.mov')
  })

  it('不给读：回 ok: false，退回重新选择', async () => {
    const handles = memoryHandles()
    const picked = file('a.mov', 10)
    const center = new UploadCenter({ base: '/a/', live: false, handles })
    const { batchId } = await center.submit([{ ...picked, root: fileHandle(picked, 'denied') }], {
      kind: 'library',
      projectId: null,
    })
    const fresh = new UploadCenter({ base: '/a/', live: false, handles })
    expect(await fresh.resumeSaved(batchId)).toEqual({ ok: false })
  })

  it('这一批传完就删掉存下的句柄', async () => {
    const handles = memoryHandles()
    const picked = file('a.mov', 10)
    const center = new UploadCenter({ base: '/a/', live: false, handles })
    const { batchId } = await center.submit([{ ...picked, root: fileHandle(picked, 'granted') }], {
      kind: 'library',
      projectId: null,
    })
    batches.delete(batchId)
    await center.refresh()
    await settle()
    expect(await handles.batches()).toEqual([])
    expect(center.snapshot().resumable).toEqual([])
  })
})

it('按原授权和选择一次取回本设备本会话的明细，不带进旧批、旁件或其他设备，不接手发送', async () => {
  const projectId = 'remote~peer_one~p'
  const center = new UploadCenter({ base: '/a/', live: false, remote: { projectId, check: async () => 'current' } })
  const selected = 'b'.repeat(32)
  const target = {
    kind: 'thread-selection',
    projectId: 'p',
    threadKey: 't',
    title: null,
    grantGeneration: 2,
    selectionIds: ['a'.repeat(32), selected],
  }
  const list = [
    summary('match', target),
    summary('other', { ...target, threadKey: 'other' }),
    summary('wrong', { ...target, projectId: 'other' }),
    summary('generation', { ...target, grantGeneration: 1 }),
    summary('same-id', { ...target, selectionIds: ['c'.repeat(32)] }),
    summary('legacy', { ...target, kind: 'thread', selectionIds: undefined }),
    { ...summary('device', target), deviceId: 'other' },
  ]
  const paths: string[] = []
  vi.mocked(fetch).mockImplementation(async (url, init) => {
    paths.push(String(url))
    expect(new Headers(init?.headers).get(UPLOAD_GRANT_HEADER)).toBe('2')
    if (String(url).endsWith('upload-batches')) return reply({ device: 'local', batches: list })
    const item = { name: 'same', state: 'done', batchId: 'match', projectId: 'p', assetId: 'asset' }
    return reply({
      items: [
        { ...item, id: 'a', ordinal: 0 },
        { ...item, id: 'b', ordinal: 1 },
        { ...item, id: 'other', ordinal: 1, batchId: 'wrong' },
      ],
      next: null,
    })
  })
  const current = vi.fn(() => true)
  await center.restoreSelections(2, ['t'], [selected], current)
  expect(paths).toEqual(['/a/api/upload-batches', '/a/api/upload-batches/match/items?cursor=0&limit=500'])
  expect(center.snapshot().batches.map((b) => b.id)).toEqual(['match'])
  expect(center.snapshot().items.match?.map((i) => i.id)).toEqual(['b'])
  expect(center.hasLocalWork()).toBe(false)
  expect(center.snapshot().loaded).toBe(false)
  await center.restoreSelections(2, ['t'], [], current)
  await center.restoreSelections(2, ['t'], [selected], () => false)
  expect(paths).toHaveLength(2)
  expect(patches).toEqual([])
})

it.each(['grant', 'list', 'details'])('恢复等待 %s 时旧授权关闭，停止后续请求且不写回', async (stage) => {
  const target = {
    kind: 'thread-selection',
    projectId: 'p',
    threadKey: 't',
    title: null,
    grantGeneration: 2,
    selectionIds: ['a'.repeat(32)],
  }
  let live = true
  const center = new UploadCenter({
    base: '/a/',
    live: false,
    remote: {
      projectId: 'remote~peer_one~p',
      check: async () => {
        if (stage === 'grant') live = false
        return 'current'
      },
    },
  })
  const calls = vi.mocked(fetch).mockImplementation(async (url) => {
    if (String(url).endsWith('upload-batches')) {
      if (stage === 'list') live = false
      return reply({ device: 'local', batches: [summary('b', target)] })
    }
    live = false
    return reply({
      items: [{ id: 'a', batchId: 'b', ordinal: 0, projectId: 'p', state: 'done', assetId: 'x' }],
      next: null,
    })
  })
  const restored = center.restoreSelections(2, ['t'], target.selectionIds, () => live)
  if (stage === 'grant') await expect(restored).rejects.toMatchObject({ name: 'AbortError' })
  else await restored
  expect(calls).toHaveBeenCalledTimes(stage === 'grant' ? 0 : stage === 'list' ? 1 : 2)
  expect(center.snapshot().batches).toEqual([])
  expect(center.snapshot().items).toEqual({})
})
