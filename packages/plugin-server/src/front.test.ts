import { createServer, type RequestListener } from 'node:http'
import type { AddressInfo } from 'node:net'
import { PLUGIN_TOKEN_HEADER } from '@dfs/contracts'
import { WriteGuard } from '@dfs/contracts/write-guard'
import { afterEach, describe, expect, it } from 'vitest'
import { DENY_NOT_HOSTED } from './auth.ts'
import { servePluginFront } from './front.ts'

const plugin = { id: 'storyboard', name: { zh: '分镜', en: 'Storyboard' } }
const BASE = '/projects/prj_1/plugins/storyboard/'
const cleanups: (() => void)[] = []

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup()
})

async function start(mcp: boolean) {
  const seen: string[] = []
  const answer =
    (name: string): RequestListener =>
    (req, res) => {
      seen.push(name)
      res.end(`${name} ${req.url}`)
    }
  const server = createServer()
  servePluginFront(server, {
    auth: { plugin, mode: 'hosted', token: 'secret' },
    base: BASE,
    writes: new WriteGuard({ name: plugin.id, api: 1 }),
    events: { upgrade: (_req, socket) => socket.destroy() },
    api: answer('api'),
    mcp: mcp ? answer('mcp') : null,
    toolsRefused: () => 'refused',
    page: answer('page'),
    devPages: null,
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  cleanups.push(() => {
    server.closeAllConnections()
    server.close()
  })
  const ask = async (path: string, token = 'secret') => {
    const response = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`, {
      headers: { [PLUGIN_TOKEN_HEADER]: token },
    })
    return [response.status, await response.text()]
  }
  return { ask, seen }
}

describe('插件的请求入口', () => {
  it('令牌不对时哪条路都到不了', async () => {
    const { ask, seen } = await start(true)
    for (const path of ['api/state', 'mcp', '', 'assets/a.js'])
      expect(await ask(BASE + path, 'wrong')).toEqual([401, DENY_NOT_HOSTED(plugin)])
    expect(seen).toEqual([])
  })

  it('接口和工具去掉前缀，页面保留前缀，前缀之外不给', async () => {
    const { ask } = await start(true)
    expect(await ask(`${BASE}api/state?a=1`)).toEqual([200, 'api /api/state?a=1'])
    expect(await ask(`${BASE}mcp`)).toEqual([200, 'mcp /mcp'])
    expect(await ask(`${BASE}apis`)).toEqual([200, `page ${BASE}apis`])
    expect(await ask('/api/state')).toEqual([404, 'not found'])
  })

  it('没有工具时说明原因，不落到页面', async () => {
    const { ask, seen } = await start(false)
    expect(await ask(`${BASE}mcp`)).toEqual([404, 'refused'])
    expect(seen).toEqual([])
  })
})
