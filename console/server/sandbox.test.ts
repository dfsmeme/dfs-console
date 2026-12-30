import { type IncomingMessage, request } from 'node:http'
import { SANDBOX_GRANT_HEADER } from '@dfs/contracts'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { DeviceSummary } from '../shared/api.ts'
import { SESSION_MAX_AGE_SECONDS } from './cookies.ts'
import { forwardRequestHeaders } from './plugins/proxy.ts'
import { startTestConsole, type TestConsole } from './test-console.ts'
import {
  addProject,
  connectWebSocket,
  echoGlobalPlugin,
  echoPlugin,
  makeVideoRepo,
  pairCookie,
  until,
} from './testing.ts'

type Echoed = { method: string; url: string; headers: Record<string, string> }

let c: TestConsole
let cookie: string
let id: string

beforeEach(async () => {
  c = await startTestConsole({ plugins: [echoPlugin(), echoGlobalPlugin()] })
  cookie = await pairCookie(c)
  id = await startProject('003_test')
  await c.host.ensureStarted(null, 'echo-global')
})

afterEach(() => c.close())

async function startProject(path: string) {
  makeVideoRepo(c.root, path)
  const project = addProject(c, path)
  await c.host.ensureStarted(project, 'echo')
  await until(() => c.host.status(project, 'echo')?.state === 'running')
  return project
}

const base = (project: string) => `/projects/${project}/plugins/echo/`

function get(path: string, session?: string, headers: Record<string, string> = {}, method = 'GET') {
  return fetch(`${c.origin}${path}`, { method, headers: { ...(session ? { cookie: session } : {}), ...headers } })
}

function raw(path: string, headers: Record<string, string> = {}) {
  return new Promise<number | undefined>((resolve, reject) => {
    const { hostname, port } = new URL(c.origin)
    request({ host: hostname, port, path, headers }, (res) => resolve(res.resume().statusCode))
      .on('error', reject)
      .end()
  })
}

async function echo(path: string, session = cookie, headers: Record<string, string> = {}) {
  return (await (await get(path, session, headers)).json()) as Echoed
}

async function grantFor(session = cookie, prefix = base(id)) {
  const grant = (await echo(`${prefix}echo`, session)).headers[SANDBOX_GRANT_HEADER]
  if (!grant) throw new Error('没有带隔离框标记')
  return grant
}

async function hits(prefix = base(id)) {
  return (await (await get(`${prefix}open-hits`, cookie)).json()) as string[]
}

async function refused(path: string, options: { session?: string; method?: string; prefix?: string } = {}) {
  const before = await hits(options.prefix)
  expect((await get(path, options.session, {}, options.method)).status).toBe(401)
  expect(await hits(options.prefix)).toEqual(before)
}

async function deviceId(session: string) {
  const devices = (await (await get('/api/devices', session)).json()) as DeviceSummary[]
  return devices.find((device) => device.current)?.id ?? ''
}

async function revoke(target: string, by: string) {
  const res = await get(`/api/devices/${target}/revoke`, by, {}, 'POST')
  expect(res.status).toBe(200)
}

describe('隔离框的标记', () => {
  it('有标记就不要会话，只读，去掉 Cookie、Authorization 和标记的请求头', async () => {
    const grant = await grantFor()
    const path = `${base(id)}open/${grant}/pass/index.html`
    const res = await get(path, undefined, { origin: 'null', cookie: `${cookie}; x=1`, authorization: 'Bearer x' })
    expect(res.status).toBe(200)
    const { headers } = (await res.json()) as Echoed
    expect(headers.cookie).toBeUndefined()
    expect(headers.authorization).toBeUndefined()
    expect(headers[SANDBOX_GRANT_HEADER]).toBeUndefined()
    expect((await get(path, undefined, {}, 'HEAD')).status).toBe(200)
    expect((await get(path, undefined, {}, 'OPTIONS')).status).toBe(200)
    for (const method of ['POST', 'PUT', 'DELETE', 'PATCH']) await refused(path, { method })
  })

  it('没有、伪造、截断、多一截的标记：工作台不转发，带着会话也不', async () => {
    const grant = await grantFor()
    for (const forged of [
      '',
      'pass',
      '-',
      'a'.repeat(grant.length),
      grant.slice(0, -1),
      grant.slice(1),
      `${grant}a`,
      `${grant}%00`,
      `%${grant.charCodeAt(0).toString(16)}${grant.slice(1)}`,
      grant.toUpperCase() === grant ? grant.toLowerCase() : grant.toUpperCase(),
    ]) {
      await refused(`${base(id)}open/${forged}/pass/index.html`)
      await refused(`${base(id)}open/${forged}/pass/index.html`, { session: cookie })
    }
    await refused(`${base(id)}open/`)
    for (const method of ['HEAD', 'OPTIONS']) await refused(`${base(id)}open/pass/a`, { method })
  })

  it('同一台设备、同一个插件用同一个，别的设备、项目、插件各是各的', async () => {
    const grant = await grantFor()
    expect(await grantFor()).toBe(grant)
    expect(await grantFor(await pairCookie(c))).not.toBe(grant)
    expect(await grantFor(cookie, base(await startProject('004_other')))).not.toBe(grant)
    expect(await grantFor(cookie, '/plugins/echo-global/')).not.toBe(grant)
  })

  it('只对发给它的那个项目、那个插件有效', async () => {
    const other = await startProject('004_other')
    const grant = await grantFor()
    const globalGrant = await grantFor(cookie, '/plugins/echo-global/')
    await refused(`${base(other)}open/${grant}/pass/a`, { prefix: base(other) })
    await refused(`/plugins/echo-global/open/${grant}/pass/a`, { prefix: '/plugins/echo-global/' })
    await refused(`${base(id)}open/${globalGrant}/pass/a`)
    expect((await get(`/plugins/echo-global/open/${globalGrant}/pass/a`)).status).toBe(200)
  })

  it('标记不当会话用，也不能从别的地方带进来', async () => {
    const grant = await grantFor()
    for (const path of [`${base(id)}echo`, `${base(id)}open-hits`, '/api/projects', '/'])
      expect((await get(path, undefined, { [SANDBOX_GRANT_HEADER]: grant })).status).toBe(401)
    expect((await get(`${base(id)}echo`, `dfs_session=${grant}`)).status).toBe(401)
    expect((await get(`${base(id)}open/pass/a`, undefined, { [SANDBOX_GRANT_HEADER]: grant })).status).toBe(401)
  })
})

describe('外来的同名请求头', () => {
  it('带会话的请求里换成工作台自己的', async () => {
    const grant = await grantFor()
    for (const name of [SANDBOX_GRANT_HEADER, SANDBOX_GRANT_HEADER.toUpperCase()])
      expect((await echo(`${base(id)}echo`, cookie, { [name]: 'forged-by-browser' })).headers).toMatchObject({
        [SANDBOX_GRANT_HEADER]: grant,
      })
  })

  it('隔离框、插件之间、WebSocket 的转发都去掉，不补', async () => {
    const grant = await grantFor()
    const forged = { [SANDBOX_GRANT_HEADER]: 'forged-by-browser' }
    const framed = (await (await get(`${base(id)}open/${grant}/pass/a`, undefined, forged)).json()) as Echoed
    expect(framed.headers[SANDBOX_GRANT_HEADER]).toBeUndefined()
    const path = encodeURIComponent(`/host/projects/${id}/plugins/echo/echo`)
    const between = await echo(`/plugins/echo-global/call-plugin?path=${path}`)
    expect(between.url).toBe(`${base(id)}echo`)
    expect(between.headers[SANDBOX_GRANT_HEADER]).toBeUndefined()
    const socket = await connectWebSocket(`${c.origin}${base(id)}ws`, { cookie, ...forged })
    expect(socket.status).toBe(101)
    socket.close()
    const upgrade = { headers: { ...forged, host: 'h' } } as unknown as IncomingMessage
    expect(forwardRequestHeaders(upgrade, { port: 1, token: 't' }, true)[SANDBOX_GRANT_HEADER]).toBeUndefined()
  })
})

describe('失效', () => {
  it('撤销设备后马上取不到，请求到不了插件；另一台设备不受影响，各撤各的', async () => {
    const other = await pairCookie(c)
    const admin = await pairCookie(c)
    const mine = `${base(id)}open/${await grantFor(cookie)}/pass/a`
    const theirs = `${base(id)}open/${await grantFor(other)}/pass/a`
    expect([(await get(mine)).status, (await get(theirs)).status]).toEqual([200, 200])

    const [mineId, theirsId] = [await deviceId(cookie), await deviceId(other)]
    cookie = admin
    await revoke(theirsId, admin)
    await refused(theirs)
    expect((await get(mine)).status).toBe(200)

    await revoke(mineId, admin)
    await refused(mine)
    await refused(theirs)
    expect((await get(`${base(id)}open/${await grantFor(admin)}/pass/a`)).status).toBe(200)
  })

  it('撤销时正在发的文件当场断开，另一台设备正在发的接着发', async () => {
    const other = await pairCookie(c)
    const open = async (session: string) => {
      const res = await get(`${base(id)}open/${await grantFor(session)}/pass/slow`)
      const reader = res.body?.getReader()
      if (!reader) throw new Error('没有内容')
      await reader.read()
      return reader
    }
    const mine = await open(cookie)
    const theirs = await open(other)
    await revoke(await deviceId(cookie), other)
    const drained = (async () => {
      for (;;) if ((await mine.read()).done) return 'ended'
    })().catch(() => 'cut')
    expect(await drained).toBe('cut')
    expect((await theirs.read()).done).toBe(false)
    expect((await theirs.read()).done).toBe(false)
    await theirs.cancel()
  })

  it('会话过期、设备记录没了就失效', async () => {
    const path = `${base(id)}open/${await grantFor()}/pass/a`
    const device = await deviceId(cookie)
    const set = (at: number) => c.db.prepare('UPDATE devices SET last_used_at = ? WHERE id = ?').run(at, device)
    set(Date.now() - SESSION_MAX_AGE_SECONDS * 1000 - 1)
    expect((await get(path)).status).toBe(401)
    set(Date.now())
    expect((await get(path)).status).toBe(200)
    c.db.prepare('DELETE FROM devices WHERE id = ?').run(device)
    expect((await get(path)).status).toBe(401)
  })

  it('工作台重启后以前的标记不认', async () => {
    const path = `${base(id)}open/${await grantFor()}/pass/a`
    const restarted = await c.restartServer()
    expect((await fetch(`${restarted.origin}${path}`)).status).toBe(401)
    await restarted.close()
    expect((await get(path)).status).toBe(200)
  })
})

describe('绕路', () => {
  it('别的路径、编码绕写、没起来的插件照旧要会话', async () => {
    const grant = await grantFor()
    for (const path of [
      `${base(id)}echo`,
      `${base(id)}open`,
      `${base(id)}opened/${grant}/pass/a`,
      `/projects/${id}/plugins/%65cho/open/${grant}/pass/a`,
      `/projects/${id}/plugins/echo/%6fpen/${grant}/pass/a`,
      `/projects/prj_01ARYZ6S41TSV4RRFFQ69G5FAV/plugins/echo/open/${grant}/pass/a`,
      `/plugins/echo/open/${grant}/pass/a`,
      `/projects/${id}/plugins/nope/open/${grant}/pass/a`,
    ])
      expect((await get(path)).status).toBe(401)
    await c.host.stop(id, 'echo')
    expect((await get(`${base(id)}open/pass/a`)).status).toBe(401)
    expect((await get(`${base(id)}open/${grant}/pass/a`)).status).toBe(503)
  })

  it('路径里有 .、..、反斜杠、整条地址的，不按隔离框算', async () => {
    const grant = await grantFor()
    const before = await hits()
    for (const path of [
      `${base(id)}echo/../open/${grant}/pass/a`,
      `${base(id)}open/${grant}/../../echo`,
      `${base(id)}open/${grant}/pass/../../../echo`,
      `${base(id)}open/${grant}/%2e%2e/%2e%2e/echo`,
      `${base(id)}open/./${grant}/pass/a`,
      `${base(id)}open\\${grant}\\pass\\a`,
      `${base(id)}x/..\\open/${grant}/pass/a`,
      `${c.origin}${base(id)}open/${grant}/pass/a`,
    ])
      expect([path, await raw(path)]).toEqual([path, 401])
    expect(await hits()).toEqual(before)
  })
})
