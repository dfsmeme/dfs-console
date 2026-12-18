import { describe, expect, it } from 'vitest'
import {
  clientRequestHeaders,
  isSecureOriginCandidate,
  isServiceManagement,
  matchesOrigin,
  stalePartitionDirs,
  withoutSessionCookies,
} from './web-session.ts'

describe('客户端窗口里的会话', () => {
  it('同一个工作台的页面、接口和 WebSocket 才带会话', () => {
    const origin = 'http://192.168.1.5:9010'
    expect(matchesOrigin('http://192.168.1.5:9010/api/session', origin)).toBe(true)
    expect(matchesOrigin('ws://192.168.1.5:9010/api/events', origin)).toBe(true)
    expect(matchesOrigin('http://192.168.1.5:9011/', origin)).toBe(false)
    expect(matchesOrigin('https://192.168.1.5:9010/', origin)).toBe(false)
    expect(matchesOrigin('https://example.com/', origin)).toBe(false)
    expect(matchesOrigin('wss://desk.x.ts.net/api/events', 'https://desk.x.ts.net')).toBe(true)
    expect(matchesOrigin('not a url', origin)).toBe(false)
  })

  it('主机续期时发的会话 Cookie 不进浏览器的 Cookie 库，别的 Cookie 照旧', () => {
    expect(
      withoutSessionCookies({
        'Set-Cookie': ['dfs_session=abc; Path=/; HttpOnly', 'other=1'],
        'content-type': ['text/html'],
      }),
    ).toEqual({ 'Set-Cookie': ['other=1'], 'content-type': ['text/html'] })
    expect(withoutSessionCookies({ 'set-cookie': ['dfs_session=abc'] })).toEqual({})
  })

  it('只有内网和 tailnet 的明文地址当作安全来源', () => {
    expect(isSecureOriginCandidate('http://192.168.1.5:9010')).toBe(true)
    expect(isSecureOriginCandidate('http://100.80.1.2:9010')).toBe(true)
    expect(isSecureOriginCandidate('http://127.0.0.1:9010')).toBe(false)
    expect(isSecureOriginCandidate('https://desk.x.ts.net')).toBe(false)
    expect(isSecureOriginCandidate('http://8.8.8.8:9010')).toBe(false)
    expect(isSecureOriginCandidate('http://desk.local:9010')).toBe(false)
  })
})

describe('发往工作台的请求头', () => {
  it('旧连接分区拦下本机管理，事件和普通请求带旧工作台认识的转发头', () => {
    for (const path of ['local-service', 'local-service/stop', 'local-service%2Fcancel?x=1']) {
      expect(isServiceManagement(`http://127.0.0.1/api/${path}`)).toBe(true)
    }
    expect(isServiceManagement('ws://127.0.0.1/api/events')).toBe(false)
    expect(isServiceManagement('http://127.0.0.1/api/settings')).toBe(false)
    expect(clientRequestHeaders({ forwarded: '' }, { version: '1', token: undefined }).forwarded).toBe('for=unknown')
  })

  it('带上会话；UA 缺客户端标记时补上（隔离框、Worker 发的请求也一样）', () => {
    expect(
      clientRequestHeaders(
        { 'User-Agent': 'Mozilla/5.0 Chrome/142', Cookie: 'a=1' },
        { token: 'tok', version: '0.1.0' },
      ),
    ).toEqual({
      Forwarded: 'for=unknown',
      'User-Agent': 'Mozilla/5.0 Chrome/142 DFSConsoleClient/0.1.0',
      Cookie: 'a=1; dfs_session=tok',
    })
    expect(
      clientRequestHeaders({ 'user-agent': 'X DFSConsoleClient/0.1.0' }, { token: undefined, version: '0.1.0' }),
    ).toEqual({ Forwarded: 'for=unknown', 'user-agent': 'X DFSConsoleClient/0.1.0' })
    expect(clientRequestHeaders({}, { token: undefined, version: '0.2.0' })).toEqual({
      'User-Agent': 'DFSConsoleClient/0.2.0',
      Forwarded: 'for=unknown',
    })
  })
})

describe('删掉的连接留下的数据', () => {
  it('只挑出不在连接列表里的连接分区', () => {
    expect(stalePartitionDirs(['connection-a', 'connection-b', 'other'], ['a'])).toEqual(['connection-b'])
    expect(stalePartitionDirs(['connection-a'], ['a'])).toEqual([])
  })
})
