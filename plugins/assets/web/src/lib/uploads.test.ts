import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  backoffMs,
  FIRST_CHUNK,
  fileSample,
  MAX_CHUNK,
  MIN_CHUNK,
  nextChunkSize,
  STORAGE_MOVING,
  UploadQueue,
  uploadFraction,
} from './uploads'

describe('分段上传', () => {
  it('每段大小按测到的速度定，大约 8 秒传一段', () => {
    expect(nextChunkSize(0, 0)).toBe(FIRST_CHUNK)
    expect(nextChunkSize(4 * 1024 * 1024, 1000)).toBe(MAX_CHUNK)
    expect(nextChunkSize(1024 * 1024, 4000)).toBe(2 * 1024 * 1024)
    expect(nextChunkSize(100_000, 10_000)).toBe(MIN_CHUNK)
  })

  it('断网后重试的间隔翻倍，最多 30 秒', () => {
    expect([1, 2, 3, 4, 10].map(backoffMs)).toEqual([1000, 2000, 4000, 8000, 30_000])
  })

  it('续传认文件用头尾各 16 KB：小文件头尾都是整个文件', async () => {
    const small = await fileSample(new Blob(['abc']))
    expect(small).toEqual({ head: btoa('abc'), tail: btoa('abc') })
    const bytes = new Uint8Array(40 * 1024)
    bytes[0] = 7
    bytes[bytes.length - 1] = 9
    const big = await fileSample(new Blob([bytes]))
    const decode = (text: string) => Uint8Array.from(atob(text), (char) => char.charCodeAt(0))
    expect(decode(big.head)).toEqual(bytes.subarray(0, 16 * 1024))
    expect(decode(big.tail)).toEqual(bytes.subarray(bytes.length - 16 * 1024))
  })

  it('进度', () => {
    expect(uploadFraction({ sent: 25, size: 100, state: 'uploading' })).toBe(0.25)
    expect(uploadFraction({ sent: 0, size: 100, state: 'done' })).toBe(1)
  })
})

class FakeXhr {
  static sent: FakeXhr[] = []
  upload: { onprogress: ((event: { loaded: number }) => void) | null } = { onprogress: null }
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  onabort: (() => void) | null = null
  status = 0
  response: unknown = null
  responseType = ''
  headers: Record<string, string> = {}
  aborted = false

  open() {}

  setRequestHeader(name: string, value: string) {
    this.headers[name] = value
  }

  send() {
    FakeXhr.sent.push(this)
  }

  abort() {
    this.aborted = true
    this.onabort?.()
  }
}

function session(offset: number, size: number) {
  return {
    id: 'upl_1',
    name: 'r01.mov',
    size,
    offset,
    state: 'uploading',
    projectId: null,
    assetId: null,
    duplicate: false,
    error: null,
    createdAt: 0,
    updatedAt: 0,
  }
}

async function until(check: () => boolean) {
  for (let i = 0; i < 100; i++) {
    if (check()) return
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error('等不到')
}

describe('存储换目录时', () => {
  const size = 64 * 1024 * 1024
  let serverOffset = 0

  beforeEach(() => {
    FakeXhr.sent = []
    serverOffset = 0
    vi.stubGlobal('XMLHttpRequest', FakeXhr)
    vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => {
      if (init?.method === 'POST') return Response.json({ ok: true, session: session(serverOffset, size) })
      return Response.json({ session: session(serverOffset, size) })
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('停住进度、写明在换目录，搬完从服务端收到的位置接着传', async () => {
    const queue = new UploadQueue()
    queue.add([{ file: new File([new Uint8Array(size)], 'r01.mov'), folderPath: null }], null)
    await until(() => FakeXhr.sent.length === 1)
    const first = FakeXhr.sent[0] as FakeXhr
    first.upload.onprogress?.({ loaded: 3 * 1024 * 1024 })
    expect(queue.items()[0]?.sent).toBe(3 * 1024 * 1024)

    queue.hold()
    expect(first.aborted).toBe(true)
    expect(queue.items()[0]).toMatchObject({ state: 'waiting', sent: 3 * 1024 * 1024, error: STORAGE_MOVING() })
    first.upload.onprogress?.({ loaded: 4 * 1024 * 1024 })
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(FakeXhr.sent).toHaveLength(1)
    expect(queue.items()[0]).toMatchObject({ state: 'waiting', sent: 3 * 1024 * 1024 })

    serverOffset = 2 * 1024 * 1024
    queue.wake()
    await until(() => FakeXhr.sent.length === 2)
    expect(FakeXhr.sent[1]?.headers['upload-offset']).toBe(String(serverOffset))
    expect(queue.items()[0]).toMatchObject({ state: 'uploading', sent: serverOffset })
  })

  it('换目录时加的文件也等着，搬完才开始', async () => {
    const queue = new UploadQueue()
    queue.hold()
    queue.add([{ file: new File([new Uint8Array(16)], 'voice.wav'), folderPath: null }], null)
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(FakeXhr.sent).toHaveLength(0)
    expect(queue.items()[0]?.state).toBe('queued')
    queue.wake()
    await until(() => FakeXhr.sent.length === 1)
  })

  it('没收到事件、只从回话里知道在换目录时，进度不往回落', async () => {
    const queue = new UploadQueue()
    queue.add([{ file: new File([new Uint8Array(size)], 'r01.mov'), folderPath: null }], null)
    await until(() => FakeXhr.sent.length === 1)
    const first = FakeXhr.sent[0] as FakeXhr
    first.upload.onprogress?.({ loaded: 3 * 1024 * 1024 })
    first.status = 200
    first.response = { ok: false, reason: 'moving', error: '存储正在换目录', session: session(1024, size) }
    first.onload?.()
    await until(() => queue.items()[0]?.state === 'waiting')
    expect(queue.items()[0]).toMatchObject({ sent: 3 * 1024 * 1024, error: STORAGE_MOVING() })
  })
})
