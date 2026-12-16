import { utimesSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { connectWebSocket, tempDir, writeText } from './testing.ts'
import { buildIdOf, builtWeb, type ConsoleWeb, hasBuiltWeb, withBuildMeta } from './web.ts'

const INDEX = '<!doctype html><html><head><title>工作台</title></head><body></body></html>'

let dist: ReturnType<typeof tempDir>
let web: ConsoleWeb
let server: Server
let origin: string

beforeEach(async () => {
  dist = tempDir('dfs-console-dist-')
  writeText(join(dist.dir, 'index.html'), INDEX)
  writeText(join(dist.dir, 'assets', 'index-abc123.js'), 'console.log(1)')
  writeText(join(dist.dir, 'assets', 'inter-abc123.woff2'), Buffer.from([1, 2, 3]))
  writeText(join(dist.dir, 'notify-sw.js'), 'self.x = 1')
  web = builtWeb(dist.dir)
  server = createServer(web.handle)
  server.on('upgrade', web.upgrade)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

afterEach(async () => {
  server.closeAllConnections()
  await new Promise((resolve) => server.close(resolve))
  dist.remove()
})

const page = { accept: 'text/html', 'sec-fetch-dest': 'document' }

describe('打包好的工作台界面', () => {
  it('入口页不缓存，带上这次打包的版本', async () => {
    const res = await fetch(`${origin}/`, { headers: page })
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('no-store')
    const html = await res.text()
    expect(html).toContain(`<meta name="dfs-build" content="${buildIdOf(INDEX)}">`)
    expect(html).not.toContain('@vite/client')
    expect(web.build()).toBe(buildIdOf(INDEX))
  })

  it('入口页带上各插件的接口版本', () => {
    expect(withBuildMeta('<html><head></head></html>', 'b1', 'assets=1;editor=2')).toBe(
      '<html><head><meta name="dfs-build" content="b1"><meta name="dfs-plugin-api" content="assets=1;editor=2"></head></html>',
    )
    expect(withBuildMeta('<head>', 'b1')).toBe('<head><meta name="dfs-build" content="b1">')
  })

  it('页面地址都回入口页，带哈希的资源长期缓存', async () => {
    for (const path of ['/t/abc', '/settings', '/projects/p1/plugins/editor/', '/index.html']) {
      const res = await fetch(`${origin}${path}`, { headers: page })
      expect(res.status, path).toBe(200)
      expect(await res.text(), path).toContain('<title>工作台</title>')
    }
    const js = await fetch(`${origin}/assets/index-abc123.js`)
    expect(js.headers.get('cache-control')).toBe('public, max-age=31536000, immutable')
    expect(js.headers.get('content-type')).toBe('text/javascript; charset=utf-8')
    expect(await js.text()).toBe('console.log(1)')
    const font = await fetch(`${origin}/assets/inter-abc123.woff2`)
    expect(font.headers.get('content-type')).toBe('font/woff2')
    const worker = await fetch(`${origin}/notify-sw.js`)
    expect(worker.headers.get('cache-control')).toBe('no-cache')
    expect(await worker.text()).toBe('self.x = 1')
  })

  it('不存在的资源、目录外的路径和写请求不回入口页', async () => {
    expect((await fetch(`${origin}/assets/gone-123.js`, { headers: page })).status).toBe(404)
    expect((await fetch(`${origin}/assets/gone-123.js`)).status).toBe(404)
    expect((await fetch(`${origin}/gone.js`)).status).toBe(404)
    expect((await fetch(`${origin}/%2e%2e/package.json`)).status).toBe(404)
    expect((await fetch(`${origin}/assets/..%2f..%2fpackage.json`)).status).toBe(404)
    expect((await fetch(`${origin}/`, { method: 'POST', headers: page })).status).toBe(405)
  })

  it('重新打包后换成新版本', async () => {
    const before = web.build()
    const next = INDEX.replace('工作台', '工作台 2')
    writeText(join(dist.dir, 'index.html'), next)
    utimesSync(join(dist.dir, 'index.html'), new Date(), new Date(Date.now() + 5000))
    expect(web.build()).toBe(buildIdOf(next))
    expect(web.build()).not.toBe(before)
    expect(await (await fetch(`${origin}/`, { headers: page })).text()).toContain('工作台 2')
  })

  it('没有热更新连接', async () => {
    await expect(connectWebSocket(`${origin}/`)).rejects.toThrow()
  })

  it('没有打包时认得出来', () => {
    const empty = tempDir('dfs-console-dist-')
    expect(hasBuiltWeb(empty.dir)).toBe(false)
    expect(hasBuiltWeb(dist.dir)).toBe(true)
    empty.remove()
  })
})
