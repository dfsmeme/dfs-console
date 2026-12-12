import { describe, expect, it } from 'vitest'
import {
  type AuthConfig,
  checkRequest,
  checkUpgrade,
  cookieName,
  DENY_BAD_TOKEN,
  DENY_NO_TOKEN,
  DENY_NOT_HOSTED,
  DENY_ORIGIN,
  generateToken,
  type PluginIdentity,
  parseCookies,
  tokensEqual,
} from './auth.ts'

const PLUGIN: PluginIdentity = { id: 'editor', name: { zh: '剪辑', en: 'Editor' } }
const config: AuthConfig = { plugin: PLUGIN, mode: 'standalone', token: 'secret-token', port: 9011 }
const cookie = `${cookieName(PLUGIN, 9011)}=secret-token`

describe('令牌换 Cookie', () => {
  it('带对的令牌访问时设 HttpOnly Cookie，并重定向到去掉令牌的地址', () => {
    const result = checkRequest({ method: 'GET', url: '/?token=secret-token&c=Main&theme=dark', headers: {} }, config)
    expect(result).toEqual({
      kind: 'redirect',
      location: '/?c=Main&theme=dark',
      setCookie: 'dfs-editor-9011=secret-token; Path=/; HttpOnly; SameSite=Lax',
    })
  })

  it('路径前缀保留在重定向地址里', () => {
    const result = checkRequest(
      { method: 'GET', url: '/projects/p/plugins/editor/?token=secret-token', headers: {} },
      config,
    )
    expect(result).toMatchObject({ kind: 'redirect', location: '/projects/p/plugins/editor/' })
  })

  it('令牌不对时拒绝', () => {
    expect(checkRequest({ method: 'GET', url: '/?token=wrong', headers: {} }, config)).toEqual({
      kind: 'deny',
      status: 401,
      message: DENY_BAD_TOKEN(PLUGIN),
    })
  })

  it('POST 不能用地址栏里的令牌', () => {
    expect(checkRequest({ method: 'POST', url: '/api/install?token=secret-token', headers: {} }, config)).toMatchObject(
      {
        kind: 'deny',
        status: 401,
      },
    )
  })
})

describe('之后的请求都要 Cookie', () => {
  it.each(['/', '/api/project', '/@vite/client', '/@fs/home/x/src/index.ts', '/static/a.mp4'])(
    '没有 Cookie 时拒绝 %s',
    (url) => {
      expect(checkRequest({ method: 'GET', url, headers: {} }, config)).toEqual({
        kind: 'deny',
        status: 401,
        message: DENY_NO_TOKEN(PLUGIN),
      })
    },
  )

  it('Cookie 对时放行', () => {
    expect(checkRequest({ method: 'GET', url: '/api/project', headers: { cookie } }, config)).toEqual({ kind: 'allow' })
  })

  it('别的端口的 Cookie 不算', () => {
    const other = `${cookieName(PLUGIN, 4711)}=secret-token`
    expect(checkRequest({ method: 'GET', url: '/', headers: { cookie: other } }, config)).toMatchObject({
      kind: 'deny',
    })
  })

  it('Cookie 的值不对时拒绝', () => {
    const bad = `${cookieName(PLUGIN, 9011)}=nope`
    expect(checkRequest({ method: 'GET', url: '/', headers: { cookie: bad } }, config)).toMatchObject({ kind: 'deny' })
  })
})

describe('POST 校验 Origin', () => {
  it('本机地址放行', () => {
    for (const origin of ['http://127.0.0.1:9011', 'http://localhost:9011']) {
      expect(checkRequest({ method: 'POST', url: '/api/install', headers: { cookie, origin } }, config)).toEqual({
        kind: 'allow',
      })
    }
  })

  it.each([
    ['别的网站', 'http://evil.example'],
    ['别的端口', 'http://127.0.0.1:9010'],
    ['https', 'https://127.0.0.1:9011'],
    ['没有 Origin', undefined],
  ])('%s 拒绝', (_, origin) => {
    expect(checkRequest({ method: 'POST', url: '/api/install', headers: { cookie, origin } }, config)).toEqual({
      kind: 'deny',
      status: 403,
      message: DENY_ORIGIN(PLUGIN),
    })
  })
})

describe('HMR WebSocket', () => {
  it('要 Cookie', () => {
    expect(checkUpgrade({ url: '/', headers: {} }, config)).toBe(false)
    expect(checkUpgrade({ url: '/', headers: { cookie } }, config)).toBe(true)
  })

  it('Origin 不对时拒绝', () => {
    expect(checkUpgrade({ url: '/', headers: { cookie, origin: 'http://evil.example' } }, config)).toBe(false)
    expect(checkUpgrade({ url: '/', headers: { cookie, origin: 'http://127.0.0.1:9011' } }, config)).toBe(true)
  })
})

describe('由工作台启动时只认插件令牌', () => {
  const hosted: AuthConfig = { plugin: PLUGIN, mode: 'hosted', token: 'plugin-token' }
  const base = '/projects/prj_01ARYZ6S41TSV4RRFFQ69G5FAV/plugins/editor/'

  it.each([
    ['GET', `${base}`],
    ['GET', `${base}@vite/client`],
    ['GET', `${base}static/a.mp4`],
    ['POST', `${base}api/install`],
  ])('请求头带对的令牌时放行 %s %s，不查 Origin', (method, url) => {
    expect(
      checkRequest(
        { method, url, headers: { pluginToken: 'plugin-token', origin: 'https://box.tailnet.ts.net' } },
        hosted,
      ),
    ).toEqual({ kind: 'allow' })
  })

  it.each([
    ['没有令牌', {}],
    ['令牌不对', { pluginToken: 'nope' }],
    ['令牌是前缀', { pluginToken: 'plugin-tok' }],
    ['只有单独运行时的 Cookie', { cookie: `${cookieName(PLUGIN, 9011)}=plugin-token` }],
  ])('%s时拒绝', (_, headers) => {
    expect(checkRequest({ method: 'GET', url: base, headers }, hosted)).toEqual({
      kind: 'deny',
      status: 401,
      message: DENY_NOT_HOSTED(PLUGIN),
    })
  })

  it('地址栏的令牌不换 Cookie', () => {
    expect(checkRequest({ method: 'GET', url: `${base}?token=plugin-token`, headers: {} }, hosted)).toMatchObject({
      kind: 'deny',
    })
    expect(
      checkRequest(
        { method: 'GET', url: `${base}?token=plugin-token`, headers: { pluginToken: 'plugin-token' } },
        hosted,
      ),
    ).toEqual({ kind: 'allow' })
  })

  it('HMR WebSocket 也只认请求头', () => {
    expect(checkUpgrade({ url: base, headers: { pluginToken: 'plugin-token' } }, hosted)).toBe(true)
    expect(checkUpgrade({ url: base, headers: { pluginToken: 'nope' } }, hosted)).toBe(false)
    expect(checkUpgrade({ url: base, headers: { cookie: `${cookieName(PLUGIN, 9011)}=plugin-token` } }, hosted)).toBe(
      false,
    )
  })
})

describe('工具函数', () => {
  it('parseCookies 取第一个同名值', () => {
    const cookies = parseCookies('a=1; b = 2; a=3; broken; c=x=y')
    expect(cookies.get('a')).toBe('1')
    expect(cookies.get('b')).toBe('2')
    expect(cookies.get('c')).toBe('x=y')
    expect(cookies.has('broken')).toBe(false)
  })

  it('tokensEqual 比较内容，长度不同也不抛错', () => {
    expect(tokensEqual('abc', 'abc')).toBe(true)
    expect(tokensEqual('abcd', 'abc')).toBe(false)
    expect(tokensEqual(undefined, 'abc')).toBe(false)
    expect(tokensEqual('', 'abc')).toBe(false)
  })

  it('generateToken 每次不同、足够长', () => {
    const a = generateToken()
    expect(a).toMatch(/^[\w-]{32}$/)
    expect(generateToken()).not.toBe(a)
  })
})

describe('按插件区分', () => {
  const assets: PluginIdentity = { id: 'assets', name: { zh: '素材', en: 'Assets' } }

  it('Cookie 名带插件和端口，别的插件的 Cookie 不认', () => {
    expect(cookieName(assets, 9011)).toBe('dfs-assets-9011')
    const other = { plugin: assets, mode: 'standalone', token: 'secret-token', port: 9011 } as const
    expect(checkRequest({ method: 'GET', url: '/', headers: { cookie } }, other)).toMatchObject({ kind: 'deny' })
  })

  it('拒绝的说明以插件的名字开头', () => {
    expect(DENY_NO_TOKEN(assets).startsWith('素材：')).toBe(true)
    expect(DENY_NO_TOKEN(PLUGIN).startsWith('剪辑：')).toBe(true)
  })
})
