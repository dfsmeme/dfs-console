import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchStill } from './shot'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('选中时的截图', () => {
  it('回 JPEG 时给图', async () => {
    vi.stubGlobal(
      'fetch',
      async () => new Response(new Uint8Array([0xff, 0xd8]), { headers: { 'Content-Type': 'image/jpeg' } }),
    )
    const still = await fetchStill('Main', 12)
    expect(still.ok).toBe(true)
  })

  it('截不出来时接口回 200 加 ok: false，带上原因', async () => {
    vi.stubGlobal('fetch', async () => Response.json({ ok: false, error: '渲染出错' }))
    expect(await fetchStill('Main', 12)).toEqual({ ok: false, error: '渲染出错' })
  })
})
