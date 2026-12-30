import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { setAmbientLanguage } from '@dfs/contracts'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import {
  CallToolResultSchema,
  ElicitRequestSchema,
  type ElicitResult,
  ToolListChangedNotificationSchema,
} from '@modelcontextprotocol/sdk/types.js'
import { afterEach, describe, expect, it } from 'vitest'
import { PANEL_TOOLS } from '../../shared/codex-panel.ts'
import { ControlSocket, controlSocketPath, controlTarget } from '../control-socket.ts'
import { tempDir } from '../testing.ts'
import { WORKBENCH_ACTION } from './control.ts'
import { controlLink, OPEN_TOOL, resourceUri, type Workbench, type WorkbenchLink, workbenchServer } from './mcp.ts'
import { CONNECT_TOOL, LINK_TOOL, OPEN_BROWSER_TOOL, START_TOOL } from './page.ts'
import { appOnly, type CodexBackend } from './tool-module.ts'

const ready: Workbench = {
  state: 'ready',
  name: '书房',
  language: 'zh',
  embedOrigin: 'https://desk.example.ts.net',
  projects: [{ id: 'prj_1', name: 'AI 工具实测' }],
}

afterEach(() => setAmbientLanguage('zh'))

const refuse = async (): Promise<never> => {
  throw new Error('backend')
}
const noBackend: CodexBackend = {
  projects: refuse,
  grant: refuse,
  revoke: refuse,
  bind: refuse,
  create: refuse,
  tool: refuse,
  changes: refuse,
  undo: refuse,
  guide: refuse,
}

async function connect(read: () => Workbench, extra: Partial<WorkbenchLink> = {}, answer?: () => ElicitResult) {
  const server = workbenchServer(
    {
      read: async () => read(),
      ensure: async () => read(),
      link: async (kind, path) => `https://link.test/${kind}?${path}#token=SECRET`,
      start: async () => {},
      openBrowser: async () => true,
      panel: async () => ({}),
      ...extra,
    },
    '1.0.0',
    noBackend,
  )
  const [a, b] = InMemoryTransport.createLinkedPair()
  const client = new Client(
    { name: 'codex', version: '1' },
    { capabilities: answer ? { elicitation: { form: {} } } : {} },
  )
  if (answer) client.setRequestHandler(ElicitRequestSchema, answer)
  await Promise.all([server.connect(a), client.connect(b)])
  return client
}

const call = async (client: Client, name: string, args: Record<string, unknown> = {}) => {
  const result = CallToolResultSchema.parse(await client.callTool({ name, arguments: args }))
  const [first] = result.content
  return { ...result, text: first?.type === 'text' ? first.text : '' }
}

describe('Codex 侧栏的工作台入口', () => {
  it('一个工具登记在侧栏和会话里，其余只给页面用', async () => {
    const { tools } = await (await connect(() => ready)).listTools()
    const open = tools.find((tool) => tool.name === OPEN_TOOL)
    expect(open?.title).toBe('DFS Console')
    expect(open?._meta).toEqual({
      ui: { resourceUri: resourceUri('https://desk.example.ts.net') },
      'openai/ui': { entrypoints: [{ type: 'global' }, { type: 'thread' }] },
    })
    const rest = tools.filter(appOnly)
    expect(rest.map((tool) => tool.name)).toEqual([
      CONNECT_TOOL,
      LINK_TOOL,
      OPEN_BROWSER_TOOL,
      START_TOOL,
      ...Object.values(PANEL_TOOLS),
    ])
    for (const tool of rest) expect(tool._meta).toEqual({ ui: { visibility: ['app'] } })
  })

  it('打开时不带参数也行；给模型的内容有项目、没有链接；不认识的项目报错', async () => {
    const client = await connect(() => ready)
    const opened = await call(client, OPEN_TOOL)
    expect(opened.structuredContent).toMatchObject({ state: 'ready', path: '/' })
    expect(opened.text).toContain('AI 工具实测 (prj_1)')
    expect(JSON.stringify(opened)).not.toContain('SECRET')
    expect((await call(client, OPEN_TOOL, { project: 'prj_1' })).structuredContent).toMatchObject({ path: '/p/prj_1' })
    expect((await call(client, OPEN_TOOL, { view: 'styles' })).structuredContent).toMatchObject({ path: '/g/styles' })
    expect((await call(client, OPEN_TOOL, { view: 'shotlist' })).structuredContent).toMatchObject({ path: '/' })
    expect((await call(client, OPEN_TOOL, { project: 'prj_2' })).isError).toBe(true)
  })

  it('页面只允许框当前的 HTTPS 地址，没有时一个都不允许', async () => {
    let current: Workbench = ready
    const client = await connect(() => current)
    const read = async () => (await client.readResource({ uri: resourceUri(null) })).contents[0]
    const page = await read()
    expect(page?._meta).toMatchObject({
      ui: { csp: { frameDomains: ['https://desk.example.ts.net'] } },
      'openai/ui': { permissions: { localNetwork: {} } },
    })
    current = { ...ready, embedOrigin: null }
    const bare = await read()
    expect(bare?._meta).toMatchObject({ ui: { csp: { frameDomains: [] } } })
    expect(bare?._meta).not.toHaveProperty('openai/ui.permissions')
  })

  it('能内嵌的地址变了就换页面地址，并通知重取工具，旧页面不会一直留着', async () => {
    let current: Workbench = { ...ready, embedOrigin: null }
    let changed = 0
    const client = await connect(() => current)
    client.setNotificationHandler(ToolListChangedNotificationSchema, () => {
      changed += 1
    })
    const uri = async () => {
      const { tools } = await client.listTools()
      return tools.find((tool) => tool.name === OPEN_TOOL)?._meta?.ui
    }
    const before = await uri()
    await call(client, CONNECT_TOOL)
    expect(changed).toBe(0)
    current = ready
    await call(client, CONNECT_TOOL)
    await call(client, CONNECT_TOOL)
    expect(changed).toBe(1)
    expect(await uri()).not.toEqual(before)
  })

  it('没启动时说没启动，启动后连上；不是站内路径的拒绝', async () => {
    let current: Workbench = { state: 'stopped', embedOrigin: ready.embedOrigin }
    const client = await connect(() => current, {
      start: async () => {
        current = ready
      },
    })
    expect((await call(client, CONNECT_TOOL)).structuredContent).toMatchObject({ state: 'stopped' })
    const page = (await client.readResource({ uri: resourceUri(ready.embedOrigin) })).contents[0]
    expect(page?._meta).toMatchObject({ ui: { csp: { frameDomains: [ready.embedOrigin] } } })
    expect((await call(client, START_TOOL, { path: '/p/prj_1' })).structuredContent).toMatchObject({
      state: 'ready',
      embedOrigin: ready.embedOrigin,
    })
    const wrong = await call(client, LINK_TOOL, { path: '//evil.test' })
    expect([wrong.isError, wrong.structuredContent]).toEqual([true, undefined])
  })

  it('浏览器用的登录链接要用户在确认框里选了才交给页面，连接时不带；嵌入用的不问', async () => {
    let answer: ElicitResult = { action: 'decline' }
    const client = await connect(
      () => ready,
      {},
      () => answer,
    )
    expect(JSON.stringify(await call(client, CONNECT_TOOL))).not.toContain('SECRET')
    for (const next of [{ action: 'decline' }, { action: 'accept', content: { link: 'keep' } }] as const) {
      answer = next
      const refused = await call(client, LINK_TOOL, { path: '/p/prj_1' })
      expect(refused).toMatchObject({ isError: true, structuredContent: { refused: true } })
      expect(JSON.stringify(refused)).not.toContain('SECRET')
    }
    expect((await call(await connect(() => ready), LINK_TOOL)).isError).toBe(true)
    const url = (kind: string) => `https://link.test/${kind}?/p/prj_1#token=SECRET`
    expect((await call(client, LINK_TOOL, { path: '/p/prj_1', kind: 'embed' })).structuredContent).toEqual({
      url: url('embed'),
    })
    answer = { action: 'accept', content: { link: 'share' } }
    expect((await call(client, LINK_TOOL, { path: '/p/prj_1' })).structuredContent).toEqual({ url: url('browser') })
  })

  it('已经在别处启动时，点启动直接连上，不再启动一次', async () => {
    const client = await connect(() => ready, {
      start: async () => {
        throw new Error('数据目录被占用')
      },
    })
    expect((await call(client, START_TOOL, { path: '/' })).structuredContent).toMatchObject({ state: 'ready' })
  })

  it('在浏览器里打开由本机程序做，链接不交给页面；打不开时如实说', async () => {
    const opened: string[] = []
    const client = await connect(() => ready, {
      openBrowser: async (url) => {
        opened.push(url)
        return opened.length === 1
      },
    })
    expect((await call(client, OPEN_BROWSER_TOOL, { path: '/p/prj_1' })).structuredContent).toEqual({ opened: true })
    expect(opened).toEqual(['https://link.test/browser?/p/prj_1#token=SECRET'])
    expect((await call(client, OPEN_BROWSER_TOOL)).structuredContent).toEqual({ opened: false })
  })

  it('经本机控制通道读状态：没有套接字是没启动，带着上次的 HTTPS 地址；没有这个接口是版本过旧', async () => {
    const data = tempDir()
    try {
      const link = controlLink(controlTarget(data.dir), join(data.dir, 'origin'), {
        start: async () => {},
        wake: async () => ({ reason: 'by-user' }),
        openBrowser: async () => false,
      })
      expect(await link.ensure()).toEqual({ state: 'stopped', embedOrigin: null, reason: 'by-user' })
      expect(await link.read()).toEqual({ state: 'stopped', embedOrigin: null })
      const state = { name: '书房', language: 'zh', embedOrigin: ready.embedOrigin, projects: [] }
      const running = new ControlSocket({
        dataDir: data.dir,
        handlers: { pair: () => ({ text: '' }), actions: () => ({ [WORKBENCH_ACTION]: () => state }) },
      })
      mkdirSync(join(controlSocketPath(data.dir), '..'), { recursive: true })
      await running.start()
      expect(await link.read()).toMatchObject({ state: 'ready' })
      state.embedOrigin = 'https://desk.example.ts.net:9012'
      expect(resourceUri(state.embedOrigin)).not.toBe(resourceUri(ready.embedOrigin))
      expect(await link.read()).toMatchObject({ embedOrigin: state.embedOrigin })
      running.close()
      expect(await link.read()).toEqual({ state: 'stopped', embedOrigin: state.embedOrigin })
      mkdirSync(join(controlSocketPath(data.dir), '..'), { recursive: true })
      const socket = new ControlSocket({ dataDir: data.dir, handlers: { pair: () => ({ text: '' }) } })
      await socket.start()
      expect(await link.read()).toEqual({ state: 'outdated' })
      socket.close()
    } finally {
      data.remove()
    }
  })

  it('列工具和页面只读状态，真正打开才按需启动；没启动时说明为什么', async () => {
    let woken = 0
    const client = await connect(() => ({ state: 'stopped', embedOrigin: null }), {
      ensure: async () => {
        woken++
        return woken === 1 ? { state: 'stopped', embedOrigin: null, reason: 'failed', message: '端口被占' } : ready
      },
    })
    await client.listTools()
    await client.listResources()
    await client.readResource({ uri: resourceUri(null) })
    expect(woken).toBe(0)
    expect((await call(client, OPEN_TOOL)).text).toContain('端口被占')
    expect((await call(client, OPEN_TOOL)).structuredContent).toMatchObject({ state: 'ready' })
  })
})
