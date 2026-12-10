import 'fake-indexeddb/auto'
import {
  getLocalCacheFile,
  LOCAL_CACHE_CHUNK_BYTES,
  type LocalCacheFile,
  openLocalCache,
  replaceLocalCacheFile,
  writeLocalCacheChunk,
} from '@dfs/contracts/local-cache'
import { IDBFactory } from 'fake-indexeddb'
import { describe, expect, it, vi } from 'vitest'
import { servesVersion } from '../../shared/local-cache.ts'
import { cachedResponse, ownResponse, storeDerivedResponse } from './serve.ts'

const C = LOCAL_CACHE_CHUNK_BYTES

async function freshDb() {
  const db = await openLocalCache(new IDBFactory())
  if (!db) throw new Error('no db')
  return db
}

function bytes(length: number) {
  const out = new Uint8Array(length)
  for (let index = 0; index < length; index++) out[index] = (index * 13) % 251
  return out
}

async function expectBody(response: Response, expected: Uint8Array) {
  const actual = new Uint8Array(await response.arrayBuffer())
  const length = Math.min(actual.length, expected.length)
  let at = 0
  while (at < length && actual[at] === expected[at]) at++
  if (at === length && actual.length === expected.length) return
  throw new Error(`回的 ${actual.length} 字节和存的 ${expected.length} 字节不同，第一个不同在第 ${at} 字节`)
}

async function storedFile(db: IDBDatabase, data: Uint8Array) {
  let file: LocalCacheFile | null = {
    key: '/static/a.mp4',
    id: 'a',
    plugin: 'editor',
    project: 'p1',
    path: 'a.mp4',
    kind: 'static',
    version: null,
    etag: '"a1"',
    contentType: 'video/mp4',
    headers: {},
    size: data.length,
    received: 0,
    complete: false,
    lastUsed: 0,
    storedAt: 0,
  }
  await replaceLocalCacheFile(db, file)
  for (let index = 0; file && index * C < data.length; index++) {
    file = await writeLocalCacheChunk(db, file, index, new Blob([data.slice(index * C, (index + 1) * C)]))
  }
  if (!file?.complete) throw new Error('not stored')
  return file
}

describe('cachedResponse', () => {
  it('带 Range 回 206，只读用到的块；不带回 200', async () => {
    const db = await freshDb()
    const data = bytes(2 * C + 10)
    const file = await storedFile(db, data)

    const partial = cachedResponse(db, file, `bytes=${C - 2}-${C + 1}`)
    expect(partial.status).toBe(206)
    expect(partial.headers.get('Content-Range')).toBe(`bytes ${C - 2}-${C + 1}/${data.length}`)
    expect(partial.headers.get('Content-Length')).toBe('4')
    expect(partial.headers.get('Content-Type')).toBe('video/mp4')
    expect(partial.headers.get('X-Local-Cache')).toBe('1')
    await expectBody(partial, data.slice(C - 2, C + 2))

    const open = cachedResponse(db, file, `bytes=${2 * C}-`)
    expect(open.headers.get('Content-Range')).toBe(`bytes ${2 * C}-${data.length - 1}/${data.length}`)
    await expectBody(open, data.slice(2 * C))

    const whole = cachedResponse(db, file, null)
    expect(whole.status).toBe(200)
    expect(whole.headers.get('ETag')).toBe('"a1"')
    await expectBody(whole, data)

    const outside = cachedResponse(db, file, `bytes=${data.length}-`)
    expect(outside.status).toBe(416)
    expect(outside.headers.get('Content-Range')).toBe(`bytes */${data.length}`)
  })

  it('块缺了就删掉这个文件，下一次走网络', async () => {
    const db = await freshDb()
    const file = await storedFile(db, bytes(10))
    const broken = { ...file, id: 'not-there', size: 10 }
    await replaceLocalCacheFile(db, broken)
    let missing = false
    await expect(
      cachedResponse(db, broken, null, () => {
        missing = true
      }).arrayBuffer(),
    ).rejects.toThrow()
    await vi.waitFor(() => expect(missing).toBe(true))
    expect(await getLocalCacheFile(db, file.key)).toBeNull()
  })

  it('播放中途取消不算块缺了，文件留着', async () => {
    const db = await freshDb()
    const file = await storedFile(db, bytes(3 * C))
    const reader = cachedResponse(db, file, null).body?.getReader()
    await reader?.read()
    await reader?.cancel()
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(await getLocalCacheFile(db, file.key)).toMatchObject({ complete: true })
  })
})

describe('storeDerivedResponse', () => {
  it('存整个响应和页面要读的头', async () => {
    const db = await freshDb()
    const peaks = new Float32Array([0.1, 0.5, 0.2])
    const response = new Response(peaks.buffer, {
      headers: { 'Content-Type': 'application/octet-stream', 'X-Peaks-Per-Second': '100', ETag: '"w1"' },
    })
    const owner = {
      key: '/api/waveform?path=a.wav',
      version: '2',
      plugin: 'editor',
      project: 'p1',
      path: 'a.wav',
      now: 5,
    }
    const file = await storeDerivedResponse(db, response, owner)
    expect(file).toMatchObject({ kind: 'derived', complete: true, size: 12, version: '2', etag: '"w1"' })
    if (!file) throw new Error('not stored')
    const served = cachedResponse(db, file, null)
    expect(served.headers.get('x-peaks-per-second')).toBe('100')
    expect(new Float32Array(await served.arrayBuffer())).toEqual(peaks)
  })
})

describe('servesVersion', () => {
  it('只回完整的、且请求的 v 和存下时一样的：不带 v 的请求不回按 ?v= 存下的', () => {
    expect(servesVersion({ complete: true, version: null }, null)).toBe(true)
    expect(servesVersion({ complete: true, version: '5' }, '5')).toBe(true)
    expect(servesVersion({ complete: true, version: '5' }, null)).toBe(false)
    expect(servesVersion({ complete: true, version: null }, '5')).toBe(false)
    expect(servesVersion({ complete: false, version: '5' }, '5')).toBe(false)
  })
})

describe('ownResponse', () => {
  it('网络的响应包成自己造的：状态、头和内容不变，没有地址，和从本地回的一样', async () => {
    const network = new Response('compressed', {
      status: 206,
      statusText: 'Partial Content',
      headers: { 'Content-Range': 'bytes 0-9/20', ETag: '"c1"' },
    })
    const own = ownResponse(network)
    expect(own.status).toBe(206)
    expect(own.statusText).toBe('Partial Content')
    expect(own.headers.get('content-range')).toBe('bytes 0-9/20')
    expect(own.headers.get('etag')).toBe('"c1"')
    expect(own.url).toBe('')
    expect(await own.text()).toBe('compressed')
  })

  it('文件不在时服务端回的 204 照样包得起来，不带内容', async () => {
    const missing = new Response(new ReadableStream(), { status: 200 })
    const gone = Object.defineProperty(missing, 'status', { value: 204 })
    const own = ownResponse(gone)
    expect(own.status).toBe(204)
    expect(own.body).toBeNull()
    expect(ownResponse(new Response(null, { status: 204 })).status).toBe(204)
  })
})
