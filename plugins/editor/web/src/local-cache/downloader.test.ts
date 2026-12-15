import 'fake-indexeddb/auto'
import {
  getLocalCacheFile,
  LOCAL_CACHE_CHUNK_BYTES,
  type LocalCacheFile,
  localCacheRangeStream,
  openLocalCache,
  putLocalCacheFile,
} from '@dfs/contracts/local-cache'
import { IDBFactory } from 'fake-indexeddb'
import { describe, expect, it, vi } from 'vitest'
import { LOCAL_CACHE_DOWNLOAD_HEADER } from '../../../shared/local-cache'
import { type CacheTarget, distanceToSpans, LocalCacheDownloader, OVER_LIMIT } from './downloader'

const C = LOCAL_CACHE_CHUNK_BYTES
const MB = 1024 * 1024
const DAY = 24 * 60 * 60 * 1000
const owner = { plugin: 'editor', project: 'p1' }
const big = { maxBytes: 1024 * MB, maxAgeMs: 30 * DAY }

interface ServedFile {
  bytes: Uint8Array
  etag: string
  pending?: boolean
}

interface Seen {
  method: string
  path: string
  range: string | null
  ifRange: string | null
  priority: unknown
  marked: boolean
}

function bytes(length: number, seed: number) {
  const out = new Uint8Array(length)
  for (let index = 0; index < length; index++) out[index] = (index * 31 + seed) % 253
  return out
}

function fakeServer(files: Record<string, ServedFile>) {
  const seen: Seen[] = []
  let failAfter = Number.POSITIVE_INFINITY
  const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    const path = decodeURIComponent(url.pathname.replace(/^\/static\//, ''))
    const headers = new Headers(init?.headers)
    const method = init?.method ?? 'GET'
    seen.push({
      method,
      path,
      range: headers.get('Range'),
      ifRange: headers.get('If-Range'),
      priority: (init as { priority?: unknown } | undefined)?.priority,
      marked: headers.has(LOCAL_CACHE_DOWNLOAD_HEADER),
    })
    if (seen.length > failAfter) throw new TypeError('network down')
    const file = files[path]
    if (!file) return new Response(null, { status: 404 })
    const size = file.bytes.length
    const compressed: Record<string, string> = file.pending ? { 'X-Editor-Compressed': 'pending' } : {}
    if (method === 'HEAD') {
      return new Response(null, {
        status: 200,
        headers: { ETag: file.etag, 'Content-Length': String(size), ...compressed },
      })
    }
    const range = /^bytes=(\d+)-(\d+)$/.exec(headers.get('Range') ?? '')
    const ifRange = headers.get('If-Range')
    if (!range || (ifRange && ifRange !== file.etag)) {
      return new Response(file.bytes.slice(), { status: 200, headers: { ETag: file.etag, ...compressed } })
    }
    const start = Number(range[1])
    const end = Math.min(Number(range[2]), size - 1)
    return new Response(file.bytes.slice(start, end + 1), {
      status: 206,
      headers: {
        ETag: file.etag,
        'Content-Type': 'video/mp4',
        'Content-Range': `bytes ${start}-${end}/${size}`,
        ...compressed,
      },
    })
  })
  return {
    files,
    seen,
    fetcher: fetcher as unknown as typeof fetch,
    failAfter: (count: number) => {
      failAfter = count
    },
    check: async (paths: string[]) =>
      Object.fromEntries(paths.map((path) => [path, files[decodeURIComponent(path)]?.etag ?? null])),
  }
}

async function freshDb() {
  const db = await openLocalCache(new IDBFactory())
  if (!db) throw new Error('no db')
  return db
}

function makeDownloader(
  db: IDBDatabase,
  server: ReturnType<typeof fakeServer>,
  options: { versions?: Map<string, string>; limits?: typeof big; now?: () => number; scope?: string } = {},
) {
  const versions = options.versions ?? new Map<string, string>()
  return new LocalCacheDownloader({
    db,
    owner,
    scope: options.scope,
    urlOf: (path) => {
      const version = versions.get(path)
      return `http://h/static/${path}${version ? `?v=${version}` : ''}`
    },
    check: server.check,
    fetch: server.fetcher,
    limits: options.limits ?? big,
    now: options.now,
    retryMs: 60_000,
  })
}

async function settle(downloader: LocalCacheDownloader, stored: number) {
  await vi.waitFor(
    () => {
      const snapshot = downloader.getSnapshot()
      expect(snapshot.stored).toBe(stored)
      expect(snapshot.downloading).toBeNull()
    },
    { timeout: 5000, interval: 5 },
  )
}

async function storedBytes(db: IDBDatabase, file: LocalCacheFile) {
  return new Uint8Array(
    await new Response(localCacheRangeStream(db, file, 0, (file.size ?? file.received) - 1)).arrayBuffer(),
  )
}

async function expectStored(db: IDBDatabase, file: LocalCacheFile | null | undefined, expected: Uint8Array) {
  if (!file) throw new Error('没存下这个文件')
  const actual = Buffer.from(await storedBytes(db, file))
  if (actual.equals(Buffer.from(expected))) return
  const at = actual.findIndex((value, index) => value !== expected[index])
  throw new Error(
    `存下的 ${actual.length} 字节和源文件 ${expected.length} 字节不同，第一个不同在第 ${at < 0 ? Math.min(actual.length, expected.length) : at} 字节`,
  )
}

function record(overrides: Partial<LocalCacheFile>): LocalCacheFile {
  return {
    key: '/static/x',
    id: 'x',
    plugin: 'editor',
    project: 'p1',
    path: 'x',
    kind: 'static',
    version: null,
    etag: '"x"',
    contentType: 'video/mp4',
    headers: {},
    size: 10,
    received: 10,
    complete: true,
    lastUsed: Date.now(),
    storedAt: Date.now(),
    ...overrides,
  }
}

const span = (from: number, to: number) => ({ from, to })

describe('distanceToSpans', () => {
  it('在片段里是 0，在外面是到最近一头的帧数', () => {
    expect(distanceToSpans([span(10, 20)], 15)).toBe(0)
    expect(distanceToSpans([span(10, 20)], 5)).toBe(5)
    expect(distanceToSpans([span(10, 20)], 25)).toBe(6)
    expect(distanceToSpans([span(0, 5), span(40, 50)], 30)).toBe(10)
    expect(distanceToSpans([], 0)).toBe(Number.POSITIVE_INFINITY)
  })
})

describe('LocalCacheDownloader', () => {
  it('让路时只记目标，不取大小也不下载；重载中断下载后接着存', async () => {
    const db = await freshDb()
    const server = fakeServer({
      'a.mp4': { bytes: bytes(2 * C, 2), etag: '"a"' },
      'b.png': { bytes: bytes(12, 1), etag: '"b"' },
    })
    const fetcher = server.fetcher
    let interrupted = false
    server.fetcher = async (url, init) => {
      if (!interrupted && new Headers(init?.headers).get('Range')?.startsWith(`bytes=${C}-`)) {
        interrupted = true
        return new Promise((_, reject) => init?.signal?.addEventListener('abort', () => reject(init.signal?.reason)))
      }
      return fetcher(url, init)
    }
    const downloader = makeDownloader(db, server)
    downloader.setPaused(true)
    await downloader.prepare()
    downloader.setLengths(() => 300)
    downloader.setTargets([{ path: 'a.mp4', spans: [span(0, 30)], seconds: 1 }], () => 0)
    await downloader.want('b.png')
    expect(server.seen).toEqual([])
    downloader.setPaused(false)
    await vi.waitFor(() => expect(interrupted).toBe(true))
    downloader.setPaused(true)
    expect(downloader.getSnapshot()).toMatchObject({ downloading: null, stored: 0, total: 2 })
    await downloader.want('b.png')
    expect(server.seen.map((entry) => entry.method)).toEqual(['HEAD', 'GET'])
    downloader.setPaused(false)
    await settle(downloader, 2)
    expect(server.seen[2]?.range).toBe(`bytes=${C}-${2 * C - 1}`)
    downloader.dispose()
  })

  it('先存离播放头最近的，一次一个，按 1 MiB 的 Range 低优先级取', async () => {
    const db = await freshDb()
    const near = bytes(2 * C + 300, 1)
    const server = fakeServer({
      'near.mp4': { bytes: near, etag: '"n1"' },
      'far.mp4': { bytes: bytes(10, 2), etag: '"f1"' },
    })
    const downloader = makeDownloader(db, server)
    await downloader.prepare()
    const targets: CacheTarget[] = [
      { path: 'far.mp4', spans: [span(100, 200)] },
      { path: 'near.mp4', spans: [span(0, 50)] },
    ]
    downloader.setTargets(targets, () => 10)
    await settle(downloader, 2)

    expect(server.seen.map((entry) => [entry.path, entry.range])).toEqual([
      ['near.mp4', `bytes=0-${C - 1}`],
      ['near.mp4', `bytes=${C}-${2 * C - 1}`],
      ['near.mp4', `bytes=${2 * C}-${near.length - 1}`],
      ['far.mp4', `bytes=0-${C - 1}`],
    ])
    expect(server.seen.every((entry) => entry.priority === 'low' && entry.marked)).toBe(true)
    expect(server.seen.slice(1, 3).map((entry) => entry.ifRange)).toEqual(['"n1"', '"n1"'])
    const file = await getLocalCacheFile(db, '/static/near.mp4')
    expect(file).toMatchObject({ complete: true, size: near.length, received: near.length, etag: '"n1"' })
    await expectStored(db, file, near)
    expect(downloader.getSnapshot()).toMatchObject({ stored: 2, total: 2, bytes: near.length + 10, problem: null })
  })

  it('页面关了以后再打开，从存到的地方接着取', async () => {
    const db = await freshDb()
    const source = bytes(3 * C, 7)
    const server = fakeServer({ 'a.mp4': { bytes: source, etag: '"a1"' } })
    server.failAfter(1)
    const first = makeDownloader(db, server)
    await first.prepare()
    first.setTargets([{ path: 'a.mp4', spans: [] }], () => 0)
    await vi.waitFor(() => expect(server.seen).toHaveLength(2))
    await vi.waitFor(() => expect(first.getSnapshot().downloading).toBeNull())
    first.dispose()
    expect(await getLocalCacheFile(db, '/static/a.mp4')).toMatchObject({ received: C, complete: false })

    const resumed = fakeServer({ 'a.mp4': { bytes: source, etag: '"a1"' } })
    const second = makeDownloader(db, resumed)
    await second.prepare()
    second.setTargets([{ path: 'a.mp4', spans: [] }], () => 0)
    await settle(second, 1)
    expect(resumed.seen.map((entry) => entry.range)).toEqual([`bytes=${C}-${2 * C - 1}`, `bytes=${2 * C}-${3 * C - 1}`])
    expect(resumed.seen[0]?.ifRange).toBe('"a1"')
    const file = await getLocalCacheFile(db, '/static/a.mp4')
    await expectStored(db, file, source)
  })

  it('两次之间文件变了就从头取', async () => {
    const db = await freshDb()
    const source = bytes(2 * C, 3)
    await putLocalCacheFile(
      db,
      record({
        key: '/static/a.mp4',
        id: 'old',
        path: 'a.mp4',
        etag: '"a1"',
        size: 2 * C,
        received: C,
        complete: false,
      }),
    )
    const server = fakeServer({ 'a.mp4': { bytes: source, etag: '"a2"' } })
    const downloader = makeDownloader(db, server)
    await downloader.prepare()
    downloader.setTargets([{ path: 'a.mp4', spans: [] }], () => 0)
    await settle(downloader, 1)
    expect(server.seen[0]?.range).toBe(`bytes=0-${C - 1}`)
    const file = await getLocalCacheFile(db, '/static/a.mp4')
    expect(file?.etag).toBe('"a2"')
    await expectStored(db, file, source)
  })

  it('打开时删掉和服务端对不上的，对得上的去掉上一次的版本号', async () => {
    const db = await freshDb()
    await putLocalCacheFile(db, record({ key: '/static/a.mp4', id: 'a', path: 'a.mp4', etag: '"a1"', version: '3' }))
    await putLocalCacheFile(db, record({ key: '/static/b.mp4', id: 'b', path: 'b.mp4', etag: '"b-old"' }))
    await putLocalCacheFile(
      db,
      record({ key: '/api/waveform?path=a.mp4', id: 'wa', path: 'a.mp4', kind: 'derived', version: '3' }),
    )
    await putLocalCacheFile(db, record({ key: '/api/waveform?path=b.mp4', id: 'wb', path: 'b.mp4', kind: 'derived' }))
    await putLocalCacheFile(db, record({ key: '/api/waveform?path=c.mp4', id: 'wc', path: 'c.mp4', kind: 'derived' }))
    const server = fakeServer({
      'a.mp4': { bytes: bytes(10, 1), etag: '"a1"' },
      'b.mp4': { bytes: bytes(10, 1), etag: '"b-new"' },
    })
    const downloader = makeDownloader(db, server)
    await downloader.prepare()
    expect(await getLocalCacheFile(db, '/static/a.mp4')).toMatchObject({ version: null, complete: true })
    expect(await getLocalCacheFile(db, '/api/waveform?path=a.mp4')).toMatchObject({ version: null })
    expect(await getLocalCacheFile(db, '/static/b.mp4')).toBeNull()
    expect(await getLocalCacheFile(db, '/api/waveform?path=b.mp4')).toBeNull()
    expect(await getLocalCacheFile(db, '/api/waveform?path=c.mp4')).toBeNull()
    downloader.setTargets([{ path: 'a.mp4', spans: [] }], () => 0)
    expect(downloader.getSnapshot()).toMatchObject({ stored: 1, total: 1 })
  })

  it('只核对、只删自己那份项目的文件，同一个项目里别的项目存的不动', async () => {
    const db = await freshDb()
    await putLocalCacheFile(db, record({ key: '/static/a.mp4', id: 'a', path: 'a.mp4', etag: '"a-old"' }))
    await putLocalCacheFile(db, record({ key: '/h/hf/static/a.mp4', id: 'h', path: 'a.mp4', etag: '"other"' }))
    const server = fakeServer({ 'a.mp4': { bytes: bytes(10, 1), etag: '"a-new"' } })
    const downloader = makeDownloader(db, server, { scope: '/static/' })
    await downloader.prepare()
    expect(await getLocalCacheFile(db, '/static/a.mp4')).toBeNull()
    expect(await getLocalCacheFile(db, '/h/hf/static/a.mp4')).toMatchObject({ etag: '"other"' })
    await downloader.recheckPaths(['a.mp4'])
    expect(await getLocalCacheFile(db, '/h/hf/static/a.mp4')).toMatchObject({ etag: '"other"' })
  })

  it('打开时对得上的记成页面现在用的版本号：换过压缩版的文件刷新后照样从本地读，不重新取', async () => {
    const db = await freshDb()
    await putLocalCacheFile(db, record({ key: '/static/a.mp4', id: 'a', path: 'a.mp4', etag: '"c1"', version: '3' }))
    await putLocalCacheFile(
      db,
      record({ key: '/api/waveform?path=a.mp4', id: 'wa', path: 'a.mp4', kind: 'derived', version: '3' }),
    )
    const server = fakeServer({ 'a.mp4': { bytes: bytes(10, 1), etag: '"c1"' } })
    const downloader = makeDownloader(db, server, { versions: new Map([['a.mp4', '7']]) })
    await downloader.prepare()
    expect(await getLocalCacheFile(db, '/static/a.mp4')).toMatchObject({ version: '7', complete: true })
    expect(await getLocalCacheFile(db, '/api/waveform?path=a.mp4')).toMatchObject({ version: '7' })
    downloader.setTargets([{ path: 'a.mp4', spans: [] }], () => 0)
    await settle(downloader, 1)
    expect(server.seen).toEqual([])
  })

  it('素材换了：按新版本重新存，旧的块删掉', async () => {
    const db = await freshDb()
    const server = fakeServer({ 'a.mp4': { bytes: bytes(C + 5, 1), etag: '"a1"' } })
    const versions = new Map<string, string>()
    const downloader = makeDownloader(db, server, { versions })
    await downloader.prepare()
    downloader.setTargets([{ path: 'a.mp4', spans: [] }], () => 0)
    await settle(downloader, 1)
    const old = await getLocalCacheFile(db, '/static/a.mp4')

    const replaced = bytes(20, 9)
    server.files['a.mp4'] = { bytes: replaced, etag: '"a2"' }
    versions.set('a.mp4', '1')
    await downloader.recheckPaths(['a.mp4'])
    await settle(downloader, 1)
    const file = await getLocalCacheFile(db, '/static/a.mp4')
    expect(file).toMatchObject({ version: '1', etag: '"a2"', size: 20, complete: true })
    await expectStored(db, file, replaced)
    if (!old) throw new Error('missing old file')
    await expect(storedBytes(db, old)).rejects.toThrow()
  })

  it('素材没变（只是服务端又推了一次）：留着，换成新的版本号，不重新取', async () => {
    const db = await freshDb()
    const server = fakeServer({ 'a.mp4': { bytes: bytes(C + 5, 1), etag: '"a1"' } })
    const versions = new Map<string, string>()
    const downloader = makeDownloader(db, server, { versions })
    await downloader.prepare()
    downloader.setTargets([{ path: 'a.mp4', spans: [] }], () => 0)
    await settle(downloader, 1)
    await putLocalCacheFile(
      db,
      record({ key: '/api/waveform?path=a.mp4', id: 'w', path: 'a.mp4', kind: 'derived', version: null }),
    )
    const requests = server.seen.length

    versions.set('a.mp4', '4')
    await downloader.recheckPaths(['a.mp4'])
    await settle(downloader, 1)
    expect(server.seen).toHaveLength(requests)
    expect(await getLocalCacheFile(db, '/static/a.mp4')).toMatchObject({ version: '4', etag: '"a1"', complete: true })
    expect(await getLocalCacheFile(db, '/api/waveform?path=a.mp4')).toMatchObject({ version: '4' })
  })

  it('超过上限先删最久没用的，当前合成用到的不删', async () => {
    const db = await freshDb()
    await putLocalCacheFile(
      db,
      record({ key: '/other/old', id: 'o1', project: 'p2', size: MB, received: MB, lastUsed: 1 }),
    )
    await putLocalCacheFile(
      db,
      record({ key: '/other/newer', id: 'o2', project: 'p2', size: MB, received: MB, lastUsed: 2 }),
    )
    await putLocalCacheFile(
      db,
      record({ key: '/static/kept.mp4', id: 'k', path: 'kept.mp4', etag: '"k"', size: MB, received: MB, lastUsed: 0 }),
    )
    const server = fakeServer({
      'kept.mp4': { bytes: bytes(MB, 1), etag: '"k"' },
      'cur.mp4': { bytes: bytes(MB, 2), etag: '"c"' },
    })
    const limits = { maxBytes: 3 * MB, maxAgeMs: 365 * DAY }
    const downloader = makeDownloader(db, server, { limits, now: () => 10 })
    await downloader.prepare()
    downloader.setTargets(
      [
        { path: 'kept.mp4', spans: [] },
        { path: 'cur.mp4', spans: [] },
      ],
      () => 0,
    )
    await settle(downloader, 2)
    expect(await getLocalCacheFile(db, '/other/old')).toBeNull()
    expect(await getLocalCacheFile(db, '/other/newer')).not.toBeNull()
    expect(await getLocalCacheFile(db, '/static/kept.mp4')).not.toBeNull()
    expect(downloader.getSnapshot()).toMatchObject({ bytes: 3 * MB, problem: null })
  })

  it('时间线还没扫完时不删这个项目的文件，扫完再按当前合成删', async () => {
    const db = await freshDb()
    await putLocalCacheFile(
      db,
      record({
        key: '/static/later.mp4',
        id: 'l',
        path: 'later.mp4',
        etag: '"l"',
        size: MB,
        received: MB,
        lastUsed: 1,
      }),
    )
    await putLocalCacheFile(
      db,
      record({ key: '/static/gone.mp4', id: 'g', path: 'gone.mp4', etag: '"g"', size: MB, received: MB, lastUsed: 2 }),
    )
    const server = fakeServer({
      'later.mp4': { bytes: bytes(MB, 1), etag: '"l"' },
      'gone.mp4': { bytes: bytes(MB, 1), etag: '"g"' },
      'near.mp4': { bytes: bytes(MB, 2), etag: '"n"' },
    })
    const limits = { maxBytes: 2 * MB, maxAgeMs: 365 * DAY }
    const downloader = makeDownloader(db, server, { limits, now: () => 10 })
    await downloader.prepare()
    downloader.setTargets([{ path: 'near.mp4', spans: [] }], () => 0, false)
    await vi.waitFor(() => expect(downloader.getSnapshot().problem).toBe(OVER_LIMIT()))
    expect(await getLocalCacheFile(db, '/static/later.mp4')).not.toBeNull()
    expect(await getLocalCacheFile(db, '/static/gone.mp4')).not.toBeNull()

    downloader.setTargets(
      [
        { path: 'near.mp4', spans: [] },
        { path: 'later.mp4', spans: [] },
      ],
      () => 0,
      true,
    )
    await vi.waitFor(async () => expect(await getLocalCacheFile(db, '/static/gone.mp4')).toBeNull())
    expect(await getLocalCacheFile(db, '/static/later.mp4')).not.toBeNull()
  })

  it('上限放不下的跳过并写明原因，不删当前合成用到的', async () => {
    const db = await freshDb()
    const server = fakeServer({
      'small.mp4': { bytes: bytes(MB, 1), etag: '"s"' },
      'huge.mp4': { bytes: bytes(3 * MB, 2), etag: '"h"' },
    })
    const limits = { maxBytes: 2 * MB, maxAgeMs: 365 * DAY }
    const downloader = makeDownloader(db, server, { limits })
    await downloader.prepare()
    downloader.setTargets(
      [
        { path: 'small.mp4', spans: [span(0, 10)] },
        { path: 'huge.mp4', spans: [span(20, 30)] },
      ],
      () => 0,
    )
    await settle(downloader, 1)
    expect(downloader.getSnapshot()).toMatchObject({ stored: 1, total: 2, problem: OVER_LIMIT() })
    expect(await getLocalCacheFile(db, '/static/small.mp4')).toMatchObject({ complete: true })
    expect(await getLocalCacheFile(db, '/static/huge.mp4')).toBeNull()
  })

  it('打开时删掉超过天数没用过的', async () => {
    const db = await freshDb()
    const now = 100 * DAY
    await putLocalCacheFile(db, record({ key: '/static/old.mp4', id: 'o', path: 'old.mp4', lastUsed: now - 31 * DAY }))
    await putLocalCacheFile(db, record({ key: '/static/new.mp4', id: 'n', path: 'new.mp4', lastUsed: now - DAY }))
    const server = fakeServer({
      'old.mp4': { bytes: bytes(10, 1), etag: '"x"' },
      'new.mp4': { bytes: bytes(10, 1), etag: '"x"' },
    })
    const downloader = makeDownloader(db, server, { now: () => now })
    await downloader.prepare()
    expect(await getLocalCacheFile(db, '/static/old.mp4')).toBeNull()
    expect(await getLocalCacheFile(db, '/static/new.mp4')).not.toBeNull()
  })

  it('借来的短片不排队、不探大小、不进本地，重新打开选剪辑版后才存', async () => {
    const db = await freshDb()
    const server = fakeServer({ 'a.mp4': { bytes: bytes(2100, 4), etag: '"c-small"' } })
    const versions = new Map([['a.mp4', 'asset-abc']])
    const downloader = makeDownloader(db, server, { versions })
    await downloader.prepare()
    downloader.setTargets([{ path: 'a.mp4', spans: [], seconds: 3 }], () => 0)
    downloader.setLengths(() => 3)
    await downloader.want('a.mp4')
    await settle(downloader, 0)
    expect(downloader.getSnapshot()).toMatchObject({ total: 0, onDemand: 0 })
    expect(server.seen).toEqual([])
    expect(await getLocalCacheFile(db, '/static/a.mp4')).toBeNull()
    versions.set('a.mp4', 'editor-abc')
    await downloader.recheckPaths(['a.mp4'])
    await settle(downloader, 1)
    expect(await getLocalCacheFile(db, '/static/a.mp4')).toMatchObject({ version: 'editor-abc', complete: true })
  })

  it('压缩版还没做好时给的原文件不存，做好以后换了版本号再存', async () => {
    const db = await freshDb()
    const server = fakeServer({ 'a.mp4': { bytes: bytes(C + 5, 1), etag: '"orig"', pending: true } })
    const versions = new Map<string, string>()
    const downloader = makeDownloader(db, server, { versions })
    await downloader.prepare()
    downloader.setTargets([{ path: 'a.mp4', spans: [] }], () => 0)
    await vi.waitFor(() => expect(server.seen).toHaveLength(1))
    await settle(downloader, 0)
    expect(await getLocalCacheFile(db, '/static/a.mp4')).toBeNull()

    const compressed = bytes(100, 4)
    server.files['a.mp4'] = { bytes: compressed, etag: '"c-small"' }
    versions.set('a.mp4', '2')
    await downloader.recheckPaths(['a.mp4'])
    await settle(downloader, 1)
    const file = await getLocalCacheFile(db, '/static/a.mp4')
    expect(file).toMatchObject({ etag: '"c-small"', version: '2', complete: true })
    await expectStored(db, file, compressed)
  })

  it('服务端没有这个文件了就不再取', async () => {
    const db = await freshDb()
    const server = fakeServer({})
    const downloader = makeDownloader(db, server)
    await downloader.prepare()
    downloader.setTargets([{ path: 'gone.mp4', spans: [] }], () => 0)
    await vi.waitFor(() => expect(server.seen).toHaveLength(1))
    await settle(downloader, 0)
    expect(await getLocalCacheFile(db, '/static/gone.mp4')).toBeNull()
    downloader.want('gone.mp4')
    expect(server.seen).toHaveLength(1)
  })
})

describe('只用了一小段的长素材', () => {
  const LONG = 16 * MB + 1
  const huge = () => new Uint8Array(LONG)
  const gets = (server: ReturnType<typeof fakeServer>, path: string) =>
    server.seen.filter((entry) => entry.path === path && entry.method === 'GET')

  it('大于 16 MB、用到不到 25% 的不存：只取一次大小，状态里算按需读取，不进 n/m', async () => {
    const db = await freshDb()
    const server = fakeServer({
      'rec.mp4': { bytes: huge(), etag: '"r1"' },
      'shot.mp4': { bytes: bytes(10, 1), etag: '"s1"' },
    })
    const downloader = makeDownloader(db, server)
    await downloader.prepare()
    downloader.setLengths((path) => (path === 'rec.mp4' ? 400 : 5))
    downloader.setTargets(
      [
        { path: 'rec.mp4', spans: [span(0, 195)], seconds: 6.5 },
        { path: 'shot.mp4', spans: [span(200, 300)], seconds: 3 },
      ],
      () => 0,
    )
    await settle(downloader, 1)
    await downloader.want('rec.mp4')
    await settle(downloader, 1)

    expect(gets(server, 'rec.mp4')).toEqual([])
    expect(server.seen.filter((entry) => entry.method === 'HEAD').map((entry) => [entry.path, entry.marked])).toEqual([
      ['rec.mp4', true],
    ])
    expect(downloader.getSnapshot()).toMatchObject({ stored: 1, total: 1, onDemand: 1 })
    downloader.dispose()
  })

  it('用到的比例到了 25%，下一次扫描后排进去存', async () => {
    const db = await freshDb()
    const server = fakeServer({ 'rec.mp4': { bytes: huge(), etag: '"r1"' } })
    const downloader = makeDownloader(db, server)
    await downloader.prepare()
    downloader.setLengths(() => 400)
    downloader.setTargets([{ path: 'rec.mp4', spans: [span(0, 30)], seconds: 1 }], () => 0)
    await vi.waitFor(() => expect(downloader.getSnapshot().onDemand).toBe(1), { timeout: 5000, interval: 5 })
    expect(gets(server, 'rec.mp4')).toEqual([])

    downloader.setTargets([{ path: 'rec.mp4', spans: [span(0, 3000)], seconds: 100 }], () => 0)
    await vi.waitFor(() => expect(gets(server, 'rec.mp4').length).toBeGreaterThan(0), { timeout: 5000, interval: 5 })
    expect(downloader.getSnapshot()).toMatchObject({ onDemand: 0, total: 1 })
    downloader.dispose()
  })

  it('正在存的变成只用一小段：停下，不再取', async () => {
    const db = await freshDb()
    const server = fakeServer({ 'rec.mp4': { bytes: huge(), etag: '"r1"' } })
    const downloader = makeDownloader(db, server)
    await downloader.prepare()
    downloader.setLengths(() => 400)
    downloader.setTargets([{ path: 'rec.mp4', spans: [span(0, 3000)], seconds: 300 }], () => 0)
    await vi.waitFor(() => expect(gets(server, 'rec.mp4').length).toBeGreaterThan(1), { timeout: 5000, interval: 5 })

    downloader.setTargets([{ path: 'rec.mp4', spans: [span(0, 30)], seconds: 1 }], () => 0)
    await vi.waitFor(() => expect(downloader.getSnapshot()).toMatchObject({ downloading: null, onDemand: 1 }), {
      timeout: 5000,
      interval: 5,
    })
    const count = gets(server, 'rec.mp4').length
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(gets(server, 'rec.mp4').length).toBe(count)
    expect(count).toBeLessThan(17)
    downloader.dispose()
  })

  it('不到 16 MB 的、没有时长的、用到 25% 以上的照常存，不取大小', async () => {
    const db = await freshDb()
    const server = fakeServer({
      'short.mp4': { bytes: bytes(20, 1), etag: '"a"' },
      'image.webp': { bytes: bytes(20, 2), etag: '"b"' },
      'half.mp4': { bytes: bytes(20, 3), etag: '"c"' },
    })
    const downloader = makeDownloader(db, server)
    await downloader.prepare()
    downloader.setLengths((path) => (path === 'image.webp' ? null : 400))
    downloader.setTargets(
      [
        { path: 'short.mp4', spans: [span(0, 30)], seconds: 1 },
        { path: 'image.webp', spans: [span(0, 30)], seconds: 1 },
        { path: 'half.mp4', spans: [span(0, 3000)], seconds: 100 },
      ],
      () => 0,
    )
    await settle(downloader, 3)
    expect(server.seen.filter((entry) => entry.method === 'HEAD').map((entry) => entry.path)).toEqual(['short.mp4'])
    expect(downloader.getSnapshot()).toMatchObject({ stored: 3, total: 3, onDemand: 0 })
    downloader.dispose()
  })

  it('时间线没扫完时，不在时间线上的大文件先等着；扫完还不在时间线上就照常存', async () => {
    const db = await freshDb()
    const server = fakeServer({ 'font.woff2': { bytes: huge(), etag: '"f"' } })
    const downloader = makeDownloader(db, server)
    await downloader.prepare()
    downloader.setLengths(() => undefined)
    downloader.setTargets([], () => 0, false)
    await downloader.want('font.woff2')
    await vi.waitFor(() => expect(server.seen.length).toBe(1), { timeout: 5000, interval: 5 })
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(gets(server, 'font.woff2')).toEqual([])

    downloader.setTargets([], () => 0, true)
    await vi.waitFor(() => expect(gets(server, 'font.woff2').length).toBeGreaterThan(0), { timeout: 5000, interval: 5 })
    downloader.dispose()
  })

  it('时长还没回来时先等着，回来以后按比例定', async () => {
    const db = await freshDb()
    const server = fakeServer({ 'rec.mp4': { bytes: huge(), etag: '"r1"' } })
    const downloader = makeDownloader(db, server)
    await downloader.prepare()
    downloader.setLengths(() => undefined)
    downloader.setTargets([{ path: 'rec.mp4', spans: [span(0, 30)], seconds: 1 }], () => 0)
    await vi.waitFor(() => expect(server.seen.length).toBe(1), { timeout: 5000, interval: 5 })
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(gets(server, 'rec.mp4')).toEqual([])

    downloader.setLengths(() => 400)
    await vi.waitFor(() => expect(downloader.getSnapshot().onDemand).toBe(1), { timeout: 5000, interval: 5 })
    downloader.setLengths(() => 2)
    await vi.waitFor(() => expect(gets(server, 'rec.mp4').length).toBeGreaterThan(0), { timeout: 5000, interval: 5 })
    downloader.dispose()
  })
})
