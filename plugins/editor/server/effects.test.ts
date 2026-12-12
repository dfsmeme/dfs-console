import { newEffectId } from '@dfs/contracts'
import { describe, expect, it } from 'vitest'
import { effectRoutes } from './effects.ts'
import { HostClient } from './host-client.ts'

function hostWith(reply: (url: string) => Response) {
  const asked: string[] = []
  const host = new HostClient({
    hostUrl: 'http://host',
    token: 't',
    fetch: async (input) => {
      asked.push(String(input))
      return reply(String(input))
    },
  })
  return { host, asked }
}

describe('剪辑转发效果库', () => {
  it('列出效果库里的效果，封面照转', async () => {
    const id = newEffectId()
    const effect = { id, name: 'card-story', summary: '卡片叠上来', cover: true }
    const { host, asked } = hostWith((url) =>
      url.endsWith('/cover')
        ? new Response('png', { headers: { 'content-type': 'image/png' } })
        : Response.json({ effects: [effect] }),
    )
    const routes = effectRoutes(host)
    expect(await (await routes.request('/')).json()).toEqual({ ok: true, error: null, effects: [effect] })
    const cover = await routes.request(`/${id}/cover`)
    expect(cover.status).toBe(200)
    expect(cover.headers.get('content-type')).toBe('image/png')
    expect(asked.every((url) => url.includes('/styles/'))).toBe(true)
  })

  it('不在工作台里、效果库出错、格式不对时写明原因，封面不给', async () => {
    const alone = (await (await effectRoutes(null).request('/')).json()) as { error: string }
    expect(alone).toMatchObject({ ok: false, effects: [] })
    expect(alone.error).toContain('工作台')
    const broken = hostWith(() => Response.json({ error: '挂了' }, { status: 500 }))
    expect(await (await effectRoutes(broken.host).request('/')).json()).toMatchObject({
      ok: false,
      error: '无法连接效果库：挂了',
    })
    const odd = hostWith(() => Response.json({ list: [] }))
    expect(await (await effectRoutes(odd.host).request('/')).json()).toMatchObject({
      ok: false,
      error: '效果库返回的格式错误',
    })
    expect((await effectRoutes(null).request(`/${newEffectId()}/cover`)).status).toBe(204)
    expect((await effectRoutes(odd.host).request('/../x/cover')).status).not.toBe(200)
  })
})
