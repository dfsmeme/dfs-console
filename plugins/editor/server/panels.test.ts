import { PLUGIN_TOKEN_HEADER } from '@dfs/contracts'
import { describe, expect, it } from 'vitest'
import { HostClient } from './host-client.ts'
import { NO_PROJECT_ID, panelRoutes, STANDALONE_PANELS, storyboardPanels } from './panels.ts'

const PROJECT = 'prj_01JBQ7Z8J3X6V2M4N5P6Q7R8S9'
const PANEL = { id: 'hook', name: '开场', voiceover: '第一句', visual: '桌面' }

function hostReplying(reply: (url: string, init: RequestInit) => Response) {
  const calls: { url: string; token: string | null }[] = []
  const fetch = (async (input: string, init: RequestInit = {}) => {
    calls.push({ url: String(input), token: new Headers(init.headers).get(PLUGIN_TOKEN_HEADER) })
    return reply(String(input), init)
  }) as typeof globalThis.fetch
  return { host: new HostClient({ hostUrl: 'http://host/', token: 't', fetch }), calls }
}

describe('从分镜插件取分镜', () => {
  it('经工作台转给这个项目的分镜插件', async () => {
    const { host, calls } = hostReplying(() => Response.json({ panels: [PANEL] }))
    expect(await storyboardPanels(host, async () => PROJECT)()).toEqual({ ok: true, panels: [PANEL] })
    expect(calls).toEqual([{ url: `http://host/host/projects/${PROJECT}/plugins/storyboard/api/panels`, token: 't' }])
  })

  it('单独运行、没有项目 ID 时不再试', async () => {
    expect(await storyboardPanels(null, async () => PROJECT)()).toEqual({
      ok: false,
      error: STANDALONE_PANELS(),
      retry: false,
    })
    const { host } = hostReplying(() => Response.json({ panels: [] }))
    expect(await storyboardPanels(host, async () => null)()).toEqual({
      ok: false,
      error: NO_PROJECT_ID(),
      retry: false,
    })
  })

  it('插件停了、回的格式不对时写明，过一会再试', async () => {
    const down = hostReplying(() => Response.json({ error: '插件没在运行' }, { status: 502 }))
    expect(await storyboardPanels(down.host, async () => PROJECT)()).toEqual({
      ok: false,
      error: '分镜读取失败：插件没在运行',
      retry: true,
    })
    const odd = hostReplying(() => Response.json({ panels: [{ id: 1 }] }))
    expect(await storyboardPanels(odd.host, async () => PROJECT)()).toMatchObject({ ok: false, retry: true })
  })

  it('接口不缓存', async () => {
    const res = await panelRoutes(async () => ({ ok: true, panels: [PANEL] })).request('/')
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(await res.json()).toEqual({ ok: true, panels: [PANEL] })
  })
})
