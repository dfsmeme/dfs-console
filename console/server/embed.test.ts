import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { DeviceSummary } from '../shared/api.ts'
import { httpsOrigin, WORKBENCH_ACTION, WORKBENCH_LINK_ACTION, workbenchActions } from './codex-plugin/control.ts'
import { EMBED_COOKIE, SESSION_COOKIE } from './cookies.ts'
import { EMBED_CODE_TTL_MS, EMBED_DEVICES_LIMIT, EmbedCodes, embedUrl } from './embed.ts'
import { consumePairingCode } from './pairing-codes.ts'
import { startTestConsole, type TestConsole } from './test-console.ts'

let c: TestConsole

beforeEach(async () => {
  c = await startTestConsole()
})

afterEach(async () => {
  await c.close()
})

async function pair(token: string, headers: Record<string, string> = {}) {
  const res = await fetch(`${c.origin}/api/pair`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-proto': 'https', ...headers },
    body: JSON.stringify({ token }),
  })
  const setCookie = res.headers.get('set-cookie') ?? ''
  return { body: await res.json(), setCookie, cookie: setCookie.split(';')[0] ?? '' }
}

const devices = async (cookie: string) =>
  (await (await fetch(`${c.origin}/api/devices`, { headers: { cookie } })).json()) as DeviceSummary[]

describe('嵌在 Codex 里的会话', () => {
  it('一次性的码换一条分区、只走 HTTPS 的 Cookie，用过、过期就作废', async () => {
    const code = c.embedCodes.issue()
    const first = await pair(code)
    expect(first.body).toMatchObject({ ok: true })
    for (const part of [`${EMBED_COOKIE}=`, 'HttpOnly', 'SameSite=None', 'Secure', 'Partitioned'])
      expect(first.setCookie).toContain(part)
    expect((await fetch(`${c.origin}/api/health`, { headers: { cookie: first.cookie } })).status).toBe(200)
    expect((await pair(code)).body).toMatchObject({ ok: false, reason: 'unknown' })
    const codes = new EmbedCodes()
    expect(codes.consume(codes.issue(0), EMBED_CODE_TTL_MS)).toBe(false)
  })

  it('不经 HTTPS 不给会话，码留着', async () => {
    const code = c.embedCodes.issue()
    const plain = await pair(code, { 'x-forwarded-proto': 'http' })
    expect(plain.body).toMatchObject({ ok: false })
    expect(plain.setCookie).toBe('')
    expect((await pair(code)).body).toMatchObject({ ok: true })
  })

  it('普通配对码换的还是原来的 Cookie', async () => {
    const { url } = linkOf({ kind: 'browser' })
    const paired = await pair(new URLSearchParams(new URL(url ?? '').hash.slice(1)).get('token') ?? '')
    expect(paired.setCookie).toContain(`${SESSION_COOKIE}=`)
    expect(paired.setCookie).toContain('SameSite=Lax')
  })

  it('重开沿用同一台设备；会话丢了再配，旧的只留几台，多出来的撤销', async () => {
    const first = await pair(c.embedCodes.issue())
    const again = await pair(c.embedCodes.issue(), { cookie: first.cookie })
    expect(again.cookie).toBe(first.cookie)
    let last = first
    for (let i = 0; i < EMBED_DEVICES_LIMIT; i++) last = await pair(c.embedCodes.issue())
    expect((await devices(last.cookie)).length).toBe(EMBED_DEVICES_LIMIT)
    expect((await fetch(`${c.origin}/api/health`, { headers: { cookie: first.cookie } })).status).toBe(401)
  })

  it('只有嵌入的页面限定能被谁框住', async () => {
    const page = await fetch(`${c.origin}/embed`, { headers: { accept: 'text/html' } })
    expect(page.status).toBe(200)
    expect(page.headers.get('content-security-policy')).toContain('https://*.web-sandbox.oaiusercontent.com')
    const { cookie } = await pair(c.embedCodes.issue())
    const app = await fetch(`${c.origin}/`, { headers: { cookie, accept: 'text/html' } })
    expect(app.headers.get('content-security-policy')).toContain('frame-ancestors')
  })
})

const signal = new AbortController().signal
const source = (embedOrigin: string | null = 'https://desk.example.ts.net') => ({
  db: c.db,
  embedCodes: c.embedCodes,
  localOrigin: 'http://127.0.0.1:9010',
  embedOrigin: () => embedOrigin,
  host: { plugins: [], ensureStarted: async () => undefined, acquire: () => undefined },
  name: () => '书房',
  language: () => 'zh' as const,
  projects: () => [{ id: 'prj_1', name: '001', title: 'AI 工具实测' }],
})

const linkOf = (body: unknown, origin?: string | null) =>
  workbenchActions(source(origin))[WORKBENCH_LINK_ACTION]?.(body, signal) as { url: string | null }

describe('给 Codex 插件的本机接口', () => {
  it('回名字、语言、能内嵌的地址和项目', () => {
    expect(workbenchActions(source())[WORKBENCH_ACTION]?.(null, signal)).toEqual({
      name: '书房',
      language: 'zh',
      embedOrigin: 'https://desk.example.ts.net',
      projects: [{ id: 'prj_1', name: 'AI 工具实测' }],
    })
    expect(httpsOrigin('https://desk.example.ts.net/')).toBe('https://desk.example.ts.net')
    const origin = httpsOrigin('https://desk.example.ts.net:9012/')
    expect(origin).toBe('https://desk.example.ts.net:9012')
    expect(linkOf({ kind: 'embed' }, origin).url).toContain(`${origin}/embed#token=`)
    expect(httpsOrigin('http://127.0.0.1:9010')).toBeNull()
  })

  it('链接带要去的地方；没有 HTTPS 地址就没有内嵌链接；不是站内路径的拒绝', () => {
    const url = new URL(linkOf({ kind: 'browser', path: '/p/prj_1?tab=topics' }).url ?? '')
    expect(url.origin + url.pathname).toBe('http://127.0.0.1:9010/pair')
    const params = new URLSearchParams(url.hash.slice(1))
    expect(params.get('to')).toBe('/p/prj_1?tab=topics')
    expect(consumePairingCode(c.db, params.get('token') ?? '')).toEqual({ ok: true })
    expect(linkOf({ kind: 'embed' }).url).toMatch(/^https:\/\/desk\.example\.ts\.net\/embed#token=/)
    expect(linkOf({ kind: 'embed' }, null).url).toBeNull()
    for (const path of ['//evil.test', 'https://evil.test', '/\\evil.test', 'p/1', '/a\nb'])
      expect(() => linkOf({ kind: 'embed', path })).toThrow()
    expect(embedUrl('https://a.test', 'CODE')).toBe('https://a.test/embed#token=CODE')
  })
})
