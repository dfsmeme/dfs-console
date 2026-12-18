import { createServer, type Server } from 'node:http'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ProjectSummary } from '../../shared/api.ts'
import { type Database, openDataDir } from '../db.ts'
import { EventHub } from '../events.ts'
import { AgentTools, TOOL_TOKEN_REJECTED } from '../plugins/agent-tools.ts'
import type { PluginHost } from '../plugins/host.ts'
import { closeServer, FakeProvider, type FakeSession, listen, tempDir } from '../testing.ts'
import { Conversations } from '../threads/conversations.ts'
import { ConsoleMcp, DELEGATE_TASK, THREAD_RENAME } from './mcp.ts'
import { Orchestrator } from './orchestrator.ts'

const PROJECT = 'prj_01ARYZ6S41TSV4RRFFQ69G5FAV'

let db: Database
let data: ReturnType<typeof tempDir>
let provider: FakeProvider
let conversations: Conversations
let orchestrator: Orchestrator
let agentTools: AgentTools
let server: Server
let origin: string

beforeEach(async () => {
  data = tempDir()
  db = openDataDir(data.dir)
  provider = new FakeProvider()
  agentTools = new AgentTools({ origin: () => origin, host: { plugins: [] } as unknown as PluginHost })
  conversations = new Conversations({
    db,
    hub: new EventHub(),
    providers: [provider],
    tools: agentTools,
    projects: { resolve: (id: string) => ({ id, name: 'video', path: 'video', dir: `/work/${id}` }) as never },
  })
  const projects: ProjectSummary[] = [
    { id: PROJECT, name: 'video', title: null, dir: '/work/video', openedAt: 0, problem: null },
  ]
  orchestrator = new Orchestrator({
    conversations,
    projects: { list: () => projects },
    providers: async () => [await provider.status()],
  })
  conversations.orchestration = orchestrator
  agentTools.console = new ConsoleMcp(orchestrator)
  server = createServer((req, res) => {
    void agentTools.handle(req, res, new URL(req.url ?? '/', 'http://x').pathname)
  })
  origin = await listen(server)
})

afterEach(async () => {
  await conversations.shutdown()
  await closeServer(server)
  db.close()
  data.remove()
})

async function owner() {
  await conversations.create(PROJECT, {
    provider: 'claude',
    model: 'haiku',
    permissionMode: 'supervised',
    text: '总控',
  })
  return provider.sessions.at(-1) as FakeSession
}

function toolNames(body: { result?: Record<string, unknown> }) {
  return ((body.result?.tools ?? []) as { name: string }[]).map((tool) => tool.name)
}

async function rpc(headers: Record<string, string>, method: string, params: unknown = {}) {
  const res = await fetch(`${origin}/agent/mcp/console`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  })
  return { status: res.status, body: (await res.json()) as { result?: Record<string, unknown>; error?: unknown } }
}

function consoleServer(session: FakeSession) {
  const found = session.ctx.mcpServers.find((each) => each.name === 'console')
  if (!found) throw new Error('会话里没有工作台的工具')
  return found
}

describe('工作台的编排工具', () => {
  it('工作台开的会话都带上，排在插件的前面，地址在工作台本机，令牌在请求头里', async () => {
    const session = await owner()
    expect(session.ctx.mcpServers.map((each) => each.name)).toEqual(['console'])
    const console = consoleServer(session)
    expect(console.url).toBe(`${origin}/agent/mcp/console`)
    expect(console.headers.Authorization).toMatch(/^Bearer \S{40,}$/)
  })

  it('没有令牌、错的令牌进不来', async () => {
    await owner()
    const attempts: Record<string, string>[] = [{}, { authorization: 'Bearer wrong' }]
    for (const headers of attempts) {
      const { status, body } = await rpc(headers, 'tools/list')
      expect(status).toBe(401)
      expect(body).toEqual({ error: TOOL_TOKEN_REJECTED() })
    }
  })

  it('列出工具；第 3 层的子会话没有派子任务', async () => {
    const session = await owner()
    const listed = await rpc(consoleServer(session).headers, 'tools/list')
    expect(toolNames(listed.body)).toContain(DELEGATE_TASK)
    expect(await session.ctx.mcpToolAllowed?.('console', DELEGATE_TASK)).toBe(true)
    let caller = session.ctx.threadId
    for (let level = 1; level <= 3; level++)
      caller = (await orchestrator.delegate(caller, { task: `${level}` })).threadId
    const deepest = provider.sessions.find((each) => each.ctx.threadId === caller) as FakeSession
    const deep = await rpc(consoleServer(deepest).headers, 'tools/list')
    expect(toolNames(deep.body)).not.toContain(DELEGATE_TASK)
    expect(await deepest.ctx.mcpToolAllowed?.('console', DELEGATE_TASK)).toBe(false)
  })

  it('调用按令牌认是哪个会话；出错的写明原因', async () => {
    const session = await owner()
    const headers = consoleServer(session).headers
    const renamed = await rpc(headers, 'tools/call', { name: THREAD_RENAME, arguments: { title: '新名字' } })
    const text = ((renamed.body.result?.content ?? []) as { text: string }[])[0]?.text ?? ''
    expect(JSON.parse(text)).toEqual({ threadId: session.ctx.threadId, title: '新名字' })
    const failed = await rpc(headers, 'tools/call', { name: DELEGATE_TASK, arguments: { task: ' ' } })
    expect(failed.body.result).toMatchObject({ isError: true, content: [{ text: 'task 不能是空的' }] })
  })

  it('编排工具的调用显示中文名，不算助手在动手', () => {
    expect(agentTools.toolTitle('console/delegate_task')).toBe('派子任务')
    const item = { type: 'tool', name: 'console/thread_send', input: '{}', output: '', status: 'completed' } as const
    expect(agentTools.passive({ ...item, title: null, images: [] } as never)).toBe(true)
    expect(agentTools.passive({ ...item, name: 'storyboard/update_panel' } as never)).toBe(false)
  })
})
