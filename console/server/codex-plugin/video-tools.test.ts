import { setAmbientLanguage } from '@dfs/contracts'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import {
  CallToolResultSchema,
  type ElicitRequest,
  ElicitRequestSchema,
  type ElicitResult,
} from '@modelcontextprotocol/sdk/types.js'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { CODEX_TOOLS } from './allowed.ts'
import { type Workbench, workbenchServer } from './mcp.ts'
import { START_TOOL } from './page.ts'
import { appOnly, type CodexBackend } from './tool-module.ts'
import type { CodexCaller, ProjectAccess } from './tools.ts'
import { LIST_CHANGES, LIST_PROJECTS, RELEASE_PROJECT, UNDO_CHANGE, USE_PROJECT } from './video-tools.ts'

const ready: Workbench = { state: 'ready', name: '书房', language: 'zh', embedOrigin: null, projects: [] }
const PROJECTS = [
  { id: 'prj_1', name: '测评' },
  { id: 'prj_2', name: '开箱' },
]

let granted: Map<string, ProjectAccess>
let sent: { name: string; caller: CodexCaller; project: string; args: Record<string, unknown>; requestId: unknown }[]
let asked: ElicitRequest['params'][]
let confirms: string[]
let workbench: Workbench

beforeEach(() => {
  granted = new Map()
  sent = []
  asked = []
  confirms = []
  workbench = ready
})
afterEach(() => setAmbientLanguage('zh'))

const listed = (caller: CodexCaller) =>
  PROJECTS.map((project) => ({ ...project, access: granted.get(`${caller.thread} ${project.id}`) ?? null }))
const backend: CodexBackend = {
  projects: async (caller) => listed(caller),
  grant: async (caller, project, access) => {
    granted.set(`${caller.thread} ${project}`, access)
    return listed(caller)
  },
  revoke: async (caller, project) => {
    granted.delete(`${caller.thread} ${project}`)
    return listed(caller)
  },
  tool: async (caller, project, name, args, { requestId } = {}) => {
    sent.push({ name, caller, project, args, requestId })
    return { content: [{ type: 'text', text: '好' }] }
  },
  changes: async () => [{ id: 'chg_1', tool: 'edit_layers', subject: '片头', files: ['a.json'], at: 0, undone: true }],
  undo: async (_caller, _project, _change, confirmed) => {
    if (confirms.length && !confirmed) return { state: 'confirm', items: confirms }
    return { state: 'undone', change: 'chg_1', what: '片头' }
  },
}

async function connect(answer?: (params: ElicitRequest['params']) => ElicitResult) {
  const server = workbenchServer(
    {
      read: async () => workbench,
      ensure: async () => workbench,
      link: async () => null,
      start: async () => {},
      openBrowser: async () => false,
      panel: async () => ({}),
    },
    '1.0.0',
    backend,
  )
  const [a, b] = InMemoryTransport.createLinkedPair()
  const client = new Client(
    { name: 'codex', version: '1' },
    { capabilities: answer ? { elicitation: { form: {} } } : {} },
  )
  if (answer)
    client.setRequestHandler(ElicitRequestSchema, async ({ params }) => {
      asked.push(params)
      return answer(params)
    })
  await Promise.all([server.connect(a), client.connect(b)])
  return client
}

const meta = (threadId = 'thread-a', callId: string | null = 'call-1') => ({
  threadId,
  ...(callId ? { callId, 'x-codex-turn-metadata': { turn_id: 'turn-1' } } : {}),
})
const call = async (
  client: Client,
  name: string,
  args: Record<string, unknown> = {},
  _meta: Record<string, unknown> = meta(),
) => {
  const result = CallToolResultSchema.parse(await client.callTool({ name, arguments: args, _meta }))
  return { ...result, text: result.content.map((part) => (part.type === 'text' ? part.text : '')).join('\n') }
}

describe('给 Codex 对话的工具', () => {
  it('工作台没启动也列得全，每个业务工具都要写项目，写入带重试编号，中英文都有', async () => {
    workbench = { state: 'stopped', embedOrigin: null }
    for (const language of ['zh', 'en'] as const) {
      setAmbientLanguage(language)
      const { tools } = await (await connect()).listTools()
      const model = tools.filter((tool) => !appOnly(tool))
      for (const [name, { writes }] of Object.entries(CODEX_TOOLS)) {
        const tool = model.find((candidate) => candidate.name === name)
        expect(tool?.inputSchema.required, name).toContain('project')
        expect(Object.hasOwn(tool?.inputSchema.properties ?? {}, 'request_id'), name).toBe(writes)
        expect(tool?.annotations?.readOnlyHint, name).toBe(!writes)
        expect(Object.keys(tool?.inputSchema.properties ?? {}), name).not.toContain('machine')
        if (language === 'en') expect(JSON.stringify(tool), name).not.toMatch(/[\u4e00-\u9fff]/)
      }
    }
  })

  it('工作台没启动、又不能自动启动时说清原因，不去调业务', async () => {
    workbench = { state: 'stopped', embedOrigin: null, reason: 'by-user' }
    const refused = await call(await connect(), LIST_PROJECTS)
    expect(refused).toMatchObject({ isError: true })
    expect(refused.text).toContain('用户停止了')
  })

  it('照调用里的会话和参数转给服务端，没有进程里的当前项目', async () => {
    const client = await connect()
    await call(client, 'get_edit', { project: 'prj_1' })
    await call(client, 'edit_layers', { project: 'prj_2', revision: 'r', request_id: 'x1' }, meta('thread-b', 'call-2'))
    expect(sent).toEqual([
      {
        name: 'get_edit',
        caller: { thread: 'thread-a', turn: 'turn-1', call: 'call-1' },
        project: 'prj_1',
        args: {},
        requestId: null,
      },
      {
        name: 'edit_layers',
        caller: { thread: 'thread-b', turn: 'turn-1', call: 'call-2' },
        project: 'prj_2',
        args: { revision: 'r' },
        requestId: 'x1',
      },
    ])
    expect((await call(client, 'get_edit')).isError).toBe(true)
    expect(sent).toHaveLength(2)
  })

  it('模型调不了页面专用的工具，页面自己能调', async () => {
    const client = await connect()
    expect((await call(client, START_TOOL)).isError).toBe(true)
    expect((await call(client, START_TOOL, {}, meta('thread-a', null))).isError).toBeUndefined()
  })
})

describe('请用户允许使用项目', () => {
  it('没写项目时由用户挑，照用户选的权限给，不照模型要的给', async () => {
    const client = await connect(() => ({
      action: 'accept',
      content: { project: 'prj_2', access: 'read', library: false },
    }))
    const done = await call(client, USE_PROJECT, { access: 'render', library: true })
    expect(done.text).toContain('「开箱」（prj_2），权限 read')
    expect([...granted]).toEqual([['thread-a prj_2', { scope: 'read', library: false }]])
    expect(JSON.stringify(asked[0])).toContain('测评')
    expect(asked[0]?.message).toContain('能改，也能出片')
    expect((await call(client, USE_PROJECT, { project: 'prj_2', access: 'read' })).isError).toBeUndefined()
    expect(asked).toHaveLength(1)
    await call(client, USE_PROJECT, { project: 'prj_2', access: 'edit' })
    expect(asked).toHaveLength(2)
    expect((await call(client, LIST_PROJECTS, {}, meta('thread-b'))).text).not.toContain('已授权')
    await call(client, RELEASE_PROJECT, { project: 'prj_2' })
    expect(granted.size).toBe(0)
  })

  it('拒绝、关掉、弹不出来、认不出对话、没有这个项目：都不给，也不让模型反复问', async () => {
    for (const action of ['decline', 'cancel'] as const) {
      const refused = await call(await connect(() => ({ action })), USE_PROJECT, { access: 'read' })
      expect(refused).toMatchObject({ isError: true })
      expect(refused.text).toContain('不要重复请求')
    }
    expect((await call(await connect(), USE_PROJECT, { access: 'read' })).text).toContain('弹不出确认')
    const client = await connect(() => ({ action: 'accept', content: { access: 'read' } }))
    expect((await call(client, USE_PROJECT, { access: 'read' }, {})).text).toContain('认不出')
    expect((await call(client, USE_PROJECT, { project: 'prj_9', access: 'read' })).text).toContain('没有这个项目')
    expect(granted.size).toBe(0)
  })
})

describe('撤销', () => {
  it('没有重叠直接撤；有重叠时用户选了盖掉才撤，模型和自动答应都不能代答', async () => {
    const plain = await connect(() => ({ action: 'decline' }))
    expect((await call(plain, UNDO_CHANGE, { project: 'prj_1' })).text).toBe('已撤销：片头')
    expect(asked).toEqual([])
    confirms = ['分镜 1 的画面']
    expect((await call(plain, UNDO_CHANGE, { project: 'prj_1', confirmed: true })).text).toContain('没有同意')
    expect(asked[0]?.message).toContain('分镜 1 的画面')
    const automatic = await connect(() => ({ action: 'accept', content: {} }))
    expect((await call(automatic, UNDO_CHANGE, { project: 'prj_1' })).isError).toBe(true)
    const keeps = await connect(() => ({ action: 'accept', content: { later: 'keep' } }))
    expect((await call(keeps, UNDO_CHANGE, { project: 'prj_1' })).text).toContain('没有同意')
    const agrees = await connect(() => ({ action: 'accept', content: { later: 'overwrite' } }))
    expect((await call(agrees, UNDO_CHANGE, { project: 'prj_1' })).text).toBe('已撤销：片头')
    expect((await call(plain, LIST_CHANGES, { project: 'prj_1' })).text).toContain('chg_1 | edit_layers | 片头')
  })
})
