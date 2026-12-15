import { SHOTLIST_SHOTS_PATH, ShotListBrief } from '@dfs/contracts'
import { afterEach, describe, expect, it } from 'vitest'
import { publicOrigin } from './app.ts'
import { agent, cleanTempDirs, EFFECT_A, HUB, type Setup, setup } from './testing.ts'

afterEach(cleanTempDirs)

async function started() {
  const s = await setup()
  await agent(s, [structuredClone(HUB)])
  return s
}

const get = (s: Setup, url: string, headers: Record<string, string> = {}) =>
  s.app.fetch(new Request(`http://127.0.0.1${url}`, { headers }))
const post = (s: Setup, url: string, body: unknown) =>
  s.app.fetch(new Request(`http://127.0.0.1${url}`, { method: 'POST', body: JSON.stringify(body) }))

describe('画面稿的响应', () => {
  it('CSP 默认全禁，图和字体只放行本插件的媒体地址，不执行脚本', async () => {
    const s = await started()
    const res = await get(s, '/api/frames/s1', {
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
    expect((await get(await started(), '/api/frames/nope')).status).toBe(404)
  })
})

describe('接口', () => {
  it('效果的封面和列表转给风格插件取', async () => {
    const s = await started()
    s.host.addEffect(EFFECT_A, '卡片故事')
    expect(await (await get(s, '/api/effects')).json()).toMatchObject({ ok: true, effects: [{ id: EFFECT_A }] })
    const res = await get(s, `/api/effects/${EFFECT_A}/cover`)
    expect(res.status).toBe(200)
    expect(res.headers.get('content-security-policy')).toBe('sandbox')
  })

  it('挑素材之前先问素材库连不连得上（经工作台，没起来的由工作台先起），不再自己列素材', async () => {
    const s = await started()
    expect(await (await get(s, '/api/library')).json()).toEqual({ ok: true, error: null })
    expect(s.host.requests.at(-1)).toBe('GET /host/plugins/assets/api/health')
    s.host.libraryDown = true
    const down = (await (await get(s, '/api/library?q=04')).json()) as { ok: boolean; error: string }
    expect(down.ok).toBe(false)
    expect(down.error).toMatch(/^无法连接素材库/)
    expect(s.host.requests.some((url) => url.includes('/api/assets?'))).toBe(false)
  })

  it('配图素材那一段开头的一帧转给素材插件取，取不到回 204', async () => {
    const s = await started()
    s.host.addAsset('ast_01ARYZ6S41TSV4RRFFQ69G5FAB', '04.mp4', null, 'screen', 100)
    const res = await get(s, '/api/library/ast_01ARYZ6S41TSV4RRFFQ69G5FAB/frame?t=239.5')
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('image/jpeg')
    expect(s.host.requests.at(-1)).toMatch(/\/api\/assets\/ast_01ARYZ6S41TSV4RRFFQ69G5FAB\/frame\?t=239\.5&w=\d+$/)
    expect((await get(s, '/api/library/ast_01ARYZ6S41TSV4RRFFQ69G5FAZ/frame?t=1')).status).toBe(204)
  })

  it('配图素材在弹层里播：转给素材插件，先压缩版、没有时原片，带着 Range', async () => {
    const s = await started()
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

  it('给别的插件的：镜头的顺序、对着的口播、跨了哪几条，和动效', async () => {
    const s = await started()
    await agent(s, [{ op: 'add_motions', motions: [{ id: 'm1', from: 's1', to: 's2', text: '缩成对话框' }] }])
    const brief = ShotListBrief.parse(await (await get(s, `/${SHOTLIST_SHOTS_PATH}`)).json())
    const first = brief.shots[0]?.time
    expect(first?.end).toBeGreaterThan(0)
    expect(brief.shots).toEqual([
      {
        id: 's1',
        number: 1,
        lines: ['l1'],
        voiceover: '这个对话框已经变成了一个神经中枢',
        panels: ['hub1'],
        seconds: null,
        time: { start: 0, end: first?.end, estimated: false, spans: [{ panel: 'hub1', start: 0, end: first?.end }] },
        thumb: expect.stringMatching(/^k=[0-9a-f]+&w=\d+$/),
      },
      {
        id: 's2',
        number: 2,
        lines: ['l2', 'l3'],
        voiceover: '一边连接飞书云文档\n多维表格',
        panels: ['hub2'],
        seconds: null,
        time: expect.objectContaining({ start: first?.end }),
        thumb: expect.stringMatching(/^k=/),
      },
    ])
    expect(brief.motions).toEqual([{ id: 'm1', from: 's1', to: 's2', text: '缩成对话框' }])
    expect(brief.panels).toEqual([
      { id: 'hub1', number: 1, name: '神经中枢' },
      { id: 'hub2', number: 2, name: '连接' },
    ])
    expect(brief.problem).toBeNull()
  })

  it('写入回整份的状态，格式不对回 400', async () => {
    const s = await started()
    const res = await post(s, '/api/shotlist/ops', {
      ops: [{ op: 'update_shot', id: 's1', seconds: null, lines: ['l1'], html: '<p>新</p>' }],
      label: '改了关键帧',
    })
    expect(await res.json()).toMatchObject({ ok: true, state: { shots: [{ id: 's1', version: 2 }, { id: 's2' }] } })
    expect((await post(s, '/api/shotlist/ops', { ops: 'x' })).status).toBe(400)
    expect((await post(s, '/api/shotlist/ops', { ops: [null] })).status).toBe(400)
    expect((await post(s, '/api/turn-undo', {})).status).toBe(400)
  })

  it('截图带上点中的框，框里的字转义', async () => {
    const s = await started()
    const boxes = [{ x: 10, y: 20, width: 30, height: 40, label: '<b>1' }, { x: 'bad' }]
    expect(await (await post(s, '/api/snapshots', { shot: 's1', boxes })).json()).toMatchObject({
      ok: true,
      mimeType: 'image/jpeg',
    })
    const html = s.snapshots.requests[0]?.html ?? ''
    expect(html).toContain('left:10px;top:20px;width:30px;height:40px')
    expect(html).toContain('&#60;b&#62;1')
    s.snapshots.available = false
    expect(await (await post(s, '/api/snapshots', { shot: 's1' })).json()).toMatchObject({ ok: false })
  })

  it('素材没加载完时不给图，写明缺哪个、是暂时的', async () => {
    const s = await started()
    s.snapshots.late = ['http://frame.invalid/api/media/x.png']
    const answer = await (await post(s, '/api/snapshots', { shot: 's1' })).json()
    expect(answer).toMatchObject({ ok: false, temporary: true })
    expect(answer).toMatchObject({ error: expect.stringContaining('还没加载完') })
    expect(answer).not.toHaveProperty('data')
  })
})
