import { describe, expect, it } from 'vitest'
import { hostRequest } from './host-request.ts'

describe('主机窗口的上传请求', () => {
  it('带上窗口会话的 Cookie，替掉旧的同名项，不跟随跳转', async () => {
    const calls: [string, RequestInit][] = []
    const request = hostRequest({
      origin: () => 'http://127.0.0.1:9015',
      token: async () => 'tok',
      fetch: (async (url: string, init: RequestInit) => {
        calls.push([url, init])
        return new Response('ok')
      }) as typeof fetch,
    })
    await request('/api/uploads', { method: 'POST', headers: { Cookie: 'a=1; dfs_session=old' } })
    const [url, init] = calls[0] ?? ['', {}]
    const cookie = (init.headers as Record<string, string>).Cookie
    expect(url).toBe('http://127.0.0.1:9015/api/uploads')
    expect(init.redirect).toBe('manual')
    expect(cookie).toMatch(/^a=1; \S+=tok$/)
    expect(cookie).not.toContain('old')
  })

  it('工作台还没好时抛错，好了以后同一个请求函数能接着用', async () => {
    let origin: string | null = null
    const request = hostRequest({
      origin: () => origin,
      token: async () => null,
      fetch: (async () => new Response('ok')) as unknown as typeof fetch,
    })
    await expect(request('/x')).rejects.toThrow()
    origin = 'http://127.0.0.1:9015'
    expect((await request('/x')).ok).toBe(true)
  })
})
