import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchMediaInfo } from './api'

vi.hoisted(() => {
  Object.assign(globalThis, { window: new EventTarget() })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('素材信息', () => {
  it('文件还不在（如素材还在拉）时接口回 204，给 null', async () => {
    vi.stubGlobal('fetch', async () => new Response(null, { status: 204 }))
    expect(await fetchMediaInfo('assets/voice.wav')).toBeNull()
  })

  it('文件在时给信息', async () => {
    const info = { path: 'assets/voice.wav', size: 1, duration: 2, width: null, height: null }
    vi.stubGlobal('fetch', async () => Response.json(info))
    expect(await fetchMediaInfo('assets/voice.wav')).toMatchObject({ duration: 2 })
  })
})
