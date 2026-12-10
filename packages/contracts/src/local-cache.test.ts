import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { describe, expect, it } from 'vitest'
import {
  chunkSlices,
  clearLocalCache,
  deleteLocalCacheFiles,
  evictionPlan,
  getLocalCacheFile,
  LOCAL_CACHE_CHUNK_BYTES,
  type LocalCacheFile,
  listLocalCacheFiles,
  listLocalCachePath,
  localCacheKeyOf,
  localCacheRangeStream,
  nextChunkRange,
  openLocalCache,
  parseByteRange,
  putLocalCacheFile,
  replaceLocalCacheFile,
  touchLocalCacheFile,
  usageByProject,
  writeLocalCacheChunk,
} from './local-cache.ts'
import { parsePluginBase, pluginBase } from './plugin.ts'

const C = LOCAL_CACHE_CHUNK_BYTES

function file(overrides: Partial<LocalCacheFile> = {}): LocalCacheFile {
  return {
    key: '/static/a.mp4',
    id: 'id-a',
    plugin: 'editor',
    project: 'prj_a',
    path: 'a.mp4',
    kind: 'static',
    version: null,
    etag: '"e1"',
    contentType: 'video/mp4',
    headers: {},
    size: null,
    received: 0,
    complete: false,
    lastUsed: 0,
    storedAt: 0,
    ...overrides,
  }
}

async function freshDb() {
  const db = await openLocalCache(new IDBFactory())
  if (!db) throw new Error('no db')
  return db
}

function bytes(length: number, seed: number) {
  return Uint8Array.from({ length }, (_, index) => (index * 7 + seed) % 251)
}

async function readAll(stream: ReadableStream<Uint8Array>) {
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

describe('localCacheKeyOf', () => {
  it('去掉 v、其余参数排好序，刷新后还是同一个键', () => {
    const a = localCacheKeyOf(new URL('http://h/p/api/thumbnails?to=2&path=a.mp4&v=3&from=1'))
    const b = localCacheKeyOf(new URL('http://h/p/api/thumbnails?from=1&path=a.mp4&to=2'))
    expect(a).toEqual({ key: '/p/api/thumbnails?from=1&path=a.mp4&to=2', version: '3' })
    expect(b.key).toBe(a.key)
    expect(b.version).toBeNull()
    expect(localCacheKeyOf(new URL('http://h/p/static/a%20b.mp4?v=1'))).toEqual({
      key: '/p/static/a%20b.mp4',
      version: '1',
    })
  })
})

describe('parsePluginBase', () => {
  it('和 pluginBase 互逆，别的路径不认', () => {
    expect(parsePluginBase(pluginBase('prj_x', 'editor'))).toEqual({ projectId: 'prj_x', pluginId: 'editor' })
    expect(parsePluginBase('/')).toBeNull()
    expect(parsePluginBase('/projects/prj_x/plugins/editor/static/')).toBeNull()
  })
})

describe('parseByteRange', () => {
  it('不写结尾的 Range 到文件末尾', () => {
    expect(parseByteRange('bytes=10-', 100)).toEqual({ kind: 'partial', start: 10, end: 99 })
    expect(parseByteRange('bytes=10-19', 100)).toEqual({ kind: 'partial', start: 10, end: 19 })
    expect(parseByteRange('bytes=90-200', 100)).toEqual({ kind: 'partial', start: 90, end: 99 })
    expect(parseByteRange('bytes=-30', 100)).toEqual({ kind: 'partial', start: 70, end: 99 })
    expect(parseByteRange(null, 100)).toEqual({ kind: 'full' })
    expect(parseByteRange('bytes=0-1,5-6', 100)).toEqual({ kind: 'full' })
    expect(parseByteRange('bytes=100-', 100)).toEqual({ kind: 'unsatisfiable' })
    expect(parseByteRange('bytes=-0', 100)).toEqual({ kind: 'unsatisfiable' })
  })
})

describe('chunkSlices', () => {
  it('只取 Range 碰到的块', () => {
    expect(chunkSlices(0, 9, 4)).toEqual([
      { index: 0, from: 0, to: 4 },
      { index: 1, from: 0, to: 4 },
      { index: 2, from: 0, to: 2 },
    ])
    expect(chunkSlices(5, 6, 4)).toEqual([{ index: 1, from: 1, to: 3 }])
    expect(chunkSlices(3, 4, 4)).toEqual([
      { index: 0, from: 3, to: 4 },
      { index: 1, from: 0, to: 1 },
    ])
    expect(chunkSlices(C + 5, C + 5)).toEqual([{ index: 1, from: 5, to: 6 }])
    expect(chunkSlices(5, 4)).toEqual([])
  })
})

describe('nextChunkRange', () => {
  it('从第一个没写的块接着取', () => {
    expect(nextChunkRange({ received: 0, size: null, complete: false })).toEqual({ index: 0, start: 0, end: C - 1 })
    expect(nextChunkRange({ received: 2 * C, size: 2 * C + 10, complete: false })).toEqual({
      index: 2,
      start: 2 * C,
      end: 2 * C + 9,
    })
    expect(nextChunkRange({ received: 10, size: 10, complete: true })).toBeNull()
  })
})

describe('evictionPlan', () => {
  const day = 24 * 60 * 60 * 1000
  const now = 100 * day
  const files = [
    file({ key: 'old', received: 10, lastUsed: now - 40 * day }),
    file({ key: 'a', received: 40, lastUsed: now - 3 * day }),
    file({ key: 'b', received: 40, lastUsed: now - 2 * day }),
    file({ key: 'c', received: 40, lastUsed: now - day }),
    file({ key: 'pinned', received: 40, lastUsed: now - 10 * day }),
  ]
  const keys = (list: LocalCacheFile[]) => list.map((entry) => entry.key)

  it('先删超过天数的，再从最久没用的删到上限以内', () => {
    const plan = evictionPlan(files, { now, maxBytes: 100, maxAgeMs: 30 * day, pinned: (f) => f.key === 'pinned' })
    expect(keys(plan)).toEqual(['old', 'a', 'b'])
  })

  it('没超上限时只删超过天数的', () => {
    const plan = evictionPlan(files, { now, maxBytes: 1000, maxAgeMs: 30 * day, pinned: () => false })
    expect(keys(plan)).toEqual(['old'])
  })

  it('钉住的不删，哪怕它们自己就超过上限', () => {
    const plan = evictionPlan(files, { now, maxBytes: 10, maxAgeMs: 300 * day, pinned: (f) => f.key === 'pinned' })
    expect(keys(plan)).toEqual(['old', 'a', 'b', 'c'])
  })

  it('钉住的也不按天数删', () => {
    const plan = evictionPlan([file({ key: 'p', lastUsed: 0 })], {
      now,
      maxBytes: 1000,
      maxAgeMs: day,
      pinned: () => true,
    })
    expect(plan).toEqual([])
  })
})

describe('usageByProject', () => {
  it('按项目统计一个插件存了多少', () => {
    const usage = usageByProject(
      [
        file({ key: '1', project: 'p1', received: 5 }),
        file({ key: '2', project: 'p2', received: 50 }),
        file({ key: '3', project: 'p1', received: 7 }),
        file({ key: '4', plugin: 'other', project: 'p1', received: 1000 }),
      ],
      'editor',
    )
    expect(usage).toEqual([
      { project: 'p2', bytes: 50, files: 1 },
      { project: 'p1', bytes: 12, files: 2 },
    ])
  })
})

describe('openLocalCache', () => {
  it('库在但缺表时补上', async () => {
    const factory = new IDBFactory()
    await new Promise<void>((resolve) => {
      const request = factory.open('dfs-local-cache')
      request.onsuccess = () => {
        request.result.close()
        resolve()
      }
    })
    const db = await openLocalCache(factory)
    expect(db && [...db.objectStoreNames].sort()).toEqual(['chunks', 'files'])
    db?.close()
    const again = await openLocalCache(factory)
    expect(again?.version).toBe(2)
  })
})

describe('IndexedDB 里的读写', () => {
  it('按块写、收满声明的大小才算完整，任意 Range 都读得回来', async () => {
    const db = await freshDb()
    const size = 2 * C + 100
    const source = bytes(size, 3)
    let record = file({ size })
    await replaceLocalCacheFile(db, record)
    for (let index = 0; index < 3; index++) {
      const range = nextChunkRange(record)
      if (!range) throw new Error('done too early')
      const written = await writeLocalCacheChunk(
        db,
        record,
        range.index,
        new Blob([source.slice(range.start, range.end + 1)]),
      )
      if (!written) throw new Error('lost record')
      record = written
    }
    expect(record.complete).toBe(true)
    expect(record.received).toBe(size)
    expect(await readAll(localCacheRangeStream(db, record, 0, size - 1))).toEqual(source)
    expect(await readAll(localCacheRangeStream(db, record, C - 3, C + 2))).toEqual(source.slice(C - 3, C + 3))
    expect(await readAll(localCacheRangeStream(db, record, 2 * C + 99, 2 * C + 99))).toEqual(source.slice(-1))
  })

  it('页面关了以后从存到的地方接着取', async () => {
    const db = await freshDb()
    const size = 3 * C
    const source = bytes(size, 9)
    const first = file({ size })
    await replaceLocalCacheFile(db, first)
    await writeLocalCacheChunk(db, first, 0, new Blob([source.slice(0, C)]))

    const reopened = await getLocalCacheFile(db, first.key)
    expect(reopened?.received).toBe(C)
    const range = reopened && nextChunkRange(reopened)
    expect(range).toEqual({ index: 1, start: C, end: 2 * C - 1 })
  })

  it('被清空或被别处换掉以后不再写', async () => {
    const db = await freshDb()
    const record = file({ size: 10 })
    await replaceLocalCacheFile(db, record)
    await clearLocalCache(db, { plugin: 'editor', project: 'prj_a' })
    expect(await writeLocalCacheChunk(db, record, 0, new Blob([bytes(10, 1)]))).toBeNull()
    expect(await getLocalCacheFile(db, record.key)).toBeNull()

    await replaceLocalCacheFile(db, record)
    await replaceLocalCacheFile(db, { ...record, id: 'id-newer' })
    expect(await writeLocalCacheChunk(db, record, 0, new Blob([bytes(10, 1)]))).toBeNull()
    expect((await getLocalCacheFile(db, record.key))?.id).toBe('id-newer')
  })

  it('新版本占了这个键，旧版本的块删掉', async () => {
    const db = await freshDb()
    const old = file({ size: 4, version: '1' })
    await replaceLocalCacheFile(db, old)
    await writeLocalCacheChunk(db, old, 0, new Blob([bytes(4, 1)]))
    const newer = file({ id: 'id-b', size: 4, version: '2', etag: '"e2"' })
    await replaceLocalCacheFile(db, newer)
    await expect(readAll(localCacheRangeStream(db, old, 0, 3))).rejects.toThrow()
    const stored = await getLocalCacheFile(db, old.key)
    expect(stored).toMatchObject({ id: 'id-b', version: '2', received: 0 })
  })

  it('按插件、项目、路径列出，记最近用过，清空一个项目', async () => {
    const db = await freshDb()
    await putLocalCacheFile(db, file({ key: 'k1', id: '1', project: 'p1', path: 'a.mp4' }))
    await putLocalCacheFile(db, file({ key: 'k2', id: '2', project: 'p1', path: 'b.mp4' }))
    await putLocalCacheFile(db, file({ key: 'k3', id: '3', project: 'p2', path: 'a.mp4' }))
    await putLocalCacheFile(db, file({ key: 'k4', id: '4', plugin: 'other', project: 'p1' }))
    expect((await listLocalCacheFiles(db, { plugin: 'editor' })).map((f) => f.key).sort()).toEqual(['k1', 'k2', 'k3'])
    expect((await listLocalCachePath(db, 'editor', 'p1', 'a.mp4')).map((f) => f.key)).toEqual(['k1'])

    await touchLocalCacheFile(db, 'k1', 500)
    expect((await getLocalCacheFile(db, 'k1'))?.lastUsed).toBe(500)

    expect(await clearLocalCache(db, { plugin: 'editor', project: 'p1' })).toBe(2)
    expect((await listLocalCacheFiles(db)).map((f) => f.key).sort()).toEqual(['k3', 'k4'])
    await deleteLocalCacheFiles(db, [{ key: 'k3', id: 'not-its-id' }])
    expect(await getLocalCacheFile(db, 'k3')).not.toBeNull()
  })
})
