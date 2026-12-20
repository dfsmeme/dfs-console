import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import type { ServerResponse } from 'node:http'
import { hostname } from 'node:os'
import { join } from 'node:path'
import { EDITOR_PLUGIN_ID, PluginId, PROJECT_ENGINE_PATH } from '@dfs/contracts'
import { maintenanceText } from '@dfs/contracts/write-guard'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import type {
  AddProjectResponse,
  ConsoleEvent,
  DeviceSummary,
  OpenProjectResponse,
  PairingOffer,
  PluginStatus,
  ProjectList,
} from '../shared/api.ts'
import { CONSOLE_API_VERSION } from '../shared/build.ts'
import { SESSION_COOKIE } from './cookies.ts'
import * as development from './dev-version.ts'
import { revokeDevice } from './devices.ts'
import { IdleCheck } from './idle.ts'
import type { LocalService } from './local-service.ts'
import { issuePairingCode } from './pairing-codes.ts'
import { PROJECT_FILE } from './projects.ts'
import {
  connectWebSocket,
  echoGlobalPlugin,
  echoPlugin,
  FakeProvider,
  makeVideoRepo,
  openEventClient,
  startHttpServer,
  startTestConsole,
  type TestConsole,
  until,
  writeJson,
} from './testing.ts'

let c: TestConsole

beforeEach(async () => {
  c = await startTestConsole({ plugins: [echoPlugin()] })
})

afterEach(async () => {
  await c.close()
})

async function pair(headers: Record<string, string> = {}) {
  const { code } = issuePairingCode(c.db)
  const res = await fetch(`${c.origin}/api/pair`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) Chrome/142.0',
      ...headers,
    },
    body: JSON.stringify({ token: code }),
  })
  const setCookie = res.headers.get('set-cookie') ?? ''
  return { res, code, setCookie, cookie: setCookie.split(';')[0] }
}

function get(path: string, cookie?: string, headers: Record<string, string> = {}) {
  return fetch(`${c.origin}${path}`, { headers: { ...(cookie ? { cookie } : {}), ...headers } })
}

function post(path: string, cookie: string, body?: unknown, headers: Record<string, string> = {}) {
  return fetch(`${c.origin}${path}`, {
    method: 'POST',
    headers: { cookie, 'content-type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}

async function openProject(cookie: string, path = '003_test') {
  const dir = makeVideoRepo(c.root, path)
  const { id } = (await (await post('/api/projects', cookie, { path: dir })).json()) as { id: string }
  const opened = (await (await post(`/api/projects/${id}/open`, cookie)).json()) as OpenProjectResponse
  await until(() => {
    const status = c.host.status(id, 'echo')
    if (status?.state === 'failed') throw new Error([status.reason, ...status.logTail].join('\n'))
    return status?.state === 'running'
  })
  return { id, opened }
}

describe('没有会话', () => {
  it('页面请求给出"需要配对"页，写明怎么拿链接', async () => {
    const res = await get('/', undefined, { accept: 'text/html', 'accept-language': 'zh-CN' })
    expect(res.status).toBe(401)
    const html = await res.text()
    expect(html).toContain('需要配对')
    expect(html).toContain('pnpm pair')
  })

  it.each(['/api/projects', '/api/health', '/api/events', '/api/devices'])('接口 %s 一律 401', async (path) => {
    const res = await get(path)
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ error: '需要配对' })
  })

  it('Vite 的模块请求和插件转发也拒绝', async () => {
    expect((await get('/src/main.tsx')).status).toBe(401)
    expect((await get('/@vite/client')).status).toBe(401)
    expect((await get('/projects/prj_01ARYZ6S41TSV4RRFFQ69G5FAV/plugins/echo/')).status).toBe(401)
  })

  it('WebSocket 升级也拒绝', async () => {
    const socket = await connectWebSocket(`${c.origin}/`, { 'sec-websocket-protocol': 'vite-hmr' })
    expect(socket.status).toBe(401)
    expect(c.webUpgrades).toHaveLength(0)
  })

  it('错的、撤销的会话 Cookie 不算', async () => {
    expect((await get('/api/health', `${SESSION_COOKIE}=nope`)).status).toBe(401)
  })

  it('配对页不用会话', async () => {
    const res = await get('/pair', undefined, { accept: 'text/html' })
    expect(res.status).toBe(200)
    expect(await res.text()).toContain("fetch('/api/pair'")
  })

  it('已经配对过的设备打开配对页：写明配对过了、给回工作台的链接，不拿配对码去换', async () => {
    const { cookie } = await pair()
    const res = await get('/pair', cookie, { accept: 'text/html', 'accept-language': 'zh-CN' })
    expect(res.status).toBe(200)
    const html = await res.text()
    expect(html).toContain('这台设备已配对')
    expect(html).toContain('href="/"')
    expect(html).not.toContain("fetch('/api/pair'")
    expect(html).not.toContain('配对失败')
  })
})

describe('配对', () => {
  it('配对码换到会话 Cookie，之后直接能用', async () => {
    const { res, setCookie, cookie } = await pair()
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ ok: true, device: { name: expect.any(String) } })
    expect(setCookie).toMatch(
      new RegExp(`^${SESSION_COOKIE}=[A-Za-z0-9_-]{43}; Path=/; Max-Age=34560000; HttpOnly; SameSite=Lax$`),
    )
    expect(await (await get('/api/health', cookie)).json()).toEqual({ ok: true, name: 'console' })
    const page = await get('/', cookie, { accept: 'text/html' })
    expect(page.status).toBe(200)
    expect(await page.text()).toContain('界面')
  })

  it('配对链接只能用一次', async () => {
    const { code } = await pair()
    const again = await fetch(`${c.origin}/api/pair`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: code }),
    })
    expect(again.status).toBe(200)
    expect(await again.json()).toEqual({ ok: false, error: '配对链接或配对码已使用' })
    expect(again.headers.get('set-cookie')).toBeNull()
  })

  it('配对码写成分组、小写、带空格也认，用过一次就作废', async () => {
    const { code } = issuePairingCode(c.db)
    const typed = ` ${code.slice(0, 4).toLowerCase()}-${code.slice(4, 8)} ${code.slice(8)} `
    const send = () =>
      fetch(`${c.origin}/api/pair`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ token: typed }),
      })
    expect(await (await send()).json()).toMatchObject({ ok: true })
    expect(await (await send()).json()).toEqual({ ok: false, error: '配对链接或配对码已使用' })
  })

  it('按会话停止的旧页面在进入停止路由前收到换版提示', async () => {
    const { cookie } = await pair()
    const path = '/api/threads/missing/stop'
    const stale = await post(path, cookie, undefined, { 'x-dfs-page-api': 'console=1;assets=1' })
    expect(stale.status).toBe(409)
    expect(await stale.json()).toMatchObject({ code: 'stale-page' })
    const current = { 'x-dfs-page-api': `console=${CONSOLE_API_VERSION};assets=99` }
    expect((await post(path, cookie, undefined, current)).status).toBe(404)
    expect((await post(path, cookie)).status).toBe(404)
  })

  it('旧页面的写请求回 409 不执行；同一个写请求 ID 重发只执行一次', async () => {
    const { cookie } = await pair()
    const codes = () => (c.db.prepare('SELECT COUNT(*) AS n FROM pairing_codes').get() as { n: number }).n
    const before = codes()
    const stale = await post('/api/devices/pair', cookie, undefined, { 'x-dfs-page-api': 'console=0' })
    expect(stale.status).toBe(409)
    expect(await stale.json()).toMatchObject({ code: 'stale-page' })
    expect(codes()).toBe(before)
    const once = { 'x-dfs-page-api': `console=${CONSOLE_API_VERSION}`, 'x-dfs-write-id': 'w-pair-0001' }
    const first = await (await post('/api/devices/pair', cookie, undefined, once)).json()
    const again = await (await post('/api/devices/pair', cookie, undefined, once)).json()
    expect(again).toEqual(first)
    expect(codes()).toBe(before + 1)
  })

  it('已配对的设备生成配对新设备用的链接和配对码（本机的不出二维码），码能给别的设备用', async () => {
    const { cookie } = await pair()
    const res = await post('/api/devices/pair', cookie)
    expect(res.status).toBe(200)
    const offer = (await res.json()) as PairingOffer
    expect(offer.code).toMatch(/^[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/)
    expect(offer.expiresAt).toBeGreaterThan(Date.now())
    expect(offer.links.map((link) => link.kind)).toEqual(['local'])
    expect(offer.links[0]?.url).toBe(`http://127.0.0.1:9010/pair#token=${offer.code.replaceAll('-', '')}`)
    expect(offer.links[0]?.qrSvg).toBeNull()
    expect(offer.tailnetProblem).toContain('DFS_CONSOLE_TAILSCALE=off')
    const other = await fetch(`${c.origin}/api/pair`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: offer.code }),
    })
    expect(await other.json()).toMatchObject({ ok: true })
  })

  it('会话带上主机的名字（客户端拿它当默认名）；不再提供切换角色的接口', async () => {
    const { cookie } = await pair()
    const session = (await (await get('/api/session', cookie)).json()) as { host: { name: string } }
    expect(session.host).toEqual({ name: hostname() })
    expect((await get('/api/desktop', cookie)).status).toBe(404)
    expect((await post('/api/desktop/switch-to-client', cookie)).status).toBe(404)
  })

  it('配对后每次查会话都能核对联调实例和当前版本，无联调版本时用系统名', async () => {
    await c.close()
    c = await startTestConsole({ env: { DFS_CONSOLE_MACHINE_NAME: '演示机' } })
    const readVersion = vi.spyOn(development, 'developmentVersion')
    try {
      expect((await get('/api/session')).status).toBe(401)
      expect(readVersion).not.toHaveBeenCalled()
      const { cookie } = await pair()
      const read = async () => (await get('/api/session', cookie)).json()
      for (const version of ['0.6.0+dev.17', 'a34f7f.ui-a1e3']) {
        readVersion.mockReturnValueOnce(version)
        await expect(read()).resolves.toMatchObject({ host: { name: '演示机', version } })
      }
      readVersion.mockReturnValueOnce(undefined)
      expect(((await read()) as { host: unknown }).host).toEqual({ name: hostname() })
    } finally {
      readVersion.mockRestore()
    }
  })

  it('没配对的请求拿不到配对链接', async () => {
    const res = await fetch(`${c.origin}/api/devices/pair`, { method: 'POST' })
    expect(res.status).toBe(401)
  })

  it('码不对时回 200 和 ok: false，不算请求出错；请求体不对才是 400', async () => {
    const send = (body: string) =>
      fetch(`${c.origin}/api/pair`, { method: 'POST', headers: { 'content-type': 'application/json' }, body })
    const wrong = await send(JSON.stringify({ token: 'ABCDEFGHJKLM' }))
    expect(wrong.status).toBe(200)
    expect(await wrong.json()).toEqual({ ok: false, error: '配对链接或配对码无效' })
    expect(wrong.headers.get('set-cookie')).toBeNull()
    expect((await send('{')).status).toBe(400)
  })

  it('经 tailscale serve（https）来的请求，Cookie 加 Secure', async () => {
    const { setCookie } = await pair({ 'x-forwarded-proto': 'https' })
    expect(setCookie).toMatch(/; Secure$/)
  })

  it('别的来源发来的配对请求拒绝', async () => {
    const { res } = await pair({ origin: 'http://127.0.0.1:9999', 'sec-fetch-site': 'same-site' })
    expect(res.status).toBe(403)
  })

  it('使用时续期 Cookie，更新最近使用', async () => {
    const { cookie } = await pair()
    const first = await get('/api/health', cookie)
    expect(first.headers.get('set-cookie')).toBeNull()
    const before = Date.now() - 2 * 60 * 1000
    c.db.prepare('UPDATE devices SET last_used_at = ?').run(before)
    const later = await get('/api/health', cookie)
    expect(later.headers.get('set-cookie')).toMatch(new RegExp(`^${cookie}; Path=/; Max-Age=34560000`))
    const row = c.db.prepare('SELECT last_used_at FROM devices').get() as { last_used_at: number }
    expect(row.last_used_at).toBeGreaterThan(before)
  })

  it('超过 400 天没用过的会话不认，也不因为再来一次就续上', async () => {
    const { cookie } = await pair()
    const expired = Date.now() - 400 * 24 * 60 * 60 * 1000 - 1000
    c.db.prepare('UPDATE devices SET last_used_at = ?').run(expired)
    for (let i = 0; i < 2; i++) {
      const res = await get('/api/health', cookie)
      expect(res.status).toBe(401)
      expect(res.headers.get('set-cookie')).toBeNull()
    }
    c.db.prepare('UPDATE devices SET last_used_at = ?').run(expired + 60_000)
    expect((await get('/api/health', cookie)).status).toBe(200)
  })
})

describe('来源校验', () => {
  it('POST 的 Origin 不是自己时拒绝，是自己时放行', async () => {
    const { cookie } = await pair()
    const bad = await post('/api/projects', cookie, { path: 'x' }, { origin: 'http://evil.example' })
    expect(bad.status).toBe(403)
    const good = await post('/api/projects', cookie, { path: 'x' }, { origin: c.origin })
    expect(await good.json()).toEqual({ ok: false, error: '需填写绝对路径（以 / 或 ~ 开头）' })
  })

  it('WebSocket 升级的 Origin 不是自己时拒绝', async () => {
    const { cookie } = await pair()
    const socket = await connectWebSocket(`${c.origin}/`, { cookie, origin: 'http://127.0.0.1:1' })
    expect(socket.status).toBe(403)
    const ok = await connectWebSocket(`${c.origin}/`, { cookie, origin: c.origin })
    expect(ok.status).toBe(418)
    expect(c.webUpgrades).toHaveLength(1)
  })
})

describe('设备', () => {
  it('列出已配对的设备，标出当前设备', async () => {
    const a = await pair()
    const b = await pair({
      'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) Version/18.5 Safari/604.1',
    })
    const devices = (await (await get('/api/devices', a.cookie)).json()) as DeviceSummary[]
    expect(devices.map((d) => [d.name, d.current]).sort()).toEqual([
      ['Chrome · Linux', true],
      ['Safari · iPhone', false],
    ])
    expect(devices.every((d) => d.pairedAt > 0 && d.lastUsedAt > 0)).toBe(true)
    expect(JSON.stringify(devices)).not.toContain(b.cookie.split('=')[1])
  })

  it('撤销后那台设备立刻进不来，事件流和别的 WebSocket 当场断开', async () => {
    const admin = await pair()
    const phone = await pair()
    const { id } = await openProject(admin.cookie)

    const events = await openEventClient(`${c.origin}/api/events`, { cookie: phone.cookie })
    expect(events.status).toBe(101)

    const socket = await connectWebSocket(`${c.origin}/projects/${id}/plugins/echo/ws`, { cookie: phone.cookie })
    expect(socket.status).toBe(101)

    const phoneId = ((await (await get('/api/devices', phone.cookie)).json()) as DeviceSummary[]).find(
      (d) => d.current,
    )?.id
    const revoked = await post(`/api/devices/${phoneId}/revoke`, admin.cookie)
    expect(revoked.status).toBe(200)

    await socket.closed
    expect((await events.closed).code).toBe(1006)
    expect((await get('/api/health', phone.cookie)).status).toBe(401)
    expect((await get('/api/health', admin.cookie)).status).toBe(200)
    expect((await post(`/api/devices/${phoneId}/revoke`, admin.cookie)).status).toBe(404)
  })
})

describe('使用须知', () => {
  it('按设备记看过哪一版：别的设备、撤销后重新配对的都要再看', async () => {
    const a = await pair()
    const b = await pair()
    expect(await (await get('/api/notice', a.cookie)).json()).toEqual({ accepted: null })
    expect((await post('/api/notice', a.cookie, { version: 0 })).status).toBe(400)
    expect(await (await post('/api/notice', a.cookie, { version: 2 })).json()).toEqual({ accepted: 2 })
    expect(await (await get('/api/notice', a.cookie)).json()).toEqual({ accepted: 2 })
    expect(await (await get('/api/notice', b.cookie)).json()).toEqual({ accepted: null })
    const aId = ((await (await get('/api/devices', a.cookie)).json()) as DeviceSummary[]).find((d) => d.current)?.id
    await post(`/api/devices/${aId}/revoke`, b.cookie)
    const again = await pair()
    expect(await (await get('/api/notice', again.cookie)).json()).toEqual({ accepted: null })
  })
})

describe('项目', () => {
  it('添加时写入项目 ID，列表只列加进来的，打开时记下打开时间', async () => {
    const { cookie } = await pair()
    const dir = join(c.root, '003_test')
    mkdirSync(join(dir, 'remotion'), { recursive: true })
    writeFileSync(join(dir, 'remotion', 'package.json'), JSON.stringify({ dependencies: { remotion: '4' } }))
    makeVideoRepo(c.root, '004_not_added')
    expect(await (await get('/api/projects', cookie)).json()).toMatchObject({ projects: [], newProjectsDir: c.root })
    const added = (await (await post('/api/projects', cookie, { path: dir })).json()) as AddProjectResponse
    if (!added.ok) throw new Error(added.error)
    const { id } = added
    expect(added.existed).toBe(false)
    expect(JSON.parse(readFileSync(join(dir, PROJECT_FILE), 'utf8'))).toEqual({ id })
    expect(await (await post('/api/projects', cookie, { path: dir })).json()).toEqual({
      ok: true,
      id,
      name: '003_test',
      existed: true,
    })
    const opened = (await (await post(`/api/projects/${id}/open`, cookie)).json()) as OpenProjectResponse
    expect(opened.project).toEqual({ id, name: '003_test', dir })
    expect(opened.plugins.map((p) => [p.pluginId, p.state])).toEqual([['echo', 'starting']])
    const listed = ((await (await get('/api/projects', cookie)).json()) as ProjectList).projects
    expect(listed.map((project) => [project.id, project.problem])).toEqual([[id, null]])
    expect(listed[0].openedAt).toBeGreaterThan(0)
  })

  it('没有视频项目的目录也能加、能打开', async () => {
    const { cookie } = await pair()
    const plain = join(c.root, 'plain')
    mkdirSync(plain)
    const added = (await (await post('/api/projects', cookie, { path: plain })).json()) as { ok: boolean; id: string }
    expect(added.ok).toBe(true)
    expect((await post(`/api/projects/${added.id}/open`, cookie)).status).toBe(200)
  })

  it('加不进来的写明原因，不写文件、不算请求出错', async () => {
    const { cookie } = await pair()
    const missing = join(c.root, 'missing')
    const res = await post('/api/projects', cookie, { path: missing })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: false, error: expect.stringContaining('目录不存在') })
    expect(existsSync(missing)).toBe(false)
  })

  it('移除：停掉插件，不删文件；再加回来会话还在', async () => {
    const { cookie } = await pair()
    const { id } = await openProject(cookie)
    c.db
      .prepare(
        "INSERT INTO threads (id, project_id, provider, model, permission_mode, title, created_at, updated_at) VALUES ('thr_1', ?, 'claude', 'haiku', 'supervised', '把标注改小', 1, 1)",
      )
      .run(id)
    expect(await (await post(`/api/projects/${id}/remove`, cookie)).json()).toEqual({ ok: true })
    expect(c.host.status(id, 'echo')).toMatchObject({ state: 'failed', reason: '项目已从列表中移除' })
    expect(((await (await get('/api/projects', cookie)).json()) as ProjectList).projects).toEqual([])
    expect((await get(`/api/projects/${id}/threads`, cookie)).status).toBe(404)
    expect((await post(`/api/projects/${id}/open`, cookie)).status).toBe(404)
    expect((await post(`/api/projects/${id}/remove`, cookie)).status).toBe(404)
    const dir = join(c.root, '003_test')
    expect(existsSync(join(dir, PROJECT_FILE))).toBe(true)
    expect(await (await post('/api/projects', cookie, { path: dir })).json()).toEqual({
      ok: true,
      id,
      name: '003_test',
      existed: false,
    })
    const threads = (await (await get(`/api/projects/${id}/threads`, cookie)).json()) as { id: string }[]
    expect(threads.map((thread) => thread.id)).toEqual(['thr_1'])
  })

  it('离开项目时记下最近打开，不启动插件', async () => {
    const { cookie } = await pair()
    const dir = makeVideoRepo(c.root, '003_test')
    const added = (await (await post('/api/projects', cookie, { path: dir })).json()) as AddProjectResponse
    if (!added.ok) throw new Error(added.error)
    const before = Date.now()
    expect(await (await post(`/api/projects/${added.id}/seen`, cookie)).json()).toEqual({ ok: true })
    const listed = ((await (await get('/api/projects', cookie)).json()) as ProjectList).projects
    expect(listed[0].openedAt).toBeGreaterThanOrEqual(before)
    expect(c.host.status(added.id, 'echo')?.state).toBe('stopped')
  })

  it('不认识的项目 ID', async () => {
    const { cookie } = await pair()
    const res = await post('/api/projects/prj_01ARYZ6S41TSV4RRFFQ69G5FAV/open', cookie)
    expect(res.status).toBe(404)
    expect((await post('/api/projects/prj_01ARYZ6S41TSV4RRFFQ69G5FAV/seen', cookie)).status).toBe(404)
  })
})

describe('插件转发', () => {
  it('转发 HTTP：加上插件令牌，去掉会话 Cookie，保留别的 Cookie', async () => {
    const { cookie } = await pair()
    const { id } = await openProject(cookie)
    const res = await get(`/projects/${id}/plugins/echo/echo?x=1`, `theme=dark; ${cookie}`, {
      'x-dfs-plugin-token': 'forged',
    })
    expect(res.status).toBe(200)
    const echoed = (await res.json()) as { url: string; headers: Record<string, string> }
    expect(echoed.url).toBe(`/projects/${id}/plugins/echo/echo?x=1`)
    expect(echoed.headers.cookie).toBe('theme=dark')
    expect(echoed.headers['x-dfs-plugin-token']).toBe(c.host.acquire(id, 'echo')?.token)
    expect(echoed.headers['x-dfs-plugin-token']).not.toBe('forged')
    expect(echoed.headers['x-forwarded-host']).toBe(new URL(c.origin).host)
    expect(echoed.headers.host).toBe(`127.0.0.1:${c.host.acquire(id, 'echo')?.port}`)
  })

  it('工程已落盘但页面和插件都断开时，等提交结束再用新引擎续聊', async () => {
    await c.close()
    const editor = echoPlugin()
    editor.manifest.id = PluginId.parse(EDITOR_PLUGIN_ID)
    editor.manifest.agentGuide = [{ file: 'video.md', title: '视频', summary: '视频', engines: ['hyperframes'] }]
    const provider = Object.assign(new FakeProvider() as Omit<FakeProvider, 'id'>, { id: 'codex' as const })
    const closed = vi.fn()
    c = await startTestConsole({ plugins: [editor], providers: [provider], activity: { beginWrite: () => closed } })
    editor.dir = c.root
    writeFileSync(join(c.root, 'video.md'), 'HyperFrames 测试说明')
    const { cookie } = await pair()
    const dir = makeVideoRepo(c.root, 'demo')
    const { id } = c.projects.add(dir)
    mkdirSync(join(dir, 'video'))
    const thread = await c.conversations.create(id, {
      provider: 'codex',
      model: 'fake',
      permissionMode: 'supervised',
      text: '第一轮',
    })
    const first = provider.sessions[0]
    expect(first.ctx.instructions).not.toContain('HyperFrames 测试说明')
    first.ctx.sink.turnEnded({ status: 'completed' })

    let pending: ServerResponse | undefined
    const plugin = await startHttpServer((req, res) => {
      req.once('end', () => {
        writeJson(join(dir, PROJECT_FILE), { id, engine: 'hyperframes', engineDir: 'video' })
        pending = res
      })
      req.resume()
    })
    onTestFinished(plugin.close)
    vi.spyOn(c.host, 'acquire').mockReturnValue({ port: Number(new URL(plugin.origin).port), token: 'test' })
    const controller = new AbortController()
    closed.mockClear()
    const request = fetch(`${c.origin}/projects/${id}/plugins/editor/${PROJECT_ENGINE_PATH}`, {
      method: 'PUT',
      headers: { cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ id: 'choice' }),
      signal: controller.signal,
    })
    const response = await until(() => pending)
    controller.abort()
    await expect(request).rejects.toMatchObject({ name: 'AbortError' })
    await until(() => closed.mock.calls.length)
    await expect(c.conversations.send(thread.id, '提交中')).rejects.toMatchObject({ status: 409 })
    response.destroy()
    await until(() => !c.conversations.projectBlocked(id))
    await c.conversations.send(thread.id, '第二轮')
    expect(first.closed).toBe(true)
    expect(provider.sessions[1].ctx).toMatchObject({
      threadId: thread.id,
      providerSessionId: first.ctx.providerSessionId,
      resume: true,
      cwd: dir,
      instructions: expect.stringContaining('HyperFrames 测试说明'),
    })
  })

  it('直接打开同一个项目的插件页面共用一次启动，就绪后刷新仍转发到原工程', async () => {
    const { cookie } = await pair()
    const { id } = c.projects.add(makeVideoRepo(c.root, '003_test'))
    const path = `/projects/${id}/plugins/echo/`
    const states: string[] = []
    c.host.onChange(({ state }) => states.push(state))
    const open = async (headers: Record<string, string>) => {
      const res = await get(path, cookie, headers)
      expect(res.status).toBe(200)
      expect(await res.text()).toContain('003_test')
    }
    await Promise.all([open({ 'sec-fetch-dest': 'document' }), open({ accept: 'text/html' })])
    await open({ 'sec-fetch-dest': 'document' })
    expect(states).toEqual(['starting', 'running'])
  })

  it('直接打开时设备在插件启动期间被撤销，就绪后不转发', async () => {
    const { cookie, res } = await pair()
    const { device } = (await res.json()) as { device: { id: string } }
    const { id } = c.projects.add(makeVideoRepo(c.root, '003_test'))
    c.host.onChange(({ state }) => {
      if (state === 'starting') revokeDevice(c.db, device.id)
    })
    const page = await get(`/projects/${id}/plugins/echo/`, cookie, { accept: 'text/html', 'accept-language': 'zh-CN' })
    expect(c.host.status(id, 'echo')?.state).toBe('running')
    expect(page.status).toBe(401)
    expect(await page.text()).toContain('需要配对')
  })

  it('转发 WebSocket，同样去掉会话 Cookie，带上这台设备（页面伪造的设备头不算）', async () => {
    const { cookie } = await pair()
    const { id } = await openProject(cookie)
    const device = (c.db.prepare('SELECT id FROM devices').get() as { id: string }).id
    const socket = await connectWebSocket(`${c.origin}/projects/${id}/plugins/echo/ws`, {
      cookie: `a=1; ${cookie}`,
      origin: c.origin,
      'x-dfs-device-id': 'forged',
    })
    expect(socket.status).toBe(101)
    socket.send('你好')
    expect(await socket.next()).toBe(`回声：你好｜cookie=a=1｜device=${device}`)
    socket.send('再来')
    expect(await socket.next()).toBe(`回声：再来｜cookie=a=1｜device=${device}`)
    socket.close()
  })

  it('直接打开时启动失败回 503 和原因，刷新能重新启动', async () => {
    await c.close()
    const beforeStart = vi.fn().mockRejectedValueOnce(new Error('启动条件不满足'))
    c = await startTestConsole({ plugins: [echoPlugin()], host: { beforeStart } })
    const { cookie } = await pair()
    const { id } = c.projects.add(makeVideoRepo(c.root, '003_test'))
    const open = () => get(`/projects/${id}/plugins/echo/`, cookie, { accept: 'text/html' })
    const res = await open()
    expect(res.status).toBe(503)
    expect(await res.text()).toContain('启动条件不满足')
    expect(await (await open()).text()).toContain('回声插件')
  })

  it.each([
    '/projects',
    '/projects/',
    '/projects/prj_01ARYZ6S41TSV4RRFFQ69G5FAV',
    '/projects/prj_01ARYZ6S41TSV4RRFFQ69G5FAV/plugins/echo/',
    '/plugins',
    '/plugins/nope/',
  ])('直接打开转发不了的地址 %s：交给界面写"没有这个页面"，不给纯文本', async (path) => {
    const { cookie } = await pair()
    const pages: Record<string, string>[] = [{ 'sec-fetch-dest': 'document' }, { accept: 'text/html' }]
    for (const headers of pages) {
      const res = await get(path, cookie, headers)
      expect(res.status).toBe(200)
      expect(await res.text()).toContain('<title>界面</title>')
    }
  })

  it('iframe、接口和别的请求转发不了时照旧 503 纯文本', async () => {
    const { cookie } = await pair()
    const path = '/projects/prj_01ARYZ6S41TSV4RRFFQ69G5FAV/plugins/echo/'
    const others: Record<string, string>[] = [
      { 'sec-fetch-dest': 'iframe', accept: 'text/html' },
      { 'sec-fetch-dest': 'empty' },
      {},
    ]
    for (const headers of others) {
      const res = await get(path, cookie, headers)
      expect(res.status).toBe(503)
      expect(await res.text()).toBe('插件未运行')
    }
    const posted = await post(path, cookie, {}, { accept: 'text/html', origin: c.origin })
    expect(posted.status).toBe(503)
  })

  it('插件中途退出：状态写明原因和日志，重启后恢复', async () => {
    const { cookie } = await pair()
    const { id } = await openProject(cookie)
    await post(`/projects/${id}/plugins/echo/exit`, cookie)
    await until(() => c.host.status(id, 'echo')?.state === 'failed')
    const [failed] = (await (await get(`/api/projects/${id}/plugins`, cookie)).json()) as PluginStatus[]
    expect(failed.reason).toBe('回声异常退出，原因见日志')
    expect(failed.logTail.length).toBeGreaterThan(0)
    const restart = await post(`/api/projects/${id}/plugins/echo/restart`, cookie)
    expect(restart.status).toBe(200)
    await until(() => c.host.status(id, 'echo')?.state === 'running')
    expect((await get(`/projects/${id}/plugins/echo/health`, cookie)).status).toBe(200)
  })

  it('事件流一连上就告诉页面现在的界面版本', async () => {
    await c.close()
    const greeting = {
      type: 'build',
      build: 'b1',
      release: '0.5.0+x',
      api: { console: 1, plugins: { echo: 1 } },
    } as const
    c = await startTestConsole({ greeting: () => greeting })
    const { cookie } = await pair()
    const events = await openEventClient<ConsoleEvent>(`${c.origin}/api/events`, { cookie })
    await until(() => events.messages.length > 0)
    expect(events.messages[0]).toEqual(greeting)
    events.close()
  })

  it('插件状态经事件流推给页面', { timeout: 15_000 }, async () => {
    const { cookie } = await pair()
    const events = await openEventClient<ConsoleEvent>(`${c.origin}/api/events`, { cookie })
    try {
      const { id } = await openProject(cookie)
      const states = () =>
        events.messages.flatMap((event) =>
          event.type === 'plugin' && event.status.projectId === id && event.status.pluginId === 'echo'
            ? [event.status.state]
            : [],
        )
      await expect.poll(states, { timeout: 3000 }).toContain('running')
      expect(states()).toContain('starting')
    } finally {
      events.close()
    }
  })
})

describe('凌晨维护看的"有人在用"', () => {
  async function withIdle() {
    await c.close()
    const idle = new IdleCheck({
      conversations: () => ({ running: 0, waiting: 0, queued: 0 }),
      plugins: async () => ({ kinds: [], unanswered: 0 }),
    })
    c = await startTestConsole({ plugins: [echoPlugin()], activity: idle })
    return idle
  }

  it('走事件 WebSocket 的写请求在进程里回放，照样算有人在用；读请求不算', async () => {
    const idle = await withIdle()
    const { cookie } = await pair()
    const events = await openEventClient<{ $reply?: number; status?: number }>(`${c.origin}/api/events`, { cookie })
    const reply = (id: number) => events.messages.find((message) => message.$reply === id)
    events.send({ $request: 1, method: 'GET', path: '/api/projects' })
    await until(() => reply(1) !== undefined)
    expect(reply(1)?.status).toBe(200)
    expect(idle.lastActivity).toBeNull()
    events.send({
      $request: 2,
      method: 'POST',
      path: '/api/notice',
      body: JSON.stringify({ version: 1 }),
      headers: { 'x-dfs-page-api': `console=${CONSOLE_API_VERSION}`, 'x-dfs-write-id': 'w-notice-0001' },
    })
    await until(() => reply(2) !== undefined)
    expect(reply(2)?.status).toBe(200)
    expect(idle.lastActivity).not.toBeNull()
    expect(await idle.reasons()).toEqual(['activity'])
    events.close()
  })

  it('页面的活动上报不受换版守卫：不带版本、带着旧版本都回 204，照样算有人在用', async () => {
    const idle = await withIdle()
    const { cookie } = await pair()
    expect((await post('/api/activity', cookie)).status).toBe(204)
    expect(await idle.reasons()).toEqual(['activity'])
    const stale = await post('/api/activity', cookie, undefined, { 'x-dfs-page-api': 'console=0' })
    expect(stale.status).toBe(204)
  })
})

describe('换版时的维护锁', () => {
  it('锁着时写请求回 503 和 maintenance，读请求、活动上报照常；放开后能写', async () => {
    await c.close()
    const maintenance = { locked: false }
    c = await startTestConsole({ plugins: [echoPlugin()], maintenance })
    const { cookie } = await pair()
    maintenance.locked = true
    const blocked = await post('/api/projects', cookie, { name: 'x' })
    expect(blocked.status).toBe(503)
    expect(await blocked.json()).toMatchObject({ code: 'maintenance' })
    expect((await get('/api/projects', cookie)).status).toBe(200)
    expect((await post('/api/activity', cookie)).status).toBe(204)
    const events = await openEventClient<{ $reply?: number; status?: number }>(`${c.origin}/api/events`, { cookie })
    events.send({
      $request: 1,
      method: 'POST',
      path: '/api/notice',
      body: JSON.stringify({ version: 1 }),
      headers: { 'x-dfs-page-api': `console=${CONSOLE_API_VERSION}`, 'x-dfs-write-id': 'w-maint-0001' },
    })
    await until(() => events.messages.some((message) => message.$reply === 1))
    expect(events.messages.find((message) => message.$reply === 1)?.status).toBe(503)
    events.close()
    maintenance.locked = false
    expect((await post('/api/notice', cookie, { version: 1 })).status).toBe(200)
  })

  it('要停服务时（stop --wait）写请求也回 503，说的是要停了', async () => {
    await c.close()
    const maintenance = { locked: true, view: { reason: 'stop' } }
    c = await startTestConsole({ plugins: [echoPlugin()], maintenance })
    const { cookie } = await pair()
    const blocked = await post('/api/projects', cookie, { name: 'x' })
    expect(blocked.status).toBe(503)
    expect(await blocked.json()).toMatchObject({ code: 'maintenance', error: maintenanceText(true) })
    expect(maintenanceText(true)).not.toBe(maintenanceText())
  })

  it('等停止时已有分片和查重照常，新批次和追加不行，换版仍拦全部写入', async () => {
    await c.close()
    const maintenance = { locked: false, view: { reason: 'stop' } }
    const plugin = echoGlobalPlugin()
    c = await startTestConsole({
      plugins: [{ ...plugin, manifest: { ...plugin.manifest, id: PluginId.parse('assets') } }],
      maintenance,
    })
    const { cookie } = await pair()
    await c.host.ensureStarted(null, 'assets')
    const path = '/plugins/assets/api/uploads/file'
    const send = (body: string) => fetch(c.origin + path, { method: 'PATCH', headers: { cookie }, body })
    const first = await send('first')
    expect(first.status).toBe(200)
    expect(await first.json()).toMatchObject({ method: 'PATCH', body: 'first' })
    maintenance.locked = true
    const last = await send('last')
    expect(last.status).toBe(200)
    expect(await last.json()).toMatchObject({ method: 'PATCH', body: 'last' })
    expect((await post('/plugins/assets/api/uploads/file/precheck', cookie, {})).status).toBe(200)
    expect((await post('/plugins/assets/api/upload-batches', cookie, {})).status).toBe(503)
    expect((await post('/plugins/assets/api/upload-batches/b/items', cookie, {})).status).toBe(503)
    maintenance.view.reason = 'update'
    expect((await send('blocked')).status).toBe(503)
  })

  it('旧连接的事件请求即使从回环发来也没有本机管理能力', async () => {
    await c.close()
    const cancel = vi.fn(() => true)
    c = await startTestConsole({ localService: { cancel } as unknown as LocalService })
    const { cookie } = await pair()
    const events = await openEventClient<{ $reply?: number; status?: number }>(`${c.origin}/api/events`, {
      cookie,
      forwarded: 'for=unknown',
    })
    events.send({
      $request: 1,
      method: 'POST',
      path: '/api/local-service/cancel',
      body: '{}',
      headers: { 'x-dfs-page-api': `console=${CONSOLE_API_VERSION}`, 'x-dfs-write-id': 'w-remote-0001' },
    })
    await until(() => events.messages.some((message) => message.$reply === 1))
    expect(events.messages.find((message) => message.$reply === 1)?.status).toBe(403)
    expect(cancel).not.toHaveBeenCalled()
    events.close()
  })

  it('本机服务：本机打开的页面能管，经转发的请求被拒；要停时仍能取消', async () => {
    await c.close()
    const maintenance = { locked: true, view: { reason: 'stop' } }
    const cancel = vi.fn(() => true)
    const localService = {
      view: async () => ({ version: '1', platform: 'linux', autostart: false, problem: null, waiting: ['turn'] }),
      cancel,
    } as unknown as LocalService
    c = await startTestConsole({ plugins: [echoPlugin()], maintenance, localService })
    const { cookie } = await pair()
    const capability = async (headers?: Record<string, string>) => (await get('/api/settings', cookie, headers)).json()
    expect(await capability()).toMatchObject({ canManageLocalService: true })
    const local = await get('/api/local-service', cookie)
    expect(local.status).toBe(200)
    expect(await local.json()).toMatchObject({ waiting: ['turn'] })
    const forwarded: Record<string, string>[] = [
      { 'x-forwarded-for': '100.64.0.2' },
      { 'tailscale-user-login': 'someone@example.com' },
      { forwarded: 'for=100.64.0.2' },
      { 'user-agent': 'Electron DFSConsoleClient/0.6.0' },
    ]
    for (const headers of forwarded) {
      expect(await capability(headers)).toMatchObject({ canManageLocalService: false })
      expect((await get('/api/local-service', cookie, headers)).status).toBe(403)
    }
    expect(await capability()).toMatchObject({ canManageLocalService: true })
    expect((await post('/api/local-service/cancel', cookie, {})).status).toBe(200)
    expect(cancel).toHaveBeenCalledOnce()
    expect((await post('/api/projects', cookie, { name: 'x' })).status).toBe(503)
  })
})

describe('压缩', () => {
  const accept = { 'accept-encoding': 'gzip, deflate, br' }
  const script = `export const rows = [${Array.from({ length: 2000 }, (_, i) => `"行 ${i}"`).join(',')}]`

  it('插件转发、接口、界面的文本响应都在入口压缩', async () => {
    const { cookie } = await pair()
    const { id } = await openProject(cookie)
    const settings = await get('/api/settings', cookie, accept)
    expect(settings.headers.get('content-encoding')).toBe('br')
    expect(await settings.json()).toMatchObject({ canManageLocalService: false })
    const echoed = await fetch(`${c.origin}/projects/${id}/plugins/echo/reply?type=text/javascript`, {
      method: 'POST',
      headers: { cookie, origin: c.origin, 'content-type': 'text/plain', ...accept },
      body: script,
    })
    expect(echoed.headers.get('content-encoding')).toBe('br')
    expect(echoed.headers.get('vary')).toContain('Accept-Encoding')
    expect(await echoed.text()).toBe(script)
  })

  it('插件回的媒体和 Range 请求原样转发', async () => {
    const { cookie } = await pair()
    const { id } = await openProject(cookie)
    const send = (type: string, headers: Record<string, string> = {}) =>
      fetch(`${c.origin}/projects/${id}/plugins/echo/reply?type=${encodeURIComponent(type)}`, {
        method: 'POST',
        headers: { cookie, origin: c.origin, 'content-type': 'text/plain', ...accept, ...headers },
        body: script,
      })
    for (const type of ['video/mp4', 'audio/mpeg', 'image/png', 'font/woff2']) {
      const res = await send(type)
      expect(res.headers.get('content-encoding')).toBeNull()
      expect(await res.text()).toBe(script)
    }
    const ranged = await send('text/javascript', { range: 'bytes=0-' })
    expect(ranged.headers.get('content-encoding')).toBeNull()
    expect(await ranged.text()).toBe(script)
  })
})

describe('问开着的页面有没有没保存的', () => {
  async function page(cookie: string) {
    const client = await openEventClient<ConsoleEvent>(`${c.origin}/api/events`, { cookie })
    const query = async () => {
      const found = await until(() =>
        client.messages.find((m): m is Extract<ConsoleEvent, { type: 'unsaved-query' }> => m.type === 'unsaved-query'),
      )
      client.messages.splice(client.messages.indexOf(found), 1)
      return found
    }
    return { client, query }
  }

  it('没有开着的页面算没有；都回没有才算没有，有一个有或者不回话的算有，断开的不算', async () => {
    const { cookie } = await pair()
    expect(await c.eventSockets.askUnsaved(200)).toBe(false)
    const a = await page(cookie)
    const b = await page(cookie)
    const answer = async (p: Awaited<ReturnType<typeof page>>, unsaved: boolean) => {
      const q = await p.query()
      p.client.send({ type: 'unsaved', id: q.id, unsaved })
    }

    let asked = c.eventSockets.askUnsaved(2000)
    await Promise.all([answer(a, false), answer(b, false)])
    expect(await asked).toBe(false)

    asked = c.eventSockets.askUnsaved(2000)
    await Promise.all([answer(a, false), answer(b, true)])
    expect(await asked).toBe(true)

    asked = c.eventSockets.askUnsaved(300)
    await answer(a, false)
    expect(await asked).toBe(true)
    await b.query()

    asked = c.eventSockets.askUnsaved(2000)
    await answer(a, false)
    b.client.close()
    await b.client.closed
    expect(await asked).toBe(false)
    a.client.close()
  })
})

it('通用设备配对只列出、推送、订阅和控制普通会话', async () => {
  const { cookie } = await pair()
  const forwarded = { 'x-forwarded-for': '192.0.2.1' }
  const project = c.projects.add(makeVideoRepo(c.root, 'demo')).id
  const delegated = 'thr_delegated_00000000-0000-4000-8000-000000000001'
  const ordinary = 'thr_local'
  const image = c.media.save({ data: 'AQID', mimeType: 'image/png', caption: null })
  if (!image) throw Error()
  for (const id of [ordinary, delegated]) {
    c.db
      .prepare(
        "INSERT INTO threads (id,project_id,provider,model,permission_mode,title,created_at,updated_at) VALUES(?,?,'codex','mock','supervised',?,1,1)",
      )
      .run(id, project, id)
    c.conversations.store.append(id, {
      kind: 'item',
      itemId: 'reply',
      turnId: 'turn',
      data: { type: 'assistant', text: id, streaming: false },
    })
  }
  c.conversations.store.append(delegated, {
    kind: 'item',
    itemId: 'frame',
    turnId: 'turn',
    data: { type: 'tool', name: 'frame', status: 'completed', input: '', output: '', images: [image] },
  })
  const headers = { cookie, ...forwarded }
  const page = await openEventClient<ConsoleEvent>(`${c.origin}/api/events`, headers)
  try {
    for (const id of [delegated, ordinary]) {
      c.hub.publish({ type: 'thread', thread: c.conversations.summary(c.conversations.get(id)) })
      c.hub.publish({ type: 'transfers', threadId: id, transfers: [] })
    }
    await until(() => page.messages.some((e) => e.type === 'transfers' && e.threadId === ordinary))
    expect(JSON.stringify(page.messages)).not.toContain(delegated)
    expect(page.messages.some((e) => e.type === 'thread' && e.thread.id === ordinary)).toBe(true)
    for (const path of ['/api/threads', `/api/projects/${project}/threads`]) {
      const result = await get(path, cookie, forwarded)
      expect(result.status).toBe(200)
      expect(((await result.json()) as { id: string }[]).map((item) => item.id)).toEqual([ordinary])
    }
    expect((await openEventClient(`${c.origin}/api/threads/${delegated}/events`, headers)).status).toBe(403)
    const normal = await openEventClient(`${c.origin}/api/threads/${ordinary}/events`, headers)
    expect(normal.status).toBe(101)
    normal.close()
    expect((await get(`/api/threads/${ordinary}/last-reply`, cookie, forwarded)).status).toBe(200)
    for (const path of [
      `/api/threads/${delegated}/last-reply`,
      `/api/threads/${delegated}/approvals`,
      `/api/threads/${delegated}/transfers`,
      `/api/media/${image.hash}`,
    ]) {
      expect((await get(path, cookie, forwarded)).status).toBe(404)
    }
    const stop = vi.spyOn(c.conversations, 'stop')
    const respond = vi.spyOn(c.conversations, 'respond')
    const diff = vi.spyOn(c.conversations, 'turnChanges')
    vi.spyOn(c.conversations, 'approvalThread').mockReturnValue(delegated)
    vi.spyOn(c.conversations.store, 'threadOfTurn').mockReturnValue(delegated)
    expect((await get('/api/turns/turn/diff', cookie, forwarded)).status).toBe(404)
    expect((await post('/api/approvals/id', cookie, { decision: 'decline' }, forwarded)).status).toBe(404)
    expect((await post(`/api/threads/${delegated}/stop`, cookie, {}, forwarded)).status).toBe(404)
    expect(stop).not.toHaveBeenCalled()
    expect(respond).not.toHaveBeenCalled()
    expect(diff).not.toHaveBeenCalled()
  } finally {
    page.close()
  }
})
