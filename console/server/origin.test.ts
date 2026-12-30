import { describe, expect, it } from 'vitest'
import { isOriginAllowed, needsOriginCheck } from './origin.ts'

describe('isOriginAllowed', () => {
  it('HTTPS 转发需要端口一致', () => {
    const headers = { 'x-forwarded-host': 'desk.example.ts.net:9012' }
    expect(isOriginAllowed({ ...headers, origin: 'https://desk.example.ts.net:9012' })).toBe(true)
    expect(isOriginAllowed({ ...headers, origin: 'https://desk.example.ts.net' })).toBe(false)
  })

  it('没有 Origin 时放行', () => {
    expect(isOriginAllowed({ host: '127.0.0.1:9010' })).toBe(true)
  })

  it('Sec-Fetch-Site 是 same-origin 时放行', () => {
    expect(isOriginAllowed({ host: '127.0.0.1:9010', origin: 'http://x.test', 'sec-fetch-site': 'same-origin' })).toBe(
      true,
    )
  })

  it('Origin 的 host 等于 Host', () => {
    expect(isOriginAllowed({ host: '127.0.0.1:9010', origin: 'http://127.0.0.1:9010' })).toBe(true)
  })

  it('经 tailscale serve 转发时比 X-Forwarded-Host', () => {
    expect(
      isOriginAllowed({
        host: '127.0.0.1:9010',
        origin: 'https://studio.example-tailnet.ts.net',
        'x-forwarded-host': 'studio.example-tailnet.ts.net',
      }),
    ).toBe(true)
  })

  it.each([
    ['别的端口（同站不同源）', 'http://127.0.0.1:5173'],
    ['别的网站', 'https://evil.example'],
    ['null', 'null'],
    ['乱写的', 'not a url'],
  ])('拒绝%s', (_, origin) => {
    expect(isOriginAllowed({ host: '127.0.0.1:9010', origin, 'sec-fetch-site': 'cross-site' })).toBe(false)
  })
})

describe('needsOriginCheck', () => {
  it('POST 等写请求和 WebSocket 升级要校验，读请求不用', () => {
    expect(needsOriginCheck('POST', false)).toBe(true)
    expect(needsOriginCheck('DELETE', false)).toBe(true)
    expect(needsOriginCheck('GET', true)).toBe(true)
    expect(needsOriginCheck('GET', false)).toBe(false)
    expect(needsOriginCheck('HEAD', false)).toBe(false)
  })
})
