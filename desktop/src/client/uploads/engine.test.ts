import { createHash } from 'node:crypto'
import { appendFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { UploadSession } from '@dfs/contracts'
import { UPLOAD_FIRST_CHUNK } from '@dfs/contracts/uploads'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { type EngineHttp, UploadEngine, type UploadInput } from './engine.ts'
import { QueueStore } from './store.ts'

const dirs: string[] = []
function tempDir() {
  const dir = mkdtempSync(join(tmpdir(), 'dfs-upq-'))
  dirs.push(dir)
  return dir
}

afterEach(() => {
  vi.useRealTimers()
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

interface FakeItem {
  session: UploadSession
  bytes: Buffer
  sha256: string | null
}

function fakeServer(options: { known?: Set<string>; paused?: boolean; onPiece?: () => void } = {}) {
  const items = new Map<string, FakeItem>()
  const calls: string[] = []
  let next = 0
  let down = false
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
  const http: EngineHttp = {
    request: async (path, init = {}) => {
      const method = init.method ?? 'GET'
      calls.push(`${method} ${path}`)
      if (down) throw new TypeError('fetch failed')
      if (path === '/api/plugins/assets/open') return json({ ok: true })
      const base = '/plugins/assets/api/'
      const rest = path.slice(base.length)
      if (rest === 'upload-batches' && method === 'POST') {
        const body = JSON.parse(String(init.body)) as { items: { name: string; size: number }[] }
        const created = body.items.map((input) => {
          const id = `item-${++next}`
          const session = {
            id,
            batchId: 'batch-1',
            name: input.name,
            size: input.size,
            offset: 0,
            state: options.paused ? 'paused' : 'queued',
          } as UploadSession
          items.set(id, { session, bytes: Buffer.alloc(0), sha256: null })
          return session
        })
        return json({ ok: true, batch: { id: 'batch-1' }, items: created })
      }
      const cancel = /^upload-batches\/([^/]+)\/items\/([^/]+)$/.exec(rest)
      if (method === 'DELETE' && cancel) {
        const id = cancel[2] as string
        return json({ ok: true, cancelled: items.get(id)?.session.batchId === cancel[1] && items.delete(id) })
      }
      const batchAction = /^upload-batches\/[^/]+\/(pause|resume)$/.exec(rest)?.[1]
      if (batchAction) {
        for (const item of items.values()) {
          if (item.session.state !== 'done') {
            item.session = { ...item.session, state: batchAction === 'pause' ? 'paused' : 'queued' }
          }
        }
        return json({ ok: true })
      }
      const match = /^uploads\/([^/]+)(?:\/(\w+))?$/.exec(rest)
      const item = match ? items.get(decodeURIComponent(match[1] as string)) : undefined
      if (!item) return json({ session: null })
      const action = match?.[2]
      if (action === 'precheck') {
        const { sha256 } = JSON.parse(String(init.body)) as { sha256: string }
        item.sha256 = sha256
        if (options.known?.has(sha256)) {
          item.session = { ...item.session, state: 'done', offset: item.session.size, duplicate: true }
        }
        return json({ session: item.session })
      }
      if (action === 'restart') {
        item.bytes = Buffer.alloc(0)
        item.session = { ...item.session, offset: 0, state: 'queued' }
        return json({ ok: true })
      }
      if (action) return json({ ok: true })
      if (method === 'GET') return json({ session: item.session })
      if (method === 'PATCH') {
        const offset = Number((init.headers as Record<string, string>)['upload-offset'])
        if (offset !== item.session.offset) return json({ ok: false, reason: 'offset', session: item.session })
        const chunks: Buffer[] = []
        for await (const chunk of init.body as ReadableStream<Uint8Array>) {
          chunks.push(Buffer.from(chunk))
          options.onPiece?.()
        }
        item.bytes = Buffer.concat([item.bytes, ...chunks])
        const done = item.bytes.length >= item.session.size
        item.session = { ...item.session, offset: item.bytes.length, state: done ? 'done' : 'uploading' }
        return json({ ok: true, session: item.session })
      }
      return json({ ok: false }, 404)
    },
  }
  return {
    http,
    items,
    calls,
    setDown: (value: boolean) => {
      down = value
    },
  }
}

function makeEngine(server: ReturnType<typeof fakeServer>, dir: string) {
  const store = new QueueStore(join(dir, 'queue'))
  const engine = new UploadEngine({
    connectionId: 'conn-1',
    store,
    http: server.http,
    onChange: () => {},
    log: () => {},
  })
  return { engine, store }
}

function input(path: string, size: number): UploadInput {
  return { name: path.split('/').pop() as string, size, lastModified: 0, type: '', folderPath: null, path, spool: null }
}

const target = { kind: 'library', projectId: null } as const

const until = (check: () => boolean) => vi.waitUntil(check, { timeout: 3000, interval: 10 })

describe('桌面上传队列', () => {
  it.each([true, false])('桌面发送的目标保留选择，回执标识完整 %s 时按核对结果决定是否入队', async (complete) => {
    const dir = tempDir()
    const file = join(dir, 'a.wav')
    writeFileSync(file, 'hello')
    const server = fakeServer({ paused: true })
    const send = server.http.request
    const selection = {
      kind: 'thread-selection' as const,
      threadKey: 't',
      projectId: null,
      title: null,
      selectionIds: ['a'.repeat(32)],
    }
    server.http.request = async (path, init) => {
      const reply = await send(path, init)
      if (!path.endsWith('/upload-batches')) return reply
      expect(JSON.parse(String(init?.body)).target).toEqual(selection)
      const body = await reply.json()
      body.items[0].ordinal = 0
      body.batch.target = complete ? selection : { ...selection, selectionIds: undefined }
      return Response.json(body)
    }
    const { engine, store } = makeEngine(server, dir)
    try {
      const result = await engine.add([input(file, 5)], selection, [])
      if (complete) expect(result).toMatchObject({ ok: true, itemIds: ['item-1'] })
      else expect(result).toMatchObject({ ok: false, error: expect.stringContaining('重新选择') })
      expect(store.load('conn-1')).toHaveLength(complete ? 1 : 0)
      expect(server.calls.some((call) => call.startsWith('PATCH'))).toBe(false)
    } finally {
      engine.stop()
    }
  })

  it('单件取消只移除原批次的队列项，缺少批次不请求删除', async () => {
    const dir = tempDir()
    const file = join(dir, 'a.bin')
    writeFileSync(file, 'hello')
    const server = fakeServer({ paused: true })
    const { engine, store } = makeEngine(server, dir)
    await engine.add([input(file, 5)], target, [])
    expect(await engine.act('cancel', { item: 'item-1' })).toBe('unsupported')
    expect(await engine.act('cancel', { batchId: 'old', itemId: 'item-1' })).toBe('not-in-batch')
    expect(store.load('conn-1')).toHaveLength(1)
    expect(await engine.act('cancel', { batchId: 'batch-1', itemId: 'item-1' })).toBe('cancelled')
    expect(store.load('conn-1')).toHaveLength(0)
    expect(server.calls.filter((call) => call.startsWith('DELETE'))).toEqual([
      'DELETE /plugins/assets/api/upload-batches/old/items/item-1',
      'DELETE /plugins/assets/api/upload-batches/batch-1/items/item-1',
    ])
    engine.stop()
  })

  it('排队时按原批次取消，恢复发送后只上传保留的文件', async () => {
    const dir = tempDir()
    const file = join(dir, 'a.bin')
    writeFileSync(file, 'hello')
    const server = fakeServer()
    const { engine, store } = makeEngine(server, dir)
    engine.stop()
    try {
      const second = join(dir, 'b.bin')
      writeFileSync(second, 'world')
      await engine.add([input(file, 5), input(second, 5)], target, [])
      expect(await engine.act('cancel', { item: 'item-2' })).toBe('unsupported')
      expect(store.load('conn-1')).toHaveLength(2)
      expect(await engine.act('cancel', { batchId: 'batch-1', itemId: 'item-2' })).toBe('cancelled')
      expect(store.load('conn-1')).toMatchObject([{ itemId: 'item-1' }])
      engine.start()
      await until(() => !engine.sending && !engine.pending)
      expect(server.calls.filter((call) => call.startsWith('PATCH'))).toEqual([
        'PATCH /plugins/assets/api/uploads/item-1',
      ])
      expect(server.items.get('item-1')?.bytes.toString()).toBe('hello')
      expect(server.items.has('item-2')).toBe(false)
    } finally {
      engine.stop()
    }
  })

  it.each(['offline', 'no-receipt', 'refused'])('未收到取消确认时区分仅清本机和两端都没取消 %s', async (mode) => {
    const dir = tempDir()
    const file = join(dir, 'a.bin')
    writeFileSync(file, 'hello')
    const server = fakeServer({ paused: true })
    const { engine, store } = makeEngine(server, dir)
    try {
      await engine.add([input(file, 5)], target, [])
      if (mode === 'offline') server.setDown(true)
      else
        server.http.request = async () =>
          Response.json(mode === 'refused' ? { ok: false, cancelled: true } : { ok: true })
      const ref = { batchId: 'batch-1', itemId: 'item-1' }
      expect(await engine.act('cancel', ref)).toBe('local-only')
      expect(store.load('conn-1')).toEqual([])
      expect(server.items.has(ref.itemId)).toBe(true)
      expect(await engine.act('cancel', ref)).toBe('failed')
    } finally {
      engine.stop()
    }
  })

  it.each([
    { paused: true, path: false, batch: false },
    { paused: true, path: true, batch: true },
    { paused: false, path: true, batch: false },
    { paused: false, path: false, batch: true },
  ])('同编号换批后取消原批再重建，沿用新来源和已收字节 %o', async ({ paused, path, batch }) => {
    const dir = tempDir()
    const server = fakeServer({ paused })
    const { engine, store } = makeEngine(server, dir)
    const offset = 4 * 1024 * 1024
    const data = Buffer.alloc(offset + 13, 7)
    mkdirSync(store.spoolDir, { recursive: true })
    const source = (name: string) => {
      const file = path ? join(dir, name) : store.spoolPath(name)
      writeFileSync(file, data)
      return { ...input('same.bin', data.length), path: path ? file : null, spool: path ? null : name }
    }
    const send = server.http.request
    const offsets: number[] = []
    let registered = false
    let oldRequest: AbortSignal | null = null
    server.http.request = async (url, init) => {
      if (url.endsWith('/upload-batches') && registered) {
        const item = server.items.get('item-1') as FakeItem
        item.bytes = data.subarray(0, offset)
        item.session = { ...item.session, offset, state: 'uploading', batchId: 'batch-2' }
        return Response.json({ ok: true, batch: { id: 'batch-2' }, items: [item.session] })
      }
      if (init?.method === 'PATCH') {
        if (!registered) {
          oldRequest = init.signal as AbortSignal
          return new Promise((_resolve, reject) => {
            init.signal?.addEventListener('abort', () => reject(new DOMException('', 'AbortError')))
          })
        }
        offsets.push(Number(new Headers(init.headers).get('upload-offset')))
      }
      return send(url, init)
    }
    try {
      await engine.add([source('first')], target, [])
      if (!paused) await until(() => oldRequest !== null)
      registered = true
      await engine.add([source('second')], target, [])
      engine.stop()
      await until(() => !engine.sending)
      if (path) rmSync(join(dir, 'first'))
      expect(engine.state()).toMatchObject([{ batchId: 'batch-2', id: 'item-1' }])
      await engine.act('cancel', batch ? { batch: 'batch-1' } : { batchId: 'batch-1', itemId: 'item-1' })
      expect(store.load('conn-1')).toMatchObject([{ batchId: 'batch-2', state: 'queued' }])
      expect(readdirSync(store.spoolDir)).toEqual(path ? [] : ['second'])
      const restarted = makeEngine(server, dir).engine
      try {
        restarted.start()
        await until(() => !restarted.sending && !restarted.pending)
        expect(server.items.get('item-1')?.bytes.equals(data)).toBe(true)
        expect(offsets).toEqual([offset])
        expect(store.load('conn-1')).toEqual([])
        expect(readdirSync(store.spoolDir)).toEqual([])
      } finally {
        restarted.stop()
      }
    } finally {
      engine.stop()
    }
  })

  it('登记迟回时释放下一批，不自动重复建批或接手迟到的回执', async () => {
    const dir = tempDir()
    const file = join(dir, 'a.wav')
    writeFileSync(file, 'abc')
    const server = fakeServer()
    const send = server.http.request
    let late: (() => void) | undefined
    server.http.request = async (path, init) => {
      const response = await send(path, init)
      if (late || !path.endsWith('/upload-batches')) return response
      return new Promise((resolve) => {
        late = () => resolve(response)
      })
    }
    const { engine } = makeEngine(server, dir)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const first = expect(engine.add([input(file, 3)], target, [])).rejects.toThrow('没有进展')
      const next = engine.add([input(file, 3)], target, [])
      await until(() => !!late)
      await vi.advanceTimersByTimeAsync(30_000)
      await first
      expect(await next).toMatchObject({ itemIds: ['item-2'] })
      late?.()
      await until(() => !engine.sending && !engine.pending)
      expect(server.items.size).toBe(2)
      expect(server.items.get('item-1')?.bytes.length).toBe(0)
      expect(server.items.get('item-2')?.bytes.toString()).toBe('abc')
    } finally {
      engine.stop()
    }
  })

  it.each([0, 17])('分段已收，回执正文停住，先送下一件再按原编号补齐剩余 %i 字节', async (remaining) => {
    const dir = tempDir()
    const file = join(dir, 'a.mp3')
    const data = Buffer.alloc(UPLOAD_FIRST_CHUNK + remaining, 7)
    writeFileSync(file, data)
    const server = fakeServer()
    const send = server.http.request
    const offsets: number[] = []
    const stalled: AbortSignal[] = []
    server.http.request = async (path, init) => {
      const response = await send(path, init)
      if (init?.method !== 'PATCH' || !path.endsWith('/item-1')) return response
      offsets.push(Number(new Headers(init.headers).get('upload-offset')))
      if (offsets.length > 1) return response
      stalled.push(init.signal as AbortSignal)
      return new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(new TextEncoder().encode('{'))
            init.signal?.addEventListener('abort', () => controller.error(init.signal?.reason))
          },
        }),
      )
    }
    const { engine, store } = makeEngine(server, dir)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      await engine.add([input(file, data.length), input(file, data.length)], target, [])
      await until(() => stalled.length > 0)
      await vi.advanceTimersByTimeAsync(30_000)
      expect(stalled[0]?.aborted).toBe(true)
      await until(() => !engine.sending && engine.pending === 1)
      expect(store.load('conn-1')).toMatchObject([{ itemId: 'item-1', state: 'queued' }])
      expect(server.items.get('item-2')?.bytes.equals(data)).toBe(true)
      await vi.advanceTimersByTimeAsync(1000)
      await until(() => !engine.sending && !engine.pending)
      expect(server.calls.filter((call) => call.endsWith('/item-1/precheck'))).toHaveLength(2)
      expect(offsets).toEqual(remaining ? [0, UPLOAD_FIRST_CHUNK] : [0])
      expect(server.items.get('item-1')?.bytes.equals(data)).toBe(true)
      expect(store.load('conn-1')).toEqual([])
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      engine.stop()
    }
  })

  it('一段传超过 30 秒仍有进展，不重发，传完从队列里去掉、队列文件删掉', async () => {
    const dir = tempDir()
    const file = join(dir, 'a.bin')
    const data = Buffer.alloc(1024 * 1024, 7)
    writeFileSync(file, data)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const server = fakeServer({ onPiece: () => vi.advanceTimersByTime(10_000) })
    const { engine, store } = makeEngine(server, dir)
    const reply = await engine.add([input(file, data.length)], target, [])
    expect(reply).toMatchObject({ ok: true, batchId: 'batch-1', pageIndexes: [] })
    await until(() => engine.state().length === 0)
    const item = [...server.items.values()][0] as FakeItem
    expect(item.bytes.equals(data)).toBe(true)
    expect(item.sha256).toBe(createHash('sha256').update(data).digest('hex'))
    expect(server.calls.filter((call) => call.startsWith('PATCH'))).toHaveLength(1)
    expect(store.load('conn-1')).toEqual([])
    engine.stop()
  })

  it('素材库里已有相同内容：预报哈希后不再传字节', async () => {
    const dir = tempDir()
    const file = join(dir, 'same.bin')
    const data = Buffer.from('same content')
    writeFileSync(file, data)
    const server = fakeServer({ known: new Set([createHash('sha256').update(data).digest('hex')]) })
    const { engine } = makeEngine(server, dir)
    await engine.add([input(file, data.length)], target, [])
    await until(() => engine.state().length === 0)
    expect(server.calls.some((call) => call.startsWith('PATCH'))).toBe(false)
  })

  it('没有本机路径的文件交回页面传', async () => {
    const dir = tempDir()
    const server = fakeServer({ paused: true })
    const { engine } = makeEngine(server, dir)
    const reply = await engine.add(
      [{ name: 'x.bin', size: 5, lastModified: 0, type: '', folderPath: null, path: null, spool: null }],
      target,
      [0],
    )
    expect(reply).toMatchObject({ ok: true, pageIndexes: [0] })
    expect(engine.state()).toEqual([])
  })

  it('文件在传之前被删：标成失败，给出重新选择和移除', async () => {
    const dir = tempDir()
    const file = join(dir, 'gone.bin')
    writeFileSync(file, 'hello')
    const server = fakeServer({ paused: true })
    const { engine } = makeEngine(server, dir)
    await engine.add([input(file, 5)], target, [])
    rmSync(file)
    await engine.act('resume', { batch: 'batch-1' })
    await until(() => engine.state()[0]?.phase === 'failed')
    expect(engine.state()[0]).toMatchObject({ problem: 'missing', fixes: ['reselect', 'remove'] })
    const other = join(dir, 'other.bin')
    writeFileSync(other, 'world')
    expect(await engine.reselect(engine.state()[0]?.id as string, other)).toBe('mismatch')
    const back = join(dir, 'back.bin')
    writeFileSync(back, 'hello')
    expect(await engine.reselect(engine.state()[0]?.id as string, back)).toBe('matched')
    await until(() => engine.state().length === 0)
    expect(([...server.items.values()][0] as FakeItem).bytes.toString()).toBe('hello')
  })

  it('文件在传之前被改：标成失败，从头重传后传的是新内容', async () => {
    const dir = tempDir()
    const file = join(dir, 'edit.bin')
    writeFileSync(file, 'first')
    const server = fakeServer({ paused: true })
    const { engine } = makeEngine(server, dir)
    await engine.add([input(file, 5)], target, [])
    appendFileSync(file, ' and more')
    await engine.act('resume', { batch: 'batch-1' })
    await until(() => engine.state()[0]?.phase === 'failed')
    expect(engine.state()[0]).toMatchObject({ problem: 'changed', fixes: ['restart', 'remove'] })
    const item = [...server.items.values()][0] as FakeItem
    item.session = { ...item.session, size: 14 }
    await engine.act('restart', { item: item.session.id })
    await until(() => engine.state().length === 0)
    expect(item.bytes.toString()).toBe('first and more')
  })

  it('连不上主机时等着重试，不算失败；重开程序从队列文件接着传', async () => {
    const dir = tempDir()
    const file = join(dir, 'later.bin')
    writeFileSync(file, 'resume me')
    const server = fakeServer()
    const first = makeEngine(server, dir)
    first.engine.stop()
    await first.engine.add([input(file, 9)], target, [])
    expect(first.store.load('conn-1')).toHaveLength(1)
    server.setDown(true)
    const second = makeEngine(server, dir)
    second.engine.start()
    await until(() => second.engine.state()[0]?.phase === 'retrying')
    expect(second.engine.state()[0]?.problem).toBe('offline')
    server.setDown(false)
    second.engine.wake()
    await until(() => second.engine.state().length === 0)
    expect(([...server.items.values()][0] as FakeItem).bytes.toString()).toBe('resume me')
    second.engine.stop()
  })

  it('多项积压时离线重开，恢复网络后整批自动继续，预先算过的哈希也要核对', async () => {
    const dir = tempDir()
    const file = join(dir, 'offline.wav')
    writeFileSync(file, 'same')
    const hash = createHash('sha256').update('same').digest('hex')
    const server = fakeServer({ known: new Set([hash]) })
    const first = makeEngine(server, dir)
    first.engine.stop()
    await first.engine.add([input(file, 4), input(file, 4), input(file, 4)], target, [])
    const entries = first.store.load('conn-1')
    first.store.save(
      'conn-1',
      entries.map((e, i) => (i === 1 ? { ...e, sha256: hash } : e)),
    )
    server.setDown(true)
    const { engine } = makeEngine(server, dir)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      engine.start()
      await until(() => engine.state().some((e) => e.problem === 'offline'))
      expect(engine.pending).toBe(3)
      server.setDown(false)
      await vi.advanceTimersByTimeAsync(1000)
      await until(() => engine.pending === 0)
      expect(server.calls.some((call) => call.startsWith('PATCH'))).toBe(false)
      for (const item of server.items.values()) expect(item.sha256).toBe(hash)
    } finally {
      engine.stop()
    }
  })

  it('接收端重启后素材插件还没运行，后台重新打开插件，完成同一条上传', async () => {
    const dir = tempDir()
    const file = join(dir, 'resume.wav')
    writeFileSync(file, 'recording')
    const server = fakeServer()
    const first = makeEngine(server, dir)
    first.engine.stop()
    await first.engine.add([input(file, 9)], target, [])
    const send = server.http.request
    let opened = false
    server.http.request = async (path, init) => {
      if (path === '/api/plugins/assets/open') opened = true
      return opened ? send(path, init) : new Response(null, { status: 503 })
    }
    const { engine } = makeEngine(server, dir)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      engine.start()
      await until(() => engine.state()[0]?.phase === 'retrying')
      await vi.advanceTimersByTimeAsync(1000)
      await until(() => engine.pending === 0)
      expect([...server.items.values()].map((item) => item.bytes.toString())).toEqual(['recording'])
      expect(server.calls.filter((s) => s.startsWith('PATCH'))).toHaveLength(1)
    } finally {
      engine.stop()
    }
  })
})
