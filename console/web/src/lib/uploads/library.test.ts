import { refHandoffId } from '@dfs/contracts'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { addHandoff } from '../handoff'
import { fallbackCard, hasCardFor, libraryCard, libraryUrl } from './library'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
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
