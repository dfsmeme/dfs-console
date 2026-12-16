import { Hono } from 'hono'
import { describe, expect, it } from 'vitest'
import type { CodexAuth } from './agents/codex-auth.ts'
import { codexAuthRoutes } from './codex-auth-routes.ts'

function app(paste: CodexAuth['paste']) {
  const pasted: string[] = []
  const hono = new Hono()
  codexAuthRoutes(hono, {
    auth: {
      paste: async (text: string) => {
        pasted.push(text)
        return paste(text)
      },
    } as unknown as CodexAuth,
    disconnect: () => {},
  })
  const post = async (body: unknown) =>
    (await hono.request('/providers/codex/login/paste', { method: 'POST', body: JSON.stringify(body) })).json()
  return { post, pasted }
}

const CALLBACK = 'http://127.0.0.1:1455/auth/callback?code=secret-code&state=s1'

describe('粘回回调地址的路由', () => {
  it('交给登录去认，回的结果里没有粘回的地址和授权码', async () => {
    const ok = app(async () => {})
    expect(await ok.post({ url: CALLBACK })).toEqual({ ok: true })
    expect(ok.pasted).toEqual([CALLBACK])
    const refused = app(async () => {
      throw new Error('这个地址不属于这次登录')
    })
    const reply = await refused.post({ url: CALLBACK })
    expect(reply).toEqual({ ok: false, error: '这个地址不属于这次登录' })
    expect(JSON.stringify(reply)).not.toContain('secret-code')
  })

  it('没有地址或太长：不交给登录', async () => {
    const { post, pasted } = app(async () => {})
    expect(await post({})).toMatchObject({ ok: false })
    expect(await post({ url: 'x'.repeat(9000) })).toMatchObject({ ok: false })
    expect(pasted).toEqual([])
  })
})
