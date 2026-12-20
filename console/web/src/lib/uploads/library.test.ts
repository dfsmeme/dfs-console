import { assetSource, refHandoffId } from '@dfs/contracts'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { addHandoff } from '../handoff'
import { delegatedCard, fallbackCard, libraryCard, libraryUrl, remoteLibraryCard } from './library'

afterEach(() => vi.unstubAllGlobals())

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
