import { HOST_PROJECTS_PATH, hostPluginPath, type MainStyleState, STORYBOARD_MAIN_STYLE_PATH } from '@dfs/contracts'
import { describe, expect, it } from 'vitest'
import { HostClient } from './host-client.ts'
import { ProjectStyle, projectStyleRoutes } from './project-style.ts'

const PROJECT = 'prj_01J00000000000000000000001'
const STYLE = 'sty_01J0000000000000000000000A'
const OWNER = 'thr_1'
const STATE: MainStyleState = {
  version: 3,
  main: null,
  noMain: false,
  freedom: 'balanced',
  brandIds: [],
  inheritedFrom: { name: '002' },
  panels: 4,
  readOnly: null,
}

function routesWith(storyboard: (init: RequestInit) => Response) {
  const asked: { url: string; body: unknown }[] = []
  const host = new HostClient({
    hostUrl: 'http://host',
    token: 't',
    fetch: (async (url: string, init: RequestInit = {}) => {
      const path = url.slice('http://host'.length)
      asked.push({ url: path, body: init.body ? JSON.parse(String(init.body)) : null })
      if (path === HOST_PROJECTS_PATH)
        return Response.json({ projects: [{ id: PROJECT, name: '001_sample', title: null }] })
      if (path.startsWith(hostPluginPath(PROJECT, 'storyboard', STORYBOARD_MAIN_STYLE_PATH))) return storyboard(init)
      return new Response('没有', { status: 404 })
    }) as typeof fetch,
  })
  return { app: projectStyleRoutes(new ProjectStyle(host)), asked }
}

describe('在项目里设项目风格（0178）', () => {
  it('读项目的主风格带上项目名字，按会话转给分镜', async () => {
    const { app, asked } = routesWith(() => Response.json(STATE))
    const res = await app.request(`/project-style?project=${PROJECT}&owner=${OWNER}`)
    expect(await res.json()).toEqual({ ok: true, state: STATE, project: { name: '001_sample', dir: null } })
    expect(asked.some(({ url }) => url.endsWith(`${STORYBOARD_MAIN_STYLE_PATH}?owner=${OWNER}`))).toBe(true)
  })

  it('分镜读不到时写明原因', async () => {
    const { app } = routesWith(() => new Response('坏了', { status: 502 }))
    const body = await (await app.request(`/project-style?project=${PROJECT}`)).json()
    expect(body).toMatchObject({ ok: false, error: '项目分镜表读取失败：status 502' })
  })

  it('设的时候原样转给分镜，回它的答案', async () => {
    const answer = { ok: true, state: { ...STATE, main: STYLE } }
    const { app, asked } = routesWith(() => Response.json(answer))
    const res = await app.request(`/project-style?project=${PROJECT}&owner=${OWNER}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ main: STYLE, freedom: 'strict', version: 3 }),
    })
    expect(await res.json()).toEqual(answer)
    expect(asked.at(-1)?.body).toEqual({ main: STYLE, freedom: 'strict', version: 3 })
  })

  it('分镜没答时写项目风格设置失败', async () => {
    const { app } = routesWith(() => new Response('坏了', { status: 500 }))
    const res = await app.request(`/project-style?project=${PROJECT}`, {
      method: 'POST',
      body: JSON.stringify({ main: STYLE, freedom: 'balanced', version: 0 }),
    })
    expect(await res.json()).toMatchObject({
      ok: false,
      conflict: false,
      error: '项目风格设置失败：status 500',
      state: null,
    })
  })

  it('项目 ID 不对回 400', async () => {
    const { app } = routesWith(() => Response.json(STATE))
    expect((await app.request('/project-style?project=x')).status).toBe(400)
  })
})
