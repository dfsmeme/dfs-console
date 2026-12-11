import { refHandoffId, type UploadSession } from '@dfs/contracts'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { addHandoff } from './handoff'
import {
  CHUNK_BYTES,
  fallbackCard,
  hasCardFor,
  libraryCard,
  libraryUrl,
  UploadCancelled,
  uploadToLibrary,
} from './library-upload'

function session(patch: Partial<UploadSession> = {}): UploadSession {
  return {
    id: 'upl1',
    name: 'a.mp4',
    size: 10,
    offset: 0,
    state: 'uploading',
    projectId: null,
    folderPath: null,
    assetId: null,
    duplicate: false,
    error: null,
    createdAt: 0,
    updatedAt: 0,
    ...patch,
  }
}

type Reply = { status: number; response: unknown } | 'offline'

function fakeXhr(replies: Reply[], sent: { url: string; offset: string | null; size: number }[]) {
  return class {
    status = 0
    response: unknown = null
    responseType = ''
    upload: { onprogress: ((event: { loaded: number }) => void) | null } = { onprogress: null }
    onload: (() => void) | null = null
    onerror: (() => void) | null = null
    onabort: (() => void) | null = null
    #url = ''
    #offset: string | null = null
    open(_method: string, url: string) {
      this.#url = url
    }
    setRequestHeader(_name: string, value: string) {
      this.#offset = value
    }
    abort() {
      this.onabort?.()
    }
    send(blob: Blob) {
      sent.push({ url: this.#url, offset: this.#offset, size: blob.size })
      const reply = replies.shift()
      queueMicrotask(() => {
        if (!reply || reply === 'offline') return this.onerror?.()
        this.upload.onprogress?.({ loaded: blob.size })
        this.status = reply.status
        this.response = reply.response
        this.onload?.()
      })
    }
  }
}

function stubFetch(created: UploadSession) {
  const calls: { url: string; method: string; body: unknown }[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      calls.push({ url, method: init.method ?? 'GET', body: init.body ? JSON.parse(String(init.body)) : null })
      return new Response(JSON.stringify({ ok: true, session: created }), { status: 200 })
    }),
  )
  return calls
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('uploadToLibrary', () => {
  it('creates a session under the project and sends the file until the library has the asset', async () => {
    const calls = stubFetch(session())
    const sent: { url: string; offset: string | null; size: number }[] = []
    vi.stubGlobal(
      'XMLHttpRequest',
      fakeXhr(
        [
          {
            status: 200,
            response: { ok: true, session: session({ offset: 10, state: 'done', assetId: 'ast1' }), asset: null },
          },
        ],
        sent,
      ),
    )
    const progress: number[] = []
    const assetId = await uploadToLibrary(new File(['0123456789'], 'a.mp4', { type: 'video/mp4' }), {
      projectId: 'p1',
      signal: new AbortController().signal,
      onProgress: (value) => progress.push(value),
    })
    expect(assetId).toBe('ast1')
    expect(calls[0]?.url).toBe(libraryUrl('api/uploads'))
    expect(calls[0]?.body).toMatchObject({ name: 'a.mp4', size: 10, type: 'video/mp4', projectId: 'p1' })
    expect(sent).toEqual([{ url: '/plugins/assets/api/uploads/upl1', offset: '0', size: 10 }])
    expect(progress.at(-1)).toBe(10)
  })

  it('resumes from the offset the library reports', async () => {
    stubFetch(session({ size: CHUNK_BYTES + 4 }))
    const sent: { url: string; offset: string | null; size: number }[] = []
    vi.stubGlobal(
      'XMLHttpRequest',
      fakeXhr(
        [
          {
            status: 200,
            response: { ok: false, reason: 'offset', error: '', session: session({ offset: CHUNK_BYTES }) },
          },
          { status: 200, response: { ok: true, session: session({ state: 'done', assetId: 'ast2' }), asset: null } },
        ],
        sent,
      ),
    )
    const file = new File([new Uint8Array(CHUNK_BYTES + 4)], 'big.mov')
    await expect(
      uploadToLibrary(file, { projectId: null, signal: new AbortController().signal, onProgress: () => {} }),
    ).resolves.toBe('ast2')
    expect(sent.map((entry) => [entry.offset, entry.size])).toEqual([
      ['0', CHUNK_BYTES],
      [String(CHUNK_BYTES), 4],
    ])
  })

  it('reports the library error and stops', async () => {
    stubFetch(session())
    vi.stubGlobal(
      'XMLHttpRequest',
      fakeXhr([{ status: 200, response: { ok: false, reason: 'failed', error: '磁盘满了', session: null } }], []),
    )
    await expect(
      uploadToLibrary(new File(['x'], 'a.png'), {
        projectId: null,
        signal: new AbortController().signal,
        onProgress: () => {},
      }),
    ).rejects.toThrow('磁盘满了')
  })

  it('drops the session when cancelled', async () => {
    const calls = stubFetch(session())
    const controller = new AbortController()
    controller.abort()
    await expect(
      uploadToLibrary(new File(['x'], 'a.png'), { projectId: null, signal: controller.signal, onProgress: () => {} }),
    ).rejects.toBeInstanceOf(UploadCancelled)
    expect(calls).toEqual([])
  })
})

describe('上传完的交接卡片', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('请素材库按当前项目和界面语言写，和素材库里"引用到对话"的一样', async () => {
    const card = { title: '素材 · 录屏 01.mp4', text: '素材库里的素材「录屏 01.mp4」', handoff: 'asset-ast1' }
    const fetchMock = vi.fn(async (_url: string) => Response.json({ card }))
    vi.stubGlobal('fetch', fetchMock)
    expect(await libraryCard('ast1', 'prj1')).toEqual(card)
    expect(fetchMock.mock.calls[0]?.[0]).toBe(libraryUrl('api/assets/ast1/card?project=prj1&lang=zh'))
  })

  it('素材库没答上时用名字和 ID 写一张，交接 ID 一样，同一个素材只留一张', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('', { status: 500 })),
    )
    expect(await libraryCard('ast1', null)).toBeNull()
    const uploaded = fallbackCard('ast1', '录屏 01.mp4')
    expect(uploaded.text).toContain('ast1')
    expect(uploaded.handoff).toBe(refHandoffId('asset', 'ast1'))
    expect(hasCardFor([{ handoff: null }, { handoff: 'asset-ast1' }], uploaded.handoff)).toBe(true)
    const draft = { key: 'k1', ...uploaded, images: [], pick: null, draft: '' }
    const fromLibrary = { ...draft, key: 'k2', text: '素材库里的素材' }
    expect(addHandoff([draft], fromLibrary)).toEqual([fromLibrary])
  })
})
