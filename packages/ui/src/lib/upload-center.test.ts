import type { UploadBatchSummary, UploadSession } from '@dfs/contracts'
import type { DesktopUploadState, DfsUploadsApi } from '@dfs/contracts/uploads'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { UploadCenter } from './upload-center'
import type { HandleStore } from './upload-handles'

const MB = 1024 * 1024

interface Item extends UploadSession {
  paused?: boolean
}

let items: Map<string, Item>
let batches: Map<string, UploadBatchSummary>
let patches: { id: string; offset: number; size: number; respond: () => void; fail: () => void }[]
let count = 0
let senders: Set<string>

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

  open(_method: string, url: string) {
    this.#url = url
  }

  setRequestHeader(name: string, value: string) {
    if (name === 'upload-offset') this.#offset = Number(value)
    if (name === 'x-dfs-upload-sender') senders.add(value)
  }

  abort() {
    this.onabort?.()
  }

  send(blob: Blob) {
    const id = this.#url.split('/').pop() as string
    patches.push({
      id,
      offset: this.#offset,
      size: blob.size,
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

async function settle() {
  for (let i = 0; i < 20; i += 1) await new Promise((resolve) => setTimeout(resolve, 0))
}

function file(name: string, size: number) {
  return { file: new File([new Uint8Array(size)], name), folderPath: null }
}

beforeEach(() => {
  items = new Map()
  batches = new Map()
  patches = []
  senders = new Set()
  vi.stubGlobal('fetch', vi.fn(fakeFetch))
  vi.stubGlobal('XMLHttpRequest', FakeXhr)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('上传引擎', () => {
  it('一台设备同时只传一个文件，按顺序传完', async () => {
    const center = new UploadCenter({ base: '/a/', live: false })
    const done: string[] = []
    center.onDone((item) => done.push(item.name))
    await center.submit([file('a.mov', 10), file('b.mov', 10)], { kind: 'library', projectId: null })
    await settle()
    expect(patches.map((patch) => patch.id)).toHaveLength(1)
    patches[0]?.respond()
    await settle()
    expect(patches).toHaveLength(2)
    patches[1]?.respond()
    await settle()
    expect(done).toEqual(['a.mov', 'b.mov'])
    expect(center.hasLocalWork()).toBe(false)
  })

  it('会话里的文件在当前一段传完后插到前面，素材库的再接着传', async () => {
    const center = new UploadCenter({ base: '/a/', live: false })
    await center.submit([file('big.mov', 9 * MB)], { kind: 'library', projectId: null })
    await settle()
    const big = patches[0]
    expect(big).toMatchObject({ offset: 0, size: 4 * MB })
    await center.submit([file('shot.png', 10)], { kind: 'thread', projectId: null, threadKey: 't1', title: null })
    await settle()
    expect(patches).toHaveLength(1)
    big?.respond()
    await settle()
    expect(patches[1]?.id).not.toBe(big?.id)
    patches[1]?.respond()
    await settle()
    expect(patches[2]).toMatchObject({ id: big?.id, offset: 4 * MB })
  })

  it('每段带上页面标识，快照里是服务端记的"设备#页面"，好认出是不是自己在送', async () => {
    const center = new UploadCenter({ base: '/a/', live: false, sender: 'tab1' })
    await center.refresh()
    expect(center.snapshot().sender).toBe('local#tab1')
    await center.submit([file('a.mov', 10)], { kind: 'library', projectId: null })
    await settle()
    expect([...senders]).toEqual(['tab1'])
  })

  it('别的设备暂停了：下一段收到 paused 就停，不再送这个文件', async () => {
    const center = new UploadCenter({ base: '/a/', live: false })
    const { itemIds } = await center.submit([file('big.mov', 9 * MB)], { kind: 'library', projectId: null })
    await settle()
    const item = items.get(itemIds[0] as string) as Item
    item.paused = true
    patches[0]?.respond()
    await settle()
    expect(patches).toHaveLength(1)
    expect(center.snapshot().local[item.id]?.phase).toBe('pending')
  })

  it('断网时等一会儿再试，从服务端记下的位置接着传', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const center = new UploadCenter({ base: '/a/', live: false })
      const { itemIds } = await center.submit([file('a.mov', 10)], { kind: 'library', projectId: null })
      await vi.advanceTimersByTimeAsync(0)
      patches[0]?.fail()
      await vi.advanceTimersByTimeAsync(0)
      const id = itemIds[0] as string
      expect(center.snapshot().local[id]?.phase).toBe('retrying')
      await vi.advanceTimersByTimeAsync(60_000)
      expect(patches).toHaveLength(2)
      expect(patches[1]).toMatchObject({ id, offset: 0 })
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('桌面程序里的上传', () => {
  function fakeDesktop() {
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
      },
      clearFinished: async () => {},
      state: async () => state,
      onState: (listener) => {
        push = listener
        return () => {}
      },
      onOpenPanel: () => () => {},
      reselect: async () => null,
    }
    return { api, acts, push: (next: DesktopUploadState) => push?.(next) }
  }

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
    expect(snapshot.batches[0]?.bytes.received).toBe(4)
    await center.pause({ batch: batchId })
    expect(desktop.acts).toEqual([['pause', { batch: batchId }]])
    desktop.push({ items: [] })
    expect(center.snapshot().local[itemIds[0] as string]).toBeUndefined()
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
    expect(fresh.snapshot().unmatched).toEqual({ [batchId]: [itemIds[1]] })
    expect(patches.every((patch) => patch.id !== itemIds[1])).toBe(true)
    await fresh.cancel({ item: itemIds[1] as string })
    expect(fresh.snapshot().unmatched).toEqual({})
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
