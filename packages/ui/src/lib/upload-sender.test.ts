import { afterEach, describe, expect, it, vi } from 'vitest'
import { UploadCenter } from './upload-center'

afterEach(() => {
  vi.unstubAllGlobals()
})

async function sender(options: { live?: boolean; sender?: string } = {}) {
  vi.stubGlobal('window', new EventTarget())
  vi.stubGlobal('fetch', async () => Response.json({ device: 'local', batches: [] }))
  const center = new UploadCenter({ base: '/', ensure: async () => {}, desktop: null, handles: null, ...options })
  await center.refresh()
  return center.snapshot().sender
}

describe('上传页面标识', () => {
  it('优先用指定的标识，否则沿用已存的非空值', async () => {
    const getItem = vi.fn(() => 'old-tab')
    vi.stubGlobal('sessionStorage', { getItem })
    vi.stubGlobal('crypto', {})
    expect(await sender({ sender: 'given' })).toBe('local#given')
    expect(getItem).not.toHaveBeenCalled()
    expect(await sender()).toBe('local#old-tab')
  })

  it('明文内网没有 randomUUID 时以随机字节生成 v4，非页面实例不碰页面存储', async () => {
    const getRandomValues = vi
      .fn((bytes: Uint8Array) => bytes.fill(0))
      .mockImplementationOnce((bytes) => bytes.fill(0xff))
    const getItem = vi.fn(() => '')
    const setItem = vi.fn()
    vi.stubGlobal('crypto', { getRandomValues })
    vi.stubGlobal('sessionStorage', { getItem, setItem })
    const uuid = 'ffffffff-ffff-4fff-bfff-ffffffffffff'
    expect(await sender()).toBe(`local#${uuid}`)
    expect(setItem).toHaveBeenCalledWith('dfs-upload-sender', uuid)
    expect(await sender({ live: false })).toBe('local#00000000-0000-4000-8000-000000000000')
    expect(getRandomValues).toHaveBeenCalledTimes(2)
    expect(getItem).toHaveBeenCalledTimes(1)
    expect(setItem).toHaveBeenCalledTimes(1)
  })

  it.each(['getItem', 'setItem'])('%s 失败时仍使用首次生成的原生标识', async (operation) => {
    const randomUUID = vi.fn().mockReturnValueOnce('first').mockReturnValue('other')
    vi.stubGlobal('crypto', { randomUUID })
    vi.stubGlobal('sessionStorage', {
      getItem: () => null,
      [operation]: () => {
        throw new Error('storage unavailable')
      },
    })
    expect(await sender()).toBe('local#first')
    expect(randomUUID).toHaveBeenCalledTimes(1)
  })
})
