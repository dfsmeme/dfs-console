import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { loopbackHeaders } from '@dfs/plugin-server/auth'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { LOCAL_CACHE_CHECK_LIMIT } from '../shared/local-cache.ts'
import { checkStaticVersions, loopbackStaticProbe, parseCheckRequest, ServiceWorkerScript } from './local-cache.ts'
import { PLUGIN } from './plugin.ts'

const editorDir = fileURLToPath(new URL('..', import.meta.url))
const swEntry = path.join(editorDir, 'web', 'sw', 'main.ts')

function listen(handler: (req: IncomingMessage, res: ServerResponse) => void) {
  return new Promise<Server>((resolve) => {
    const server = createServer(handler)
    server.listen(0, '127.0.0.1', () => resolve(server))
  })
}

function origin(server: Server) {
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}

describe('ServiceWorkerScript', () => {
  let server: Server
  const script = new ServiceWorkerScript(swEntry, editorDir)

  beforeAll(async () => {
    server = await listen((req, res) => void script.serve(req, res, '/projects/p/plugins/editor/'))
  })
  afterAll(() => server.close())

  it('打成一个不带 import 的脚本，作用范围是插件前缀，不让浏览器缓存', async () => {
    const res = await fetch(`${origin(server)}/sw.js?plugin=editor&project=p`)
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('text/javascript; charset=utf-8')
    expect(res.headers.get('cache-control')).toBe('no-cache')
    expect(res.headers.get('service-worker-allowed')).toBe('/projects/p/plugins/editor/')
    const code = await res.text()
    expect(code).toContain('addEventListener')
    expect(code).not.toMatch(/^\s*(import|export)\s/m)
    const again = await fetch(`${origin(server)}/sw.js`, {
      headers: { 'If-None-Match': res.headers.get('etag') ?? '' },
    })
    expect(again.status).toBe(304)
  })

  it('源文件没变时不重新打包', async () => {
    const first = await script.script()
    expect(await script.script()).toBe(first)
  })
})

describe('parseCheckRequest', () => {
  it('收 public 里的路径，去重', () => {
    expect(parseCheckRequest({ paths: ['a.mp4', 'intro/a%20b.mp4', 'a.mp4'] })).toEqual({
      paths: ['a.mp4', 'intro/a%20b.mp4'],
    })
    expect(parseCheckRequest({ paths: [] })).toEqual({ paths: [] })
  })

  it.each([
    ['不是对象', null],
    ['没有 paths', {}],
    ['不是字符串', { paths: [1] }],
    ['..', { paths: ['../secret'] }],
    ['带查询', { paths: ['a.mp4?orig'] }],
    ['空段', { paths: ['a//b'] }],
    ['太多', { paths: Array.from({ length: LOCAL_CACHE_CHECK_LIMIT + 1 }, (_, i) => `${i}.mp4`) }],
  ])('拒绝：%s', (_name, body) => {
    expect(parseCheckRequest(body)).toBeNull()
  })
})

describe('checkStaticVersions', () => {
  let server: Server
  const seen: { url?: string; method?: string; token?: string | string[] }[] = []

  beforeAll(async () => {
    server = await listen((req, res) => {
      seen.push({ url: req.url, method: req.method, token: req.headers['x-dfs-plugin-token'] })
      if (req.url === '/projects/p/plugins/editor/static/a.mp4?v=7') {
        res.writeHead(200, { ETag: '"a-1"' })
      } else {
        res.writeHead(404)
      }
      res.end()
    })
  })
  afterAll(() => server.close())

  it('用 HEAD 按现在的版本问自己的 /static/，拿到和页面一样的 ETag；没有的给 null', async () => {
    const probe = loopbackStaticProbe(
      origin(server),
      '/projects/p/plugins/editor/',
      loopbackHeaders({ plugin: PLUGIN, mode: 'hosted', token: 'plugin-token' }),
      () => 7,
    )
    expect(await checkStaticVersions(['a.mp4', 'gone.mp4'], probe)).toEqual({
      etags: { 'a.mp4': '"a-1"', 'gone.mp4': null },
    })
    expect(seen.every((entry) => entry.method === 'HEAD' && entry.token === 'plugin-token')).toBe(true)
  })
})

describe('loopbackHeaders', () => {
  it('由工作台启动时带插件令牌，单独运行时带 Cookie', () => {
    expect(loopbackHeaders({ plugin: PLUGIN, mode: 'hosted', token: 't' })).toEqual({ 'x-dfs-plugin-token': 't' })
    expect(loopbackHeaders({ plugin: PLUGIN, mode: 'standalone', token: 't', port: 9011 })).toEqual({
      cookie: 'dfs-editor-9011=t',
    })
  })
})
