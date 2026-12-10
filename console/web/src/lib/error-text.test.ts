import { afterEach, describe, expect, it, vi } from 'vitest'
import { withDetail } from '../../../shared/error-detail'
import { ApiError, api, BAD_RESPONSE, UNREACHABLE } from './api'
import { errorParts, turnErrorText } from './error-text'

describe('出错说明和详情', () => {
  it('第一行是给人看的说明，后面是原始的报错', () => {
    expect(errorParts(withDetail('连不上工作台', 'Failed to fetch'))).toEqual({
      message: '连不上工作台',
      detail: 'Failed to fetch',
    })
    expect(errorParts('目录不存在：~/x')).toEqual({ message: '目录不存在：~/x', detail: null })
    expect(withDetail('启动失败', '  ')).toBe('启动失败')
  })

  it('这一轮出错时，中文的原因照写，英文的原始报错收进详情', () => {
    expect(turnErrorText('工作台重启了，这一轮没有做完')).toBe('本轮出错：工作台重启了，这一轮没有做完')
    expect(errorParts(turnErrorText('Claude Code process exited with code 1'))).toEqual({
      message: '本轮出错，请重新发送',
      detail: 'Claude Code process exited with code 1',
    })
  })
})

describe('请求工作台出错', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('连不上时写中文的原因和下一步，浏览器的原话放进详情', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')))
    const failure = await api('/api/projects').catch((error: ApiError) => error)
    expect(failure).toBeInstanceOf(ApiError)
    expect(errorParts((failure as ApiError).message)).toEqual({ message: UNREACHABLE(), detail: 'Failed to fetch' })
  })

  it('回的不是 JSON 时写“没有正常回应”，状态码放进详情', async () => {
    vi.stubGlobal('fetch', () => Promise.resolve(new Response('<html>', { status: 502, statusText: 'Bad Gateway' })))
    const failure = (await api('/api/projects').catch((error: ApiError) => error)) as ApiError
    expect(failure.status).toBe(502)
    expect(errorParts(failure.message)).toEqual({ message: BAD_RESPONSE(), detail: 'HTTP 502 Bad Gateway' })
  })

  it('工作台写明的原因照原样', async () => {
    vi.stubGlobal('fetch', () => Promise.resolve(Response.json({ error: '没有这个插件' }, { status: 404 })))
    const failure = (await api('/api/projects').catch((error: ApiError) => error)) as ApiError
    expect(failure.message).toBe('没有这个插件')
  })
})
