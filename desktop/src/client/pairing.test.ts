import { localized } from '@dfs/contracts'
import { describe, expect, it } from 'vitest'
import {
  checkOrigin,
  defaultName,
  describeNetworkError,
  type Http,
  normalizeCode,
  originKind,
  pairWith,
  parseAddress,
  parsePairingLink,
  probeSession,
  revokeSelf,
  savedError,
  sessionFromSetCookie,
  withSessionCookie,
} from './pairing.ts'

describe('填进来的地址和链接', () => {
  it('配对链接：取出地址和码，码去掉连字符、转大写', () => {
    expect(parsePairingLink(' http://192.168.1.5:9010/pair#token=abcd-efgh-jkmn ')).toEqual({
      ok: true,
      origin: 'http://192.168.1.5:9010',
      code: 'ABCDEFGHJKMN',
    })
    expect(parsePairingLink('https://desk.x.ts.net/pair#token=ABCD')).toMatchObject({
      ok: true,
      origin: 'https://desk.x.ts.net',
    })
    expect(parsePairingLink('http://192.168.1.5:9010/')).toMatchObject({ ok: false })
    expect(parsePairingLink('ABCD-EFGH')).toMatchObject({ ok: false })
  })

  it('地址：IP 不写协议当内网直连（默认端口 9010），域名当 HTTPS', () => {
    expect(parseAddress('192.168.1.5')).toEqual({ ok: true, origin: 'http://192.168.1.5:9010' })
    expect(parseAddress('192.168.1.5:9013')).toEqual({ ok: true, origin: 'http://192.168.1.5:9013' })
    expect(parseAddress('desk.x.ts.net')).toEqual({ ok: true, origin: 'https://desk.x.ts.net' })
    expect(parseAddress('http://100.80.1.2:9010/settings')).toEqual({ ok: true, origin: 'http://100.80.1.2:9010' })
    expect(parseAddress('ftp://x')).toMatchObject({ ok: false })
    expect(parseAddress('http://u:p@10.0.0.2')).toMatchObject({ ok: false })
    expect(parseAddress('')).toMatchObject({ ok: false })
  })

  it('明文 HTTP 只能连内网和 tailnet 的地址', async () => {
    const lookup = async (host: string) => (host === 'nas.lan' ? ['192.168.1.9'] : ['93.184.216.34'])
    expect(await checkOrigin('https://anything.example', lookup)).toBeNull()
    expect(await checkOrigin('http://192.168.1.5:9010', lookup)).toBeNull()
    expect(await checkOrigin('http://100.80.1.2:9010', lookup)).toBeNull()
    expect(await checkOrigin('http://nas.lan:9010', lookup)).toBeNull()
    expect(await checkOrigin('http://example.com:9010', lookup)).toContain('明文 HTTP 仅限内网')
    expect(await checkOrigin('http://8.8.8.8:9010', lookup)).toContain('明文 HTTP 仅限内网')
    expect(
      await checkOrigin('http://gone.lan:9010', async () => {
        throw new Error('ENOTFOUND')
      }),
    ).toContain('无法解析 gone.lan')
  })

  it('连接的种类和默认名字', () => {
    expect(originKind('https://desk.x.ts.net')).toBe('tailnet')
    expect(originKind('http://100.80.1.2:9010')).toBe('tailnet')
    expect(originKind('http://192.168.1.5:9010')).toBe('lan')
    expect(originKind('http://127.0.0.1:9010')).toBe('local')
    expect(originKind('https://example.com')).toBe('https')
    expect(defaultName('https://desk.x.ts.net', null)).toBe('desk')
    expect(defaultName('http://192.168.1.5:9010', null)).toBe('192.168.1.5')
    expect(defaultName('http://192.168.1.5:9010', 'studio-desktop')).toBe('studio-desktop')
    expect(normalizeCode(' ab-cd ef ')).toBe('ABCDEF')
  })
})

describe('连不上的原因', () => {
  const failure = (code: string) => Object.assign(new TypeError('fetch failed'), { cause: { code } })
  it.each([
    ['ECONNREFUSED', '连接被拒绝'],
    ['ENOTFOUND', '无法解析地址'],
    ['UND_ERR_CONNECT_TIMEOUT', '连接超时'],
    ['EHOSTUNREACH', '网络不可达'],
    ['ECONNRESET', '与主机的连接已中断'],
    ['CERT_HAS_EXPIRED', '证书无效'],
  ])('%s', (code, text) => {
    expect(localized(describeNetworkError(failure(code)))).toContain(text)
  })

  it('超时和没见过的', () => {
    expect(localized(describeNetworkError(new DOMException('timeout', 'TimeoutError')))).toContain('连接超时')
    expect(describeNetworkError(failure('EWHAT'))).toEqual({ zh: '无法连接：EWHAT', en: "Can't connect: EWHAT" })
  })

  it('以前只存了一种语言的原因：认得的补成两种，认不出的照原文', () => {
    const reset = describeNetworkError(failure('ECONNRESET'))
    expect(savedError('与主机的连接已中断')).toEqual(reset)
    expect(savedError('Connection to the host lost')).toEqual(reset)
    expect(savedError(reset)).toEqual(reset)
    expect(savedError("Can't connect: EWHAT")).toEqual(describeNetworkError(failure('EWHAT')))
    expect(savedError('主机返回 502')).toEqual({ zh: '主机返回 502', en: 'Host returned 502' })
    expect(savedError('数据库被占用')).toBe('数据库被占用')
    for (const value of [null, undefined, '', 5, { zh: '只有中文' }]) expect(savedError(value)).toBeNull()
  })
})

describe('会话的 Cookie', () => {
  it('从 Set-Cookie 里取出会话；请求时替换掉页面带的同名 Cookie', () => {
    expect(sessionFromSetCookie(['a=1', 'dfs_session=tok; Path=/; HttpOnly'])).toBe('tok')
    expect(sessionFromSetCookie(['a=1'])).toBeNull()
    expect(withSessionCookie('a=1; dfs_session=old', 'new')).toBe('a=1; dfs_session=new')
    expect(withSessionCookie(undefined, 'new')).toBe('dfs_session=new')
  })
})

function headersOf(call: { init: RequestInit } | undefined) {
  return (call?.init.headers ?? {}) as Record<string, string>
}

function fakeHttp(routes: Record<string, (init: RequestInit) => Response | Promise<Response>>) {
  const calls: { url: string; init: RequestInit }[] = []
  const http: Http = {
    userAgent: 'UA DFSConsoleClient/0.1.0',
    fetch: (async (url: string, init: RequestInit) => {
      calls.push({ url, init })
      const route = routes[`${init.method ?? 'GET'} ${new URL(url).pathname}`]
      if (!route) throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } })
      return route(init)
    }) as typeof fetch,
  }
  return { http, calls }
}

describe('和主机说话', () => {
  it('配对：带客户端的 UA 换会话，再读主机的名字', async () => {
    const { http, calls } = fakeHttp({
      'POST /api/pair': () =>
        new Response(JSON.stringify({ ok: true, device: { id: 'dev1', name: '桌面客户端 · Linux' } }), {
          headers: { 'set-cookie': 'dfs_session=tok123; Path=/; HttpOnly' },
        }),
      'GET /api/session': () => new Response(JSON.stringify({ device: { id: 'dev1' }, host: { name: 'desk' } })),
    })
    expect(await pairWith(http, 'http://192.168.1.5:9010', 'abcd-efgh')).toEqual({
      ok: true,
      session: 'tok123',
      deviceId: 'dev1',
      hostName: 'desk',
    })
    expect(calls[0]?.init.body).toBe(JSON.stringify({ token: 'ABCDEFGH' }))
    expect(headersOf(calls[0])['user-agent']).toContain('DFSConsoleClient/')
    expect(headersOf(calls[1]).cookie).toBe('dfs_session=tok123')
  })

  it('配对失败按本机语言写原因，旧主机没给代号时写主机的原话；连不上写原因', async () => {
    const refusal: { ok: false; error: string; reason?: string } = { ok: false, error: 'Already used' }
    const { http } = fakeHttp({ 'POST /api/pair': () => Response.json(refusal) })
    expect(await pairWith(http, 'http://192.168.1.5:9010', 'X')).toEqual({ ok: false, error: 'Already used' })
    refusal.reason = 'used'
    expect(await pairWith(http, 'http://192.168.1.5:9010', 'X')).toEqual({ ok: false, error: '配对链接或配对码已使用' })
    const { http: down } = fakeHttp({})
    expect(await pairWith(down, 'http://192.168.1.5:9010', 'X')).toMatchObject({
      ok: false,
      error: expect.stringContaining('连接被拒绝'),
    })
  })

  it('探一下会话：好的、被撤销的、连不上的', async () => {
    const ok = fakeHttp({ 'GET /api/session': () => new Response(JSON.stringify({ host: { name: 'desk' } })) })
    expect(await probeSession(ok.http, 'http://x:1', 's')).toEqual({ kind: 'ok', hostName: 'desk', version: null })
    const revoked = fakeHttp({ 'GET /api/session': () => new Response('{}', { status: 401 }) })
    expect(await probeSession(revoked.http, 'http://x:1', 's')).toEqual({ kind: 'revoked' })
    expect(await probeSession(fakeHttp({}).http, 'http://x:1', 's')).toMatchObject({ kind: 'offline' })
  })

  it('用心跳里的主机名和版本，不把主机给的路径、控制符当版本', async () => {
    const host = { name: 'Desk\nA', version: '0.6.0+abc-12' }
    const ok = fakeHttp({ 'GET /api/session': () => Response.json({ host }) })
    expect(await probeSession(ok.http, 'http://x:1', 's')).toEqual({
      kind: 'ok',
      hostName: 'DeskA',
      version: host.version,
    })
    for (host.version of ['/tmp/client', 'a\r\nb', 'a'.repeat(161)]) {
      expect(await probeSession(ok.http, 'http://x:1', 's')).toMatchObject({ version: null })
    }
  })

  it('删掉时请主机撤销自己；主机连不上就写原因', async () => {
    const ok = fakeHttp({ 'POST /api/devices/dev1/revoke': () => new Response(JSON.stringify({ ok: true })) })
    expect(await revokeSelf(ok.http, 'http://x:1', 's', 'dev1')).toEqual({ kind: 'revoked' })
    expect(headersOf(ok.calls[0]).cookie).toBe('dfs_session=s')
    expect(await revokeSelf(fakeHttp({}).http, 'http://x:1', 's', 'dev1')).toMatchObject({ kind: 'unreachable' })
  })
})
