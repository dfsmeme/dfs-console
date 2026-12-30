import { errorParts } from '@dfs/contracts'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { pluginRequests } from './request'

const { getJson, sendJson } = pluginRequests(
  () => '连不上插件',
  () => '插件没有正常回应',
)

describe('请求插件出错', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('连不上时写中文的原因和下一步，浏览器的原话放进详情', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')))
    const failure = (await getJson('api/assets').catch((error: Error) => error)) as Error
    expect(errorParts(failure.message)).toEqual({ message: '连不上插件', detail: 'Failed to fetch' })
  })

  it('取消的请求照样是 AbortError，不当成出错', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new DOMException('aborted', 'AbortError')))
    const failure = (await getJson('api/assets').catch((error: Error) => error)) as Error
    expect(failure.name).toBe('AbortError')
  })

  it('回的不是 JSON 时写“没有正常回应”，状态码放进详情', async () => {
    vi.stubGlobal('fetch', () =>
      Promise.resolve(new Response('插件没有响应', { status: 502, statusText: 'Bad Gateway' })),
    )
    const failure = (await sendJson('DELETE', 'api/assets/a1').catch((error: Error) => error)) as Error
    expect(errorParts(failure.message)).toEqual({ message: '插件没有正常回应', detail: 'HTTP 502 Bad Gateway' })
  })

  it('插件写明的原因照原样', async () => {
    vi.stubGlobal('fetch', () => Promise.resolve(Response.json({ error: '素材不存在' }, { status: 404 })))
    const failure = (await sendJson('DELETE', 'api/assets/a1').catch((error: Error) => error)) as Error
    expect(failure.message).toBe('素材不存在')
  })
})
