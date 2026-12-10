import { describe, expect, it } from 'vitest'
import { StoreRenderRequest, StoreRenderResponse } from './assets.ts'
import { RenderName } from './render.ts'

describe('render names', () => {
  it('takes file-safe names without the extension', () => {
    expect(RenderName.safeParse('city_walk_r16').success).toBe(true)
    expect(RenderName.safeParse('demo-r2.v1').success).toBe(true)
    expect(RenderName.safeParse('../x').success).toBe(false)
    expect(RenderName.safeParse('a b').success).toBe(false)
    expect(RenderName.safeParse('_hidden').success).toBe(false)
    expect(RenderName.safeParse('x.mp4').success).toBe(false)
    expect(RenderName.safeParse('成片').success).toBe(false)
  })
})

describe('storing a render in the library', () => {
  it('needs the file, a name and the round', () => {
    const ok = StoreRenderRequest.safeParse({
      file: '/p/remotion/out/demo_r1.mp4',
      name: 'demo_r1.mp4',
      round: 1,
      composition: 'Main',
      note: '',
      renderedAt: 1,
    })
    expect(ok.success).toBe(true)
    expect(
      StoreRenderRequest.safeParse({ file: '/x', name: 'x', round: 0, composition: 'Main', note: '', renderedAt: 1 })
        .success,
    ).toBe(false)
  })

  it('says why it could not store', () => {
    expect(StoreRenderResponse.parse({ ok: false, reason: 'full', error: '盘满了' })).toEqual({
      ok: false,
      reason: 'full',
      error: '盘满了',
    })
  })
})
