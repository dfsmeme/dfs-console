import { assetSource, refHandoffId } from '@dfs/contracts'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { addHandoff } from '../handoff'
import {
  delegatedCard,
  ensureLibraryRunning,
  fallbackCard,
  libraryCard,
  libraryUrl,
  remoteLibraryCard,
} from './library'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('本机素材库请求停滞', () => {
  it.each(['列表', '列表正文', '启动', '启动正文', '健康检查', '轮询正文', '卡片', '卡片正文'])(
    '%s 无回应时释放请求，下一次操作照常，不重发启动',
    async (step) => {
      vi.useFakeTimers()
      const card = step.startsWith('卡片')
      const status = (state: string) => Response.json([{ pluginId: 'assets', state }])
      let signal: AbortSignal | undefined
      const request = vi.fn(async (url: string, init: RequestInit) => {
        if (url === '/api/plugins' && !step.startsWith('列表') && request.mock.calls.length === 1)
          return status(step.startsWith('启动') ? 'stopped' : step === '轮询正文' ? 'starting' : 'running')
        signal = init.signal ?? undefined
        const stalled = new Promise<never>((_, reject) => {
          signal?.addEventListener('abort', () => reject(signal?.reason), { once: true })
        })
        if (!step.endsWith('正文')) return stalled
        const response = new Response()
        response.json = () => stalled
        return response
      })
      vi.stubGlobal('fetch', request)
      const result = vi.fn()
      const work = card ? libraryCard('ast1', null) : ensureLibraryRunning()
      void work.then(result, result)
      await vi.advanceTimersByTimeAsync(card ? 10_000 : 30_000)
      expect(result).toHaveBeenCalledOnce()
      expect(result.mock.calls[0][0]).toMatchObject(
        card ? { name: 'AbortError' } : { message: '素材库启动超时，文件未上传，请稍后重试' },
      )
      expect(signal?.aborted).toBe(true)
      expect(request.mock.calls.filter(([url]) => url.endsWith('/open'))).toHaveLength(step.startsWith('启动') ? 1 : 0)
      request.mockResolvedValueOnce(status('running')).mockResolvedValueOnce(new Response())
      await ensureLibraryRunning()
      expect(vi.getTimerCount()).toBe(0)
    },
  )
})

describe('上传完的交接卡片', () => {
  it('请素材库按当前项目和界面语言写，和素材库里"引用到会话"的一样', async () => {
    const card = { title: '素材 · 录屏 01.mp4', text: '素材库里的素材「录屏 01.mp4」', handoff: 'asset-ast1' }
    const fetchMock = vi.fn(async (_url: string) => Response.json({ card }))
    vi.stubGlobal('fetch', fetchMock)
    expect(await libraryCard('ast1', 'prj1')).toEqual({ source: assetSource('ast1'), ...card })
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
    expect(uploaded.source).toEqual(assetSource('ast1'))
    expect(uploaded.text).toContain('`assets/transcribe_asset`')
    const draft = { key: 'k1', ...uploaded, images: [], pick: null, draft: '' }
    const fromLibrary = { ...draft, key: 'k2', text: '素材库里的素材' }
    expect(addHandoff([draft], fromLibrary)).toEqual([fromLibrary])
  })
})

it('普通远程取卡携带批次原代次，被拒或无法核实时不能拿旧编号拼卡', async () => {
  const request = vi.fn(async (_url: string, _init: RequestInit) => Response.json({ refused: true }))
  vi.stubGlobal('fetch', request)
  const card = () => remoteLibraryCard('remote~peer_one~p', 'ast_a', 'a.wav', 'A', 3)
  expect(await card()).toBeNull()
  expect(request.mock.calls[0]?.[1].headers).toEqual({ 'x-dfs-upload-grant': '3' })
  request.mockResolvedValueOnce(Response.json({ card: null }))
  expect(await card()).toBeNull()
  request.mockRejectedValueOnce(new Error('offline'))
  expect(await card()).toBeNull()
  request.mockResolvedValueOnce(Response.json({ card: { text: 'Asset ID: ast_a', title: 'A', handoff: 'asset-A' } }))
  expect((await card())?.text).toContain('Asset ID: remote~peer_one~ast_a')
})

it('委托只交卡片标题和上传所得的项目素材引用，文件名里的编号不另交', () => {
  const id = 'ast_01H00000000000000000000001'
  const title = '素材 · 录音 (2).wav'
  expect(delegatedCard(title, id, 'p')).toEqual({ source: assetSource(id), text: `${title}\n${id}` })
  const ref = `remote~peer_one~${id}`
  expect(delegatedCard(title, id, 'remote~peer_one~p')).toEqual({ source: assetSource(ref), text: `${title}\n${ref}` })
  const other = 'ast_01H00000000000000000000002'
  expect(delegatedCard(`Asset · remote~other~${other}.wav`, id, 'p').text).not.toContain(other)
})
