import { createHash } from 'node:crypto'
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { UploadSession } from '@dfs/contracts'
import { afterEach, describe, expect, it } from 'vitest'
import { type EngineHttp, UploadEngine, type UploadInput } from './engine.ts'
import { QueueStore } from './store.ts'

const dirs: string[] = []
function tempDir() {
  const dir = mkdtempSync(join(tmpdir(), 'dfs-upq-'))
  dirs.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

interface FakeItem {
  session: UploadSession
  bytes: Buffer
  sha256: string | null
}

function fakeServer(options: { known?: Set<string>; paused?: boolean } = {}) {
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
          item.session = { ...item.session, state: 'done', duplicate: true }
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
        for await (const chunk of init.body as ReadableStream<Uint8Array>) chunks.push(Buffer.from(chunk))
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
  let changes = 0
  const engine = new UploadEngine({
    connectionId: 'conn-1',
    store,
    http: server.http,
    onChange: () => {
      changes += 1
    },
    log: () => {},
  })
  return { engine, store, changes: () => changes }
}

function input(path: string, size: number): UploadInput {
  return { name: path.split('/').pop() as string, size, lastModified: 0, type: '', folderPath: null, path, spool: null }
}

const target = { kind: 'library', projectId: null } as const

async function until(check: () => boolean, ms = 3000) {
  const end = Date.now() + ms
  while (!check()) {
    if (Date.now() > end) throw new Error('timed out')
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
}

describe('桌面上传队列', () => {
  it('本机文件整个传上去，传完从队列里去掉、队列文件删掉', async () => {
    const dir = tempDir()
    const file = join(dir, 'a.bin')
    const data = Buffer.alloc(300_000, 7)
    writeFileSync(file, data)
    const server = fakeServer()
    const { engine, store } = makeEngine(server, dir)
    const reply = await engine.add([input(file, data.length)], target, [])
    expect(reply).toMatchObject({ ok: true, batchId: 'batch-1', pageIndexes: [] })
    await until(() => engine.state().length === 0)
    const item = [...server.items.values()][0] as FakeItem
    expect(item.bytes.equals(data)).toBe(true)
    expect(item.sha256).toBe(createHash('sha256').update(data).digest('hex'))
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
    server.setDown(false)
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
})
