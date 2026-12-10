import {
  STORYBOARD_BUILDS_PATH,
  STORYBOARD_PANELS_PATH,
  STORYBOARD_STYLE_USES_PATH,
  StoryboardPanelBriefs,
} from '@dfs/contracts'
import { afterEach, describe, expect, it } from 'vitest'
import { publicOrigin } from './app.ts'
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

describe('画面稿的响应', () => {
  it('CSP 默认全禁，图和字体只放行本插件的媒体地址，不执行脚本', async () => {
    const s = started()
    const res = await get(s, '/api/frames/hub1_s1', {
      'x-forwarded-host': 'box.tail.ts.net',
      'x-forwarded-proto': 'https',
    })
    const csp = res.headers.get('content-security-policy') ?? ''
    expect(csp.split('; ')).toEqual([
      "default-src 'none'",
      'img-src https://box.tail.ts.net/api/media/',
      'font-src https://box.tail.ts.net/api/media/',
      "style-src 'unsafe-inline'",
      "base-uri 'none'",
      "form-action 'none'",
      "frame-ancestors 'self'",
      'sandbox allow-same-origin',
    ])
    expect(csp).not.toContain('allow-scripts')
  })

  it('来源的主机名不对时一张图也不放行，拼不进 CSP', () => {
    const origin = (host: string) => publicOrigin(new Request('http://x/', { headers: { 'x-forwarded-host': host } }))
    expect(origin("a; script-src 'unsafe-inline'")).toBeNull()
    expect(origin('a b')).toBeNull()
    expect(origin('[::1]:9010')).toBe('http://[::1]:9010')
    expect(origin('127.0.0.1:9010')).toBe('http://127.0.0.1:9010')
  })

  it('没有这一段回 404', async () => {
    expect((await get(started(), '/api/frames/nope')).status).toBe(404)
  })
})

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

  it('给别的插件的：关联着哪些风格、做到哪一版', async () => {
    const s = started()
    expect(await (await get(s, `/${STORYBOARD_STYLE_USES_PATH}`)).json()).toEqual({ styles: [] })
    expect(await (await get(s, `/${STORYBOARD_BUILDS_PATH}`)).json()).toEqual({ builds: [] })
    const { panels } = StoryboardPanelBriefs.parse(await (await get(s, `/${STORYBOARD_PANELS_PATH}`)).json())
    expect(panels.map(({ id }) => id)).toEqual(['hub1', 'hub2'])
    expect(Object.keys(panels[0] ?? {})).toEqual(['id', 'name', 'voiceover', 'visual', 'shots'])
    expect(panels[0]?.shots).toEqual([{ id: 'hub1_s1', number: '1.1', voiceover: '这个对话框已经变成了一个神经中枢' }])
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

  it('截图带上点中的框，框里的字转义', async () => {
    const s = started()
    const boxes = [{ x: 10, y: 20, width: 30, height: 40, label: '<b>1' }, { x: 'bad' }]
    expect(await (await post(s, '/api/snapshots', { shot: 'hub1_s1', boxes })).json()).toMatchObject({
      ok: true,
      mimeType: 'image/jpeg',
    })
    const html = s.snapshots.requests[0]?.html ?? ''
    expect(html).toContain('left:10px;top:20px;width:30px;height:40px')
    expect(html).toContain('&#60;b&#62;1')
    s.snapshots.available = false
    expect(await (await post(s, '/api/snapshots', { shot: 'hub1_s1' })).json()).toMatchObject({ ok: false })
  })
})
