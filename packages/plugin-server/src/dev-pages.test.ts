import { EventEmitter } from 'node:events'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { type DevPagesOptions, serveDevPages } from './dev-pages.ts'

const closers: (() => unknown)[] = []
afterEach(async () => {
  for (const close of closers.splice(0).reverse()) await close()
})

const output = [
  { type: 'asset', fileName: 'index.html', source: '<html><head></head><body>包</body></html>' },
  { type: 'chunk', fileName: 'assets/index-1.js', code: 'bundled' },
]

async function start({ bundled = true, build = async () => ({ output }) as unknown } = {}) {
  const pluginDir = mkdtempSync(path.join(tmpdir(), 'dfs-dev-pages-'))
  closers.push(() => rmSync(pluginDir, { recursive: true, force: true }))
  for (const dir of ['web', 'shared']) mkdirSync(path.join(pluginDir, dir))
  writeFileSync(path.join(pluginDir, 'vite.config.ts'), '')
  writeFileSync(path.join(pluginDir, 'shared', 'a.ts'), 'a')
  writeFileSync(path.join(pluginDir, 'web', 'index.html'), 'a')
  const state = { builds: 0, servers: 0, sent: [] as unknown[], broken: false }
  const watcher = Object.assign(new EventEmitter(), { add: () => {} })
  const tools = async () => ({
    build: async () => {
      state.builds += 1
      return build()
    },
    createServer: async () => {
      state.servers += 1
      return {
        watcher,
        config: { root: path.join(pluginDir, 'web') },
        environments: { client: { moduleGraph: { onFileChange: () => {} } } },
        transformRequest: async () => {
          if (state.broken) throw new Error('语法错误')
        },
        ws: { on: () => {}, send: (event: unknown) => state.sent.push(event) },
        middlewares: (_req: unknown, res: { end: (text: string) => void }) => res.end('逐个模块'),
        close: async () => {},
      }
    },
  })
  const open = async () => {
    const pages = serveDevPages({
      tools: tools as unknown as DevPagesOptions['tools'],
      pluginDir,
      plugin: 'assets',
      base: '/plugins/assets/',
      cacheDir: path.join(pluginDir, 'cache'),
      bundled,
    })
    await pages.ready()
    const server = createServer(pages.handle)
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    closers.push(() => {
      server.closeAllConnections()
      server.close()
      return pages.close()
    })
    const { port } = server.address() as AddressInfo
    return async (url: string) => (await fetch(`http://127.0.0.1:${port}${url}`)).text()
  }
  return { get: await open(), open, state, watcher, pluginDir }
}

describe('开发模式的插件页面', () => {
  it('入口页和它的资源用预先打好的包，不等开发服务器', async () => {
    const { get, state } = await start()
    const page = await get('/plugins/assets/?theme=dark')
    expect(page).toContain('<base href="/plugins/assets/">')
    expect(page).toContain('dfs:bundle-stale')
    expect(await get('/plugins/assets/assets/index-1.js')).toBe('bundled')
    expect(state.servers).toBe(0)
    expect(await get('/plugins/assets/src/main.tsx')).toBe('逐个模块')
    expect(await get('/elsewhere')).toBe('逐个模块')
  })

  it('先打包也按开发环境，之后的热更新不会变成整页刷新', async () => {
    const before = process.env.NODE_ENV
    delete process.env.NODE_ENV
    try {
      const seen: (string | undefined)[] = []
      const { get } = await start({
        build: async () => {
          seen.push(process.env.NODE_ENV)
          return { output }
        },
      })
      await get('/plugins/assets/')
      expect(seen).toEqual(['development'])
    } finally {
      process.env.NODE_ENV = before
    }
  })

  it('源码变了：开着的页面收到通知，新打开的改走热更新，旧包的资源还能取', async () => {
    const { get, state, watcher, pluginDir } = await start()
    await get('/plugins/assets/')
    await get('/plugins/assets/src/main.tsx')
    watcher.emit('all', 'change', path.join(pluginDir, 'web', 'elsewhere', '..', 'index.html'))
    await vi.waitFor(() => expect(state.sent).toEqual(['dfs:bundle-stale']))
    expect(await get('/plugins/assets/')).toBe('逐个模块')
    expect(await get('/plugins/assets/assets/index-1.js')).toBe('bundled')
  })

  it('源码写坏时不刷新开着的页面，改好了才通知', async () => {
    const { get, state, watcher, pluginDir } = await start()
    await get('/plugins/assets/src/main.tsx')
    const file = path.join(pluginDir, 'shared', 'a.ts')
    state.broken = true
    watcher.emit('all', 'change', file)
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(state.sent).toEqual([])
    expect(await get('/plugins/assets/')).toBe('逐个模块')
    state.broken = false
    watcher.emit('all', 'change', path.join(pluginDir, 'web', 'index.html'))
    await vi.waitFor(() => expect(state.sent).toEqual(['dfs:bundle-stale']))
  })

  it('没装好监听时改的源码，下次打开也不会给旧包', async () => {
    const { get, pluginDir } = await start()
    expect(await get('/plugins/assets/')).toContain('包')
    writeFileSync(path.join(pluginDir, 'shared', 'a.ts'), 'changed')
    expect(await get('/plugins/assets/')).toBe('逐个模块')
  })

  it('插件重新启动时源码没变就接着用上次的包', async () => {
    const { get, open, state } = await start()
    await get('/plugins/assets/')
    await new Promise((resolve) => setTimeout(resolve, 50))
    const again = await open()
    expect(await again('/plugins/assets/')).toContain('包')
    expect(state.builds).toBe(1)
  })

  it('单独启动或打包失败时照常逐个模块加载', async () => {
    const alone = await start({ bundled: false })
    expect(await alone.get('/plugins/assets/')).toBe('逐个模块')
    expect(alone.state.builds).toBe(0)
    const broken = await start({
      build: async () => {
        throw new Error('坏了')
      },
    })
    expect(await broken.get('/plugins/assets/')).toBe('逐个模块')
  })
})
