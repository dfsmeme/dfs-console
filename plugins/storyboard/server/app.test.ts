import { STORYBOARD_BRIEF_PATH, STORYBOARD_PANELS_PATH, StoryboardBrief, StoryboardPanelBriefs } from '@dfs/contracts'
import { afterEach, describe, expect, it } from 'vitest'
import { createApp } from './app.ts'
import { ShotListClient } from './host-client.ts'
import { agent, cleanTempDirs, HUB, STYLE_A, STYLE_B, setup } from './testing.ts'

afterEach(cleanTempDirs)

function started() {
  const s = setup()
  agent(s, [structuredClone(HUB)])
  return s
}

const get = (s: ReturnType<typeof setup>, url: string, headers: Record<string, string> = {}) =>
  s.app.fetch(new Request(`http://127.0.0.1:4730${url}`, { headers }))
const post = (s: ReturnType<typeof setup>, url: string, body: unknown) =>
  s.app.fetch(new Request(`http://127.0.0.1:4730${url}`, { method: 'POST', body: JSON.stringify(body) }))

describe('接口', () => {
  it('风格显示的封面转给风格插件取（不自己挑），带沙箱；没有可显示的、ID 不对回 204', async () => {
    const s = started()
    s.host.addStyle(STYLE_A, '杂志', '深底', false, 0, true).addStyle(STYLE_B, '白纸', '白底')
    const res = await get(s, `/api/styles/${STYLE_A}/cover?v=1`)
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('image/png')
    expect(res.headers.get('content-security-policy')).toBe('sandbox')
    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
    expect(s.host.requests).toContain(`GET /host/plugins/styles/api/styles/${STYLE_A}/shown-cover`)
    expect((await get(s, `/api/styles/${STYLE_B}/cover`)).status).toBe(204)
    expect((await get(s, '/api/styles/..%2Fapi%2Fstyles/cover')).status).toBe(204)
  })

  it('挑素材之前先问素材库连不连得上（经工作台，没起来的由工作台先起），不再自己列素材', async () => {
    const s = started()
    expect(await (await get(s, '/api/library')).json()).toEqual({ ok: true, error: null })
    expect(s.host.requests.at(-1)).toBe('GET /host/plugins/assets/api/health')
    s.host.libraryDown = true
    const down = (await (await get(s, '/api/library?q=04')).json()) as { ok: boolean; error: string }
    expect(down.ok).toBe(false)
    expect(down.error).toMatch(/^无法连接素材库/)
    expect(s.host.requests.some((url) => url.includes('/api/assets?'))).toBe(false)
  })

  it('配图素材那一段开头的一帧转给素材插件取，取不到回 204', async () => {
    const s = started()
    s.host.addAsset('ast_01ARYZ6S41TSV4RRFFQ69G5FAB', '04.mp4', null, 'screen', 100)
    const res = await get(s, '/api/library/ast_01ARYZ6S41TSV4RRFFQ69G5FAB/frame?t=239.5')
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('image/jpeg')
    expect(s.host.requests.at(-1)).toMatch(/\/api\/assets\/ast_01ARYZ6S41TSV4RRFFQ69G5FAB\/frame\?t=239\.5&w=\d+$/)
    expect((await get(s, '/api/library/ast_01ARYZ6S41TSV4RRFFQ69G5FAZ/frame?t=1')).status).toBe(204)
  })

  it('配图素材在弹层里播：转给素材插件，先压缩版、没有时原片，带着 Range', async () => {
    const s = started()
    const id = 'ast_01ARYZ6S41TSV4RRFFQ69G5FAB'
    s.host.addAsset(id, '04.mp4', null, 'screen', 100)
    const original = await get(s, `/api/library/${id}/media`, { range: 'bytes=0-' })
    expect(original.status).toBe(206)
    expect(original.headers.get('content-range')).toBe('bytes 0-2/3')
    expect(original.headers.get('content-security-policy')).toBe('sandbox')
    expect(s.host.requests.filter((line) => !line.startsWith('GET '))).toEqual([
      `/host/plugins/assets/api/assets/${id}/preview bytes=0-`,
      `/host/plugins/assets/api/assets/${id}/file bytes=0-`,
    ])
    s.host.previews.add(id)
    expect((await get(s, `/api/library/${id}/media`)).headers.get('content-type')).toBe('video/mp4')
    expect(s.host.requests.at(-1)).toBe(`/host/plugins/assets/api/assets/${id}/preview `)
    expect((await get(s, '/api/library/ast_01ARYZ6S41TSV4RRFFQ69G5FAZ/media')).status).toBe(204)
  })

  it('给别的插件的：每条分镜、给镜头表的整份', async () => {
    const s = started()
    expect((await get(s, '/api/builds')).status).toBe(404)
    const { panels } = StoryboardPanelBriefs.parse(await (await get(s, `/${STORYBOARD_PANELS_PATH}`)).json())
    expect(panels.map(({ id }) => id)).toEqual(['hub1', 'hub2'])
    expect(Object.keys(panels[0] ?? {})).toEqual(['id', 'name', 'voiceover', 'visual', 'lines'])
    const brief = StoryboardBrief.parse(await (await get(s, `/${STORYBOARD_BRIEF_PATH}`)).json())
    expect(brief.problem).toBeNull()
    expect(brief.panels.map((panel) => panel.lines.map((line) => line.text))).toEqual([
      ['这个对话框已经变成了一个神经中枢'],
      ['一边连接飞书云文档', '多维表格'],
    ])
    expect(brief.revision).toBeGreaterThan(0)
  })

  it('写入回整份的状态，格式不对回 400', async () => {
    const s = started()
    const res = await post(s, '/api/storyboard/ops', {
      ops: [{ op: 'update_panel', id: 'hub1', name: '新名字' }],
      label: '改了名字',
    })
    expect(await res.json()).toMatchObject({ ok: true, state: { panels: [{ name: '新名字' }, { name: '神经中枢' }] } })
    expect((await post(s, '/api/storyboard/ops', { ops: 'x' })).status).toBe(400)
    expect((await post(s, '/api/storyboard/ops', { ops: [null] })).status).toBe(400)
    expect((await post(s, '/api/turn-undo', {})).status).toBe(400)
  })
})

describe('分镜落在哪几个镜头', () => {
  const brief = {
    shots: [
      {
        id: 'shot_a',
        number: 1,
        lines: ['l1'],
        voiceover: '一',
        panels: ['p1'],
        seconds: 2,
        time: { start: 0, end: 2, estimated: false, spans: [{ panel: 'p1', start: 0, end: 2 }] },
        thumb: 'k=abc123&w=112',
      },
      { id: 'shot_b', number: 2, lines: ['l2'], voiceover: '二', panels: ['p1', 'p2'], seconds: null },
    ],
    motions: [],
    panels: [],
    problem: null,
  }

  function withShotList(answer: () => Response, projectId: string | null = 'prj_demo') {
    const s = setup()
    const asked: string[] = []
    const fetcher: typeof fetch = async (input) => {
      const url = new URL(String(input))
      asked.push(url.pathname + url.search)
      return answer()
    }
    const shotList = new ShotListClient({ hostUrl: 'http://127.0.0.1:1', token: 'token', fetch: fetcher }, projectId)
    const app = createApp({ service: s.service, library: s.library, media: s.media, shotList })
    return { app, asked }
  }

  it('经工作台读本项目的镜头表，回每个镜头的序号、口播、起止和落在哪几条', async () => {
    const { app, asked } = withShotList(() => Response.json(brief))
    const res = await app.fetch(new Request('http://127.0.0.1:4730/api/shots'))
    expect(await res.json()).toEqual({
      ok: true,
      shots: [
        {
          id: 'shot_a',
          number: 1,
          panels: ['p1'],
          voice: '一',
          time: brief.shots[0]?.time,
          thumb: 'k=abc123&w=112',
        },
        { id: 'shot_b', number: 2, panels: ['p1', 'p2'], voice: '二', time: null, thumb: null },
      ],
    })
    expect(asked).toEqual(['/host/projects/prj_demo/plugins/shotlist/api/shots'])
  })

  it('镜头的小图经工作台转过来，没截好、参数不对时不给图', async () => {
    const png = () => new Response('png', { headers: { 'content-type': 'image/png' } })
    const thumb = (app: ReturnType<typeof createApp>, path: string) =>
      app.fetch(new Request(`http://127.0.0.1:4730/api/shots/${path}`))
    const ready = withShotList(png)
    const res = await thumb(ready.app, 'shot_a/thumb?k=abc123&w=112')
    expect([res.status, res.headers.get('content-type')]).toEqual([200, 'image/png'])
    expect(ready.asked).toEqual(['/host/projects/prj_demo/plugins/shotlist/api/frames/shot_a/thumb?k=abc123&w=112'])
    for (const bad of [
      'shot_a/thumb',
      'shot_a/thumb?k=../x&w=112',
      'shot_a/thumb?k=abc123&w=0',
      '..%2Fx/thumb?k=abc&w=9',
    ])
      expect((await thumb(ready.app, bad)).status).toBe(204)
    expect(ready.asked).toHaveLength(1)
    const pending = withShotList(() => new Response(null, { status: 202 }))
    expect((await thumb(pending.app, 'shot_a/thumb?k=abc123&w=112')).status).toBe(204)
  })

  it('镜头表没起来、回的不对、不在工作台里时回 ok: false 和原因', async () => {
    const read = async (app: ReturnType<typeof createApp>) =>
      (await app.fetch(new Request('http://127.0.0.1:4730/api/shots'))).json()
    expect(await read(withShotList(() => new Response('no', { status: 502 })).app)).toMatchObject({ ok: false })
    expect(await read(withShotList(() => Response.json({ shots: 'x' })).app)).toMatchObject({ ok: false })
    expect(await read(withShotList(() => Response.json(brief), null).app)).toMatchObject({ ok: false })
    expect(await read(setup().app)).toMatchObject({ ok: false })
  })
})
