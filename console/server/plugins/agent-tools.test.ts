import type { HostHandOff } from '@dfs/contracts'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CODEX_IMAGE_TOOL, type ConsoleEvent } from '../../shared/api.ts'
import { SESSION_COOKIE } from '../cookies.ts'
import { startTestConsole, type TestConsole } from '../test-console.ts'
import { addProject, echoPlugin, makeVideoRepo, until } from '../testing.ts'
import {
  AGENT_MCP_PREFIX,
  AgentTools,
  bearerToken,
  isAgentPath,
  parseAgentMcpPath,
  TOOL_TOKEN_REJECTED,
  ToolTokens,
  toolTitles,
} from './agent-tools.ts'
import type { LoadedPlugin } from './manifests.ts'

function toolPlugin(mcp = 'echo'): LoadedPlugin {
  const plugin = echoPlugin()
  return { ...plugin, manifest: { ...plugin.manifest, mcp } }
}

describe('工具令牌', () => {
  it('每个会话一个，绑定项目，同一个会话再要还是同一个', () => {
    const tokens = new ToolTokens()
    const a = tokens.issue('thr_a', 'prj_1')
    expect(tokens.issue('thr_a', 'prj_1')).toBe(a)
    expect(tokens.resolve(a)).toEqual({ threadId: 'thr_a', projectId: 'prj_1', language: 'zh' })
    const b = tokens.issue('thr_b', 'prj_2')
    expect(b).not.toBe(a)
    expect(tokens.resolve(b)?.projectId).toBe('prj_2')
  })

  it('不认识、空的令牌都不算', () => {
    const tokens = new ToolTokens()
    tokens.issue('thr_a', 'prj_1')
    expect(tokens.resolve('nope')).toBeUndefined()
    expect(tokens.resolve('')).toBeUndefined()
    expect(tokens.resolve(undefined)).toBeUndefined()
  })

  it('新的工作台进程不认旧令牌', () => {
    const a = new ToolTokens().issue('thr_a', 'prj_1')
    expect(new ToolTokens().resolve(a)).toBeUndefined()
  })

  it('从 Authorization 头取 Bearer 令牌', () => {
    expect(bearerToken('Bearer abc')).toBe('abc')
    expect(bearerToken('bearer abc ')).toBe('abc')
    expect(bearerToken('Basic abc')).toBeUndefined()
    expect(bearerToken(undefined)).toBeUndefined()
  })

  it('路径是 /agent/mcp/<插件 ID>', () => {
    expect(parseAgentMcpPath('/agent/mcp/editor')).toBe('editor')
    expect(parseAgentMcpPath('/agent/mcp/editor/')).toBe('editor')
    expect(parseAgentMcpPath('/agent/mcp/')).toBeUndefined()
    expect(parseAgentMcpPath('/agent/mcp/a/b')).toBeUndefined()
    expect(isAgentPath('/agent/mcp/editor')).toBe(true)
    expect(isAgentPath('/agents')).toBe(false)
  })
})

describe('助手经工作台用插件的工具', () => {
  let c: TestConsole
  let projectA: string
  let projectB: string

  beforeEach(async () => {
    c = await startTestConsole({ plugins: [toolPlugin()] })
    makeVideoRepo(c.root, '003_a')
    makeVideoRepo(c.root, '004_b')
    projectA = addProject(c, '003_a')
    projectB = addProject(c, '004_b')
  })

  afterEach(async () => {
    await c.close()
  })

  function call(pluginId: string, headers: Record<string, string>, body = '{"jsonrpc":"2.0","id":1,"method":"ping"}') {
    return fetch(`${c.origin}${AGENT_MCP_PREFIX}${pluginId}?probe=1`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body,
    })
  }

  it('给会话列出声明了 mcp 的插件，服务名用插件 ID，地址在工作台本机', () => {
    const [server] = c.agentTools.serversFor('thr_a', projectA)
    expect(server?.name).toBe('echo')
    expect(server?.url).toBe(`${c.origin}/agent/mcp/echo`)
    expect(server?.headers.Authorization).toMatch(/^Bearer \S{40,}$/)
  })

  it('没有插件声明 mcp 时不配', async () => {
    const plain = await startTestConsole({ plugins: [echoPlugin()] })
    expect(plain.agentTools.serversFor('thr_a', 'prj_x')).toEqual([])
    await plain.close()
  })

  it('核对令牌后转发到这个项目的插件：没起就先启动，加插件令牌，去掉工具令牌', async () => {
    const [server] = c.agentTools.serversFor('thr_a', projectA)
    expect(c.host.status(projectA, 'echo')?.state).toBe('stopped')
    const res = await call('echo', server?.headers ?? {}, '{"hello":1}')
    expect(res.status).toBe(200)
    const echoed = (await res.json()) as { method: string; url: string; headers: Record<string, string>; body: string }
    expect(echoed.method).toBe('POST')
    expect(echoed.url).toBe(`/projects/${projectA}/plugins/echo/echo?probe=1`)
    expect(echoed.body).toBe('{"hello":1}')
    expect(echoed.headers['x-dfs-plugin-token']).toBe(c.host.acquire(projectA, 'echo')?.token)
    expect(echoed.headers.authorization).toBeUndefined()
    expect(c.host.status(projectA, 'echo')?.state).toBe('running')
    expect(c.host.status(projectB, 'echo')?.state).toBe('stopped')
  })

  it('带上令牌绑定的会话和它正在做的那一轮（插件按它们记下这一轮的改动），助手自己带的不算', async () => {
    const [server] = c.agentTools.serversFor('thr_a', projectA)
    c.agentTools.turnOf = (threadId) => (threadId === 'thr_a' ? 'turn_7' : null)
    const forged = { 'x-dfs-thread-id': 'thr_x', 'x-dfs-turn-id': 'turn_x', 'x-dfs-tool-writes': 'x'.repeat(22) }
    const echoed = (await (await call('echo', { ...(server?.headers ?? {}), ...forged })).json()) as {
      headers: Record<string, string>
    }
    expect(echoed.headers['x-dfs-thread-id']).toBe('thr_a')
    expect(echoed.headers['x-dfs-turn-id']).toBe('turn_7')
    expect(echoed.headers['x-dfs-tool-writes']).toBeUndefined()
    c.agentTools.turnOf = () => null
    const idle = (await (await call('echo', { ...(server?.headers ?? {}), ...forged })).json()) as {
      headers: Record<string, string>
    }
    expect(idle.headers['x-dfs-thread-id']).toBe('thr_a')
    expect(idle.headers['x-dfs-turn-id']).toBeUndefined()
    expect(idle.headers['x-dfs-tool-writes']).toBeUndefined()
  })

  it('带上会话开始时定下的语言，插件照它写给助手的文字；助手自己带的不算', async () => {
    const [en] = c.agentTools.serversFor('thr_en', projectA, 'en')
    const forged = { 'x-dfs-agent-language': 'zh' }
    const echoed = (await (await call('echo', { ...(en?.headers ?? {}), ...forged })).json()) as {
      headers: Record<string, string>
    }
    expect(echoed.headers['x-dfs-agent-language']).toBe('en')
    const [zh] = c.agentTools.serversFor('thr_zh', projectA, 'zh')
    const plain = (await (await call('echo', zh?.headers ?? {})).json()) as { headers: Record<string, string> }
    expect(plain.headers['x-dfs-agent-language']).toBe('zh')
  })

  it('第一次转发时向插件要工具列表，记下工具的中文名；没起名的不记', async () => {
    const [server] = c.agentTools.serversFor('thr_a', projectA)
    expect(c.agentTools.toolTitle('echo/say_hello')).toBeNull()
    await call('echo', server?.headers ?? {})
    await until(() => c.agentTools.toolTitle('echo/say_hello') !== null)
    expect(c.agentTools.toolTitle('echo/say_hello')).toBe('打招呼')
    expect(c.agentTools.toolTitle('echo/plain')).toBeNull()
    expect(c.agentTools.toolTitle('other/say_hello')).toBeNull()
  })

  it('只能用自己项目的插件：令牌绑定的项目决定转发到哪', async () => {
    const [serverB] = c.agentTools.serversFor('thr_b', projectB)
    const res = await call('echo', serverB?.headers ?? {})
    const echoed = (await res.json()) as { url: string }
    expect(echoed.url).toBe(`/projects/${projectB}/plugins/echo/echo?probe=1`)
    expect(c.host.status(projectA, 'echo')?.state).toBe('stopped')
  })

  it('没有令牌、错的令牌、会话 Cookie 都进不来', async () => {
    c.agentTools.serversFor('thr_a', projectA)
    const attempts: Record<string, string>[] = [
      {},
      { authorization: 'Bearer wrong' },
      { authorization: 'Basic abc' },
      { cookie: `${SESSION_COOKIE}=whatever` },
      { 'x-dfs-plugin-token': 'forged' },
    ]
    for (const headers of attempts) {
      const res = await call('echo', headers)
      expect(res.status).toBe(401)
      expect(await res.json()).toEqual({ error: TOOL_TOKEN_REJECTED() })
      expect(res.headers.get('www-authenticate')).toBeNull()
    }
    expect(c.host.status(projectA, 'echo')?.state).toBe('stopped')
  })

  it('不认识的插件 404', async () => {
    const [server] = c.agentTools.serversFor('thr_a', projectA)
    const res = await call('nope', server?.headers ?? {})
    expect(res.status).toBe(404)
  })

  it('插件起不来时 503 并写明原因', async () => {
    const [server] = c.agentTools.serversFor('thr_a', 'prj_01ARYZ6S41TSV4RRFFQ69G5FAV')
    const res = await call('echo', server?.headers ?? {})
    expect(res.status).toBe(503)
    expect(((await res.json()) as { error: string }).error).toMatch(/^插件没有运行/)
  })

  it('转发算插件的活动', async () => {
    const [server] = c.agentTools.serversFor('thr_a', projectA)
    await call('echo', server?.headers ?? {})
    await until(() => c.host.status(projectA, 'echo')?.state === 'running')
    expect(await c.host.sweepIdle()).toBe(0)
  })
})

describe('工具返回里声明建了东西', () => {
  let c: TestConsole
  let projectId: string
  const created = { 'dfs/created': [{ window: 'echo', params: { item: 'i1' } }] }

  beforeEach(async () => {
    c = await startTestConsole({ plugins: [toolPlugin('reply')] })
    makeVideoRepo(c.root, '003_a')
    projectId = addProject(c, '003_a')
  })

  afterEach(async () => {
    await c.close()
  })

  function reply(result: unknown, type = 'application/json') {
    const [server] = c.agentTools.serversFor('thr_a', projectId)
    return fetch(`${c.origin}${AGENT_MCP_PREFIX}echo?type=${encodeURIComponent(type)}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(server?.headers ?? {}) },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, result }),
    })
  }

  function createdEvents() {
    const events: ConsoleEvent[] = []
    c.hub.subscribe((event) => {
      if (event.type === 'created') events.push(event)
    })
    return events
  }

  it('推给页面：哪个项目、哪个会话、哪一轮、开哪些窗口；返回原样交给助手', async () => {
    const events = createdEvents()
    c.agentTools.turnOf = () => 'turn_7'
    const res = await reply({ content: [{ type: 'text', text: 'ok' }], _meta: created })
    expect(((await res.json()) as { result: unknown }).result).toEqual({
      content: [{ type: 'text', text: 'ok' }],
      _meta: created,
    })
    await until(() => events.length === 1)
    expect(events[0]).toEqual({
      type: 'created',
      projectId,
      threadId: 'thr_a',
      turnId: 'turn_7',
      targets: created['dfs/created'],
    })
  })

  it('事件流的返回也认', async () => {
    const events = createdEvents()
    c.agentTools.turnOf = () => 'turn_7'
    const [server] = c.agentTools.serversFor('thr_a', projectId)
    const body = `event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', id: 1, result: { content: [], _meta: created } })}\n\n`
    await (
      await fetch(`${c.origin}${AGENT_MCP_PREFIX}echo?type=text%2Fevent-stream`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(server?.headers ?? {}) },
        body,
      })
    ).text()
    await until(() => events.length === 1)
    expect(events[0]?.type === 'created' && events[0].targets).toEqual(created['dfs/created'])
  })

  it('记下工具的对象，按工具名和参数对上各家报的参数', async () => {
    const [server] = c.agentTools.serversFor('thr_a', projectId)
    const call = (id: number, args: unknown, result: unknown) =>
      fetch(`${c.origin}${AGENT_MCP_PREFIX}echo?type=application%2Fjson`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(server?.headers ?? {}) },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id,
          method: 'tools/call',
          params: { name: 'add', arguments: args },
          result,
        }),
      }).then((res) => res.text())
    c.agentTools.turnOf = () => null
    await call(1, { asset_id: 'ast_1', size: 2 }, { content: [], _meta: { 'dfs/subject': '录音_(0042).wav' } })
    await call(2, { asset_id: 'ast_2' }, { content: [], isError: true, _meta: { 'dfs/subject': 'b.wav' } })
    await until(() => c.agentTools.toolSubject('thr_a', 'echo/add', '{"asset_id":"ast_1","size":2}') !== null)
    expect(c.agentTools.toolSubject('thr_a', 'echo/add', '{\n  "size": "2",\n  "asset_id": "ast_1"\n}')).toBe(
      '录音_(0042).wav',
    )
    expect(c.agentTools.toolSubject('thr_a', 'echo/add', '{"asset_id":"ast_1","size":2,"path":null}')).toBe(
      '录音_(0042).wav',
    )
    expect(c.agentTools.toolSubject('thr_a', 'echo/add', '{"asset_id":"ast_2"}')).toBeNull()
    expect(c.agentTools.toolSubject('thr_b', 'echo/add', '{"asset_id":"ast_1","size":2}')).toBeNull()
    expect(c.agentTools.toolSubject('thr_a', 'echo/other', '{"asset_id":"ast_1","size":2}')).toBeNull()
    expect(c.agentTools.toolSubject('thr_a', 'echo/add', '{"asset_id":"ast_1","size":2,…')).toBeNull()
    c.agentTools.turnOf = () => 'turn_8'
    expect(c.agentTools.toolSubject('thr_a', 'echo/add', '{"asset_id":"ast_1","size":2}')).toBeNull()
  })

  it('不在一轮里、出错的结果、没声明的都不推', async () => {
    const events = createdEvents()
    c.agentTools.turnOf = () => null
    await (await reply({ content: [], _meta: created })).text()
    c.agentTools.turnOf = () => 'turn_7'
    await (await reply({ content: [], isError: true, _meta: created })).text()
    await (await reply({ content: [] })).text()
    await (await reply({ content: [{ type: 'text', text: 'x' }], _meta: { other: 1 } })).text()
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(events).toEqual([])
  })
})

describe('插件经 /host/created 声明不是工具建的东西', () => {
  let c: TestConsole
  let projectId: string

  beforeEach(async () => {
    c = await startTestConsole({ plugins: [echoPlugin()] })
    makeVideoRepo(c.root, '003_a')
    projectId = addProject(c, '003_a')
  })

  afterEach(async () => {
    vi.restoreAllMocks()
    await c.close()
  })

  async function declare(body: unknown) {
    await c.host.ensureStarted(projectId, 'echo')
    const target = c.host.acquire(projectId, 'echo')
    const res = await fetch(`http://127.0.0.1:${target?.port}/projects/${projectId}/plugins/echo/call-created`, {
      method: 'POST',
      headers: { 'x-dfs-plugin-token': target?.token ?? '' },
      body: JSON.stringify(body),
    })
    return { status: res.status, body: (await res.json()) as Record<string, unknown> }
  }

  it('交给这个项目里正在干活的会话，推给页面', async () => {
    const events: ConsoleEvent[] = []
    c.hub.subscribe((event) => events.push(event))
    const creatorOf = vi.spyOn(c.conversations, 'creatorOf').mockReturnValue({ threadId: 'thr_a', turnId: 'turn_3' })
    const targets = [{ window: 'echo', params: { dir: 'hyperframes:intro' } }]
    expect(await declare({ targets })).toEqual({ status: 200, body: { threadId: 'thr_a' } })
    expect(creatorOf).toHaveBeenCalledWith(projectId)
    expect(events.filter((event) => event.type === 'created')).toEqual([
      { type: 'created', projectId, threadId: 'thr_a', turnId: 'turn_3', targets },
    ])
  })

  it('没有在干活的会话时不推', async () => {
    const events: ConsoleEvent[] = []
    c.hub.subscribe((event) => events.push(event))
    vi.spyOn(c.conversations, 'creatorOf').mockReturnValue(null)
    expect(await declare({ targets: [{ window: 'echo' }] })).toEqual({ status: 200, body: { threadId: null } })
    expect(events.filter((event) => event.type === 'created')).toEqual([])
  })

  it('写错的声明 400，没有令牌 401', async () => {
    expect((await declare({ targets: [] })).status).toBe(400)
    expect((await declare({ nope: 1 })).status).toBe(400)
    const res = await fetch(`${c.origin}/host/created`, { method: 'POST', body: '{"targets":[{"window":"echo"}]}' })
    expect(res.status).toBe(401)
  })
})

describe('插件卡片', () => {
  let c: TestConsole
  let projectId: string
  let otherProject: string
  const handOffs: HostHandOff[] = []

  beforeEach(async () => {
    handOffs.length = 0
    c = await startTestConsole({
      plugins: [toolPlugin('reply')],
      hostHandOff: async (input) => {
        if (input.title === '满了') throw new Error('子对话层数满了')
        handOffs.push(input)
        return { threadId: 'thr_child', title: input.title, link: `/t/${input.threadId}?tab=thread&key=thr_child` }
      },
    })
    makeVideoRepo(c.root, '003_a')
    makeVideoRepo(c.root, '004_b')
    projectId = addProject(c, '003_a')
    otherProject = addProject(c, '004_b')
  })

  afterEach(async () => {
    await c.close()
  })

  function thread(project = projectId, title = '设计镜头') {
    const record = c.conversations.store.create({
      projectId: project,
      provider: 'codex',
      model: 'gpt-mini',
      permissionMode: 'supervised',
      traits: { effort: null, fast: false, ultracode: false },
      title,
      providerSessionId: null,
    })
    c.conversations.store.append(record.id, { kind: 'turn', itemId: 't1', turnId: 't1', data: { type: 'started' } })
    return record
  }

  function cards(threadId: string) {
    return c.conversations.store
      .threadItems(threadId)
      .flatMap(({ item, turnId }) => (item.type === 'card' ? [{ ...item, turnId }] : []))
  }

  const card = { window: 'echo', params: { proposals: 'prb_1' }, title: '风格提议 · 深色粒子风' }

  it('工具返回里的卡片记进这一轮，别的插件的窗口不认', async () => {
    const record = thread()
    const [server] = c.agentTools.serversFor(record.id, projectId)
    c.agentTools.turnOf = () => 't1'
    const reply = (meta: unknown) =>
      fetch(`${c.origin}${AGENT_MCP_PREFIX}echo`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(server?.headers ?? {}) },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, result: { content: [], _meta: meta } }),
      }).then((res) => res.text())
    await reply({ 'dfs/card': card })
    await reply({ 'dfs/card': { ...card, window: 'storyboard' } })
    await until(() => cards(record.id).length === 1)
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(cards(record.id)).toEqual([
      { type: 'card', plugin: 'echo', window: 'echo', key: null, params: card.params, title: card.title, turnId: 't1' },
    ])
  })

  async function callHost(path: string, init: { method: string; body?: unknown }) {
    await c.host.ensureStarted(projectId, 'echo')
    const target = c.host.acquire(projectId, 'echo')
    const res = await fetch(
      `http://127.0.0.1:${target?.port}/projects/${projectId}/plugins/echo/call-host?path=${encodeURIComponent(path)}`,
      {
        method: init.method,
        headers: { 'x-dfs-plugin-token': target?.token ?? '' },
        ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
      },
    )
    return { status: res.status, body: (await res.json()) as Record<string, unknown> }
  }

  it('/host/cards 放进会话最近的一轮；会话不在、别的项目的、别的插件的窗口不收', async () => {
    const record = thread()
    const added = await callHost('/host/cards', { method: 'POST', body: { threadId: record.id, card } })
    expect(added.status).toBe(200)
    expect(cards(record.id)).toEqual([expect.objectContaining({ plugin: 'echo', title: card.title, turnId: 't1' })])
    expect((await callHost('/host/cards', { method: 'POST', body: { threadId: 'thr_none', card } })).status).toBe(404)
    const other = thread(otherProject)
    expect((await callHost('/host/cards', { method: 'POST', body: { threadId: other.id, card } })).status).toBe(403)
    const foreign = { threadId: record.id, card: { ...card, window: 'storyboard' } }
    expect((await callHost('/host/cards', { method: 'POST', body: foreign })).status).toBe(403)
    expect((await callHost('/host/cards', { method: 'POST', body: { threadId: record.id } })).status).toBe(400)
  })

  it('/host/hand-offs 在这个会话下开子会话，带上场合；别的项目的会话不收，开不了写原因', async () => {
    const record = thread()
    const body = { threadId: record.id, title: '整理效果 · 卡片', text: '交接', audience: 'effect-curation' }
    const opened = await callHost('/host/hand-offs', { method: 'POST', body })
    expect(opened).toEqual({
      status: 200,
      body: { threadId: 'thr_child', title: '整理效果 · 卡片', link: `/t/${record.id}?tab=thread&key=thr_child` },
    })
    expect(handOffs).toEqual([body])
    const other = { ...body, threadId: thread(otherProject).id }
    expect((await callHost('/host/hand-offs', { method: 'POST', body: other })).status).toBe(403)
    expect((await callHost('/host/hand-offs', { method: 'POST', body: { threadId: record.id } })).status).toBe(400)
    const full = await callHost('/host/hand-offs', { method: 'POST', body: { ...body, title: '满了' } })
    expect(full).toEqual({ status: 409, body: { error: '子对话层数满了' } })
  })

  it('还没开始的会话放不了卡片', async () => {
    const record = c.conversations.store.create({
      projectId,
      provider: 'codex',
      model: 'gpt-mini',
      permissionMode: 'supervised',
      traits: { effort: null, fast: false, ultracode: false },
      title: '空的',
      providerSessionId: null,
    })
    expect((await callHost('/host/cards', { method: 'POST', body: { threadId: record.id, card } })).status).toBe(409)
  })

  it('/host/threads/<ID> 给标题、项目、父会话、助手是不是还在做和工作树；只给自己项目的', async () => {
    const record = thread(projectId, '复盘')
    expect(await callHost(`/host/threads/${record.id}`, { method: 'GET' })).toEqual({
      status: 200,
      body: { id: record.id, projectId, title: '复盘', parentId: null, state: 'idle', worktree: null },
    })
    const climbing = c.conversations.store.create({
      projectId,
      provider: 'codex',
      model: 'gpt-mini',
      permissionMode: 'supervised',
      traits: { effort: null, fast: false, ultracode: false },
      title: '爬坡 · 第 1 轮',
      providerSessionId: null,
      worktree: {
        owner: 'clb_1',
        branch: 'climb/1',
        root: '/r',
        dir: '/r/.worktrees/climb-1',
        base: 'main',
        from: 'abc',
      },
    })
    expect((await callHost(`/host/threads/${climbing.id}`, { method: 'GET' })).body).toMatchObject({
      worktree: '/r/.worktrees/climb-1',
    })
    expect((await callHost('/host/threads/thr_none', { method: 'GET' })).status).toBe(404)
    expect((await callHost(`/host/threads/${thread(otherProject).id}`, { method: 'GET' })).status).toBe(403)
  })

  it('只认会话所在项目里 Codex 原生生图的结果', async () => {
    const [native, elsewhere, grabbed] = ['a', 'b', 'c'].map((letter) => letter.repeat(64)) as [string, string, string]
    const record = thread(projectId)
    const add = (to: string, name: string, hash: string) =>
      c.conversations.store.append(to, {
        kind: 'item',
        itemId: hash,
        turnId: 'turn_1',
        data: {
          type: 'tool',
          name,
          input: native,
          output: '',
          status: 'completed',
          images: [{ hash, mimeType: 'image/png', caption: null }],
        },
      })
    add(thread(projectId).id, CODEX_IMAGE_TOOL, native)
    add(thread(otherProject).id, CODEX_IMAGE_TOOL, elsewhere)
    add(record.id, 'editor/grab_frames', grabbed)
    const ask = (id: string, hash: string) =>
      callHost(`/host/threads/${id}/generated-images/${hash}`, { method: 'GET' })
    expect(await ask(record.id, native)).toEqual({ status: 200, body: { generated: true } })
    for (const hash of [elsewhere, grabbed])
      expect(await ask(record.id, hash)).toEqual({ status: 200, body: { generated: false } })
    expect((await ask(thread(otherProject).id, elsewhere)).status).toBe(403)
    expect((await ask(record.id, 'x')).status).toBe(404)
  })
})

describe('工具的中文名', () => {
  it('取 title，没有就取 annotations.title，空的和格式不对的跳过', () => {
    const titles = toolTitles({
      result: {
        tools: [
          { name: 'find_assets', title: '找素材' },
          { name: 'get_asset', annotations: { title: '看素材的信息' } },
          { name: 'blank', title: '  ' },
          { title: '没名字' },
        ],
      },
    })
    expect([...titles]).toEqual([
      ['find_assets', '找素材'],
      ['get_asset', '看素材的信息'],
    ])
    expect(toolTitles({ error: { code: -1 } }).size).toBe(0)
    expect(toolTitles(null).size).toBe(0)
  })
})

describe('工具列表按会话的场合过滤', () => {
  let c: TestConsole
  let projectId: string
  const tools = [
    { name: 'plain' },
    { name: 'climb_only', _meta: { 'dfs/audience': 'climb' } },
    { name: 'curation_only', _meta: { 'dfs/audience': 'curation' } },
  ]

  beforeEach(async () => {
    c = await startTestConsole({ plugins: [toolPlugin('reply')] })
    makeVideoRepo(c.root, '003_a')
    projectId = addProject(c, '003_a')
  })

  afterEach(async () => {
    await c.close()
  })

  async function listed(threadId: string, method = 'tools/list') {
    const [server] = c.agentTools.serversFor(threadId, projectId)
    const res = await fetch(`${c.origin}${AGENT_MCP_PREFIX}echo`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(server?.headers ?? {}) },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, result: { tools } }),
    })
    const text = await res.text()
    if (method === 'tools/list') expect(res.headers.get('content-length')).toBe(String(Buffer.byteLength(text)))
    return (JSON.parse(text) as { result: { tools: { name: string }[] } }).result.tools.map((tool) => tool.name)
  }

  it('没标场合的每个会话都列，标了的只给那个场合的会话', async () => {
    c.agentTools.audiencesOf = (threadId) =>
      new Set(threadId === 'thr_climb' ? ['climb'] : threadId === 'thr_cur' ? ['curation'] : [])
    expect(await listed('thr_plain')).toEqual(['plain'])
    expect(await listed('thr_climb')).toEqual(['plain', 'climb_only'])
    expect(await listed('thr_cur')).toEqual(['plain', 'curation_only'])
  })

  it('别的请求原样转发', async () => {
    c.agentTools.audiencesOf = () => new Set()
    expect(await listed('thr_plain', 'tools/call')).toEqual(['plain', 'climb_only', 'curation_only'])
  })
})

describe('发送素材卡片前查会话拿得到的工具（0203）', () => {
  function tools(state: 'running' | 'failed' | 'throw') {
    const host = {
      plugins: [{ manifest: { id: 'assets', mcp: 'mcp', scope: 'global' } }],
      ensureStarted: async () => {
        if (state === 'throw') throw new Error('端口被占')
        return { state, reason: state === 'failed' ? '起不来' : null }
      },
      acquire: () => (state === 'running' ? { port: 1, token: 't' } : undefined),
    }
    return new AgentTools({
      origin: 'http://127.0.0.1:9',
      host: host as never,
      fetchTools: async () => ({
        result: {
          tools: [
            { name: 'get_asset', annotations: { readOnlyHint: true } },
            { name: 'save_climb_round', annotations: { readOnlyHint: false }, _meta: { 'dfs/audience': 'climb' } },
          ],
        },
      }),
    })
  }

  it('按会话的场合列出工具名，没装的插件写明', async () => {
    const lists = await tools('running').toolsFor('thr_a', 'prj_a', ['assets', 'editor'])
    expect(lists.get('assets')).toEqual({ ok: true, tools: new Set(['get_asset']), writers: new Set() })
    expect(lists.get('editor')).toMatchObject({ ok: false })
    const climb = tools('running')
    climb.audiencesOf = () => new Set(['climb'])
    const allowed = await climb.toolsFor('thr_a', 'prj_a', ['assets'])
    expect(allowed.get('assets')).toMatchObject({ ok: true, writers: new Set(['save_climb_round']) })
  })

  it('插件起不来时写原因', async () => {
    expect((await tools('failed').toolsFor('thr_a', 'prj_a', ['assets'])).get('assets')).toMatchObject({
      ok: false,
      error: expect.stringContaining('起不来'),
    })
    expect((await tools('throw').toolsFor('thr_a', 'prj_a', ['assets'])).get('assets')).toMatchObject({
      ok: false,
      error: expect.stringContaining('端口被占'),
    })
  })

  it('不在要拉起的里面、又没在跑的插件不去拉起，也不写', async () => {
    const lists = await tools('failed').toolsFor('thr_a', 'prj_a', ['assets'], new Set())
    expect(lists.has('assets')).toBe(false)
  })

  it('插件对列工具回了错，也记下这个会话缺了它的工具', async () => {
    const c = await startTestConsole({ plugins: [toolPlugin('no-such-path')] })
    try {
      makeVideoRepo(c.root, '003_a')
      const projectId = addProject(c, '003_a')
      const [server] = c.agentTools.serversFor('thr_a', projectId)
      const res = await fetch(`${c.origin}${AGENT_MCP_PREFIX}echo`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(server?.headers ?? {}) },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
      })
      await res.body?.cancel()
      expect(res.status).toBeGreaterThanOrEqual(400)
      expect(c.agentTools.listFailed('thr_a', 'echo')).toBe(true)
    } finally {
      await c.close()
    }
  })

  it('助手连插件工具时插件起不来，记下这个会话缺了它的工具；再列成功就消掉', async () => {
    const c = await startTestConsole({ plugins: [toolPlugin('reply')] })
    try {
      makeVideoRepo(c.root, '003_a')
      const projectId = addProject(c, '003_a')
      const [server] = c.agentTools.serversFor('thr_a', projectId)
      const list = () =>
        fetch(`${c.origin}${AGENT_MCP_PREFIX}echo`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', ...(server?.headers ?? {}) },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', result: { tools: [] } }),
        })
      const ensure = c.host.ensureStarted.bind(c.host)
      c.host.ensureStarted = async () => {
        throw new Error('坏了')
      }
      expect((await list()).status).toBe(503)
      expect(c.agentTools.listFailed('thr_a', 'echo')).toBe(true)
      c.host.ensureStarted = ensure
      expect((await list()).status).toBe(200)
      expect(c.agentTools.listFailed('thr_a', 'echo')).toBe(false)
    } finally {
      await c.close()
    }
  })
})
