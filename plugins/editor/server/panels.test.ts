import { PLUGIN_TOKEN_HEADER } from '@dfs/contracts'
import { describe, expect, it } from 'vitest'
import { HostClient } from './host-client.ts'
import { NO_PROJECT_ID, panelRoutes, STANDALONE_PANELS, storyboardPanels } from './panels.ts'

const PROJECT = 'prj_01JBQ7Z8J3X6V2M4N5P6Q7R8S9'
const PANEL = { id: 'hook', name: '开场', voiceover: '第一句', visual: '桌面', lines: [] }
const SHOT = { id: 'shot1', number: 1, lines: ['l1'], voiceover: '第一句', panels: ['hook'], seconds: null }
const MOTION = { id: 'm1', from: 'shot1', to: 'shot1', text: '推近' }
const SHOT_LIST = { shots: [SHOT], motions: [MOTION], panels: [{ id: 'hook', number: 1, name: '开场' }], problem: null }
const BOARD = { panels: [PANEL], shots: [SHOT], motions: [MOTION], shotsProblem: null }

function byPlugin(url: string) {
  return url.includes('/plugins/shotlist/') ? Response.json(SHOT_LIST) : Response.json({ panels: [PANEL] })
}

function hostReplying(reply: (url: string, init: RequestInit) => Response) {
  const calls: { url: string; token: string | null }[] = []
  const fetch = (async (input: string, init: RequestInit = {}) => {
    calls.push({ url: String(input), token: new Headers(init.headers).get(PLUGIN_TOKEN_HEADER) })
    return reply(String(input), init)
  }) as typeof globalThis.fetch
  return { host: new HostClient({ hostUrl: 'http://host/', token: 't', fetch }), calls }
}

describe('从分镜表和镜头表取标尺用的数据', () => {
  it('经工作台转给这个项目的分镜表和镜头表', async () => {
    const { host, calls } = hostReplying(byPlugin)
    expect(await storyboardPanels(host, async () => PROJECT)()).toEqual({ ok: true, board: BOARD })
    expect(calls).toEqual([
      { url: `http://host/host/projects/${PROJECT}/plugins/shotlist/api/shots`, token: 't' },
      { url: `http://host/host/projects/${PROJECT}/plugins/storyboard/api/panels`, token: 't' },
    ])
  })

  it('镜头表连不上时分镜照给，写明镜头表的原因', async () => {
    const { host } = hostReplying((url) =>
      url.includes('/plugins/shotlist/')
        ? Response.json({ error: '插件没在运行' }, { status: 502 })
        : Response.json({ panels: [PANEL] }),
    )
    expect(await storyboardPanels(host, async () => PROJECT)()).toEqual({
      ok: true,
      board: { panels: [PANEL], shots: [], motions: [], shotsProblem: '镜头表读取失败：插件没在运行' },
    })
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
    const res = await panelRoutes(async () => ({ ok: true, board: BOARD })).request('/')
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(await res.json()).toEqual({ ok: true, board: BOARD })
  })
})
