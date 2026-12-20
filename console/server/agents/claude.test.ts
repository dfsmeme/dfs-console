import { chmodSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { CanUseTool, Options, Query, SDKMessage, SDKUserMessage } from '@anthropic-ai/claude-agent-sdk'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ApprovalRequest, ThreadItem } from '../../shared/api.ts'
import { CLAUDE_SUBSCRIPTION } from '../../shared/edition.ts'
import { tempDir, until, writeText } from '../testing.ts'
import {
  CLAUDE_MCP_TOOL_TIMEOUT_MS,
  CLAUDE_REOPEN_NOTICE,
  ClaudeProvider,
  claudeAccount,
  claudeAuthMismatch,
  claudeAuthProblem,
  claudeInstallHint,
  claudeLaunchOptions,
  claudeLoginHint,
  claudeMcpOptions,
  claudeReleaseAuthHint,
  claudeTraitFlags,
  claudeTraitOptions,
  withReadDirs,
} from './claude.ts'
import { canonicalClaudeModel, claudeModelOption } from './claude-models.ts'
import { buildSessionConfig, type ClaudeAuth, type ClaudeConfig, defaultSessionConfig } from './session-config.ts'
import type { AgentSink, ApprovalAnswer, SessionContext, TurnOutcome } from './types.ts'

const fixture = JSON.parse(
  readFileSync(new URL('../test-fixtures/agents/claude-turn.json', import.meta.url), 'utf8'),
) as SDKMessage[]

interface FakeQuery {
  options: Options
  prompts: SDKUserMessage[]
  push: (message: SDKMessage) => void
  end: () => void
  interrupts: number
  closed: boolean
  modes: string[]
  models: string[]
  flagSettings: Record<string, unknown>[]
}

const PROBED_MODELS = [{ value: 'haiku', displayName: 'Haiku', description: '快' }]

const TEST_AUTH: ClaudeAuth = CLAUDE_SUBSCRIPTION ? { mode: 'login', missing: [] } : { mode: 'apiKey', missing: [] }
const TEST_ACCOUNT = CLAUDE_SUBSCRIPTION
  ? { tokenSource: 'none' }
  : { tokenSource: 'none', apiKeySource: 'ANTHROPIC_API_KEY' }
const LOGIN_HINT = 'Claude Code 未登录：在终端中执行 claude auth login，登录后点"重新检查"'

function fakeRunQuery(models: Record<string, unknown>[] = PROBED_MODELS, account: object = TEST_ACCOUNT) {
  const queries: FakeQuery[] = []
  const runQuery = (params: { prompt: string | AsyncIterable<SDKUserMessage>; options?: Options }) => {
    const queue: SDKMessage[] = []
    const waiters: ((result: IteratorResult<SDKMessage>) => void)[] = []
    let ended = false
    const fake: FakeQuery = {
      options: params.options ?? {},
      prompts: [],
      push: (message) => {
        const waiter = waiters.shift()
        if (waiter) waiter({ value: message, done: false })
        else queue.push(message)
      },
      end: () => {
        ended = true
        for (const waiter of waiters.splice(0)) waiter({ value: undefined, done: true })
      },
      interrupts: 0,
      closed: false,
      modes: [],
      models: [],
      flagSettings: [],
    }
    queries.push(fake)
    if (typeof params.prompt !== 'string') {
      void (async () => {
        for await (const prompt of params.prompt as AsyncIterable<SDKUserMessage>) fake.prompts.push(prompt)
      })()
    }
    const query = {
      next: () => {
        const message = queue.shift()
        if (message) return Promise.resolve({ value: message, done: false })
        if (ended) return Promise.resolve({ value: undefined, done: true })
        return new Promise((resolve) => waiters.push(resolve))
      },
      return: () => Promise.resolve({ value: undefined, done: true }),
      throw: () => Promise.resolve({ value: undefined, done: true }),
      [Symbol.asyncIterator]() {
        throw new Error('要遍历 Query 本身，不能取它底下的生成器')
      },
      interrupt: async () => {
        fake.interrupts++
      },
      close: () => {
        fake.closed = true
        fake.end()
      },
      setPermissionMode: async (mode: string) => {
        fake.modes.push(mode)
      },
      setModel: async (model: string) => {
        fake.models.push(model)
      },
      applyFlagSettings: async (settings: Record<string, unknown>) => {
        fake.flagSettings.push(settings)
      },
      initializationResult: async () => ({ models, account }),
    }
    return query as unknown as Query
  }
  return { queries, runQuery }
}

function recordingSink(
  answer: (request: ApprovalRequest) => ApprovalAnswer = () => ({ decision: 'accept', feedback: null }),
) {
  const items = new Map<string, ThreadItem>()
  const approvals: ApprovalRequest[] = []
  const outcomes: TurnOutcome[] = []
  const sessions: string[] = []
  const sink: AgentSink = {
    item: (itemId, item) => items.set(itemId, item),
    approval: async (_itemId, request) => {
      approvals.push(request)
      return answer(request)
    },
    image: () => null,
    providerSession: (id) => sessions.push(id),
    turnEnded: (outcome) => outcomes.push(outcome),
  }
  return { sink, items, approvals, outcomes, sessions }
}

let bin: ReturnType<typeof tempDir>

beforeEach(() => {
  bin = tempDir('dfs-console-bin-')
  writeText(join(bin.dir, 'claude'), '#!/bin/sh\necho "2.1.326 (Claude Code)"\n')
  chmodSync(join(bin.dir, 'claude'), 0o755)
})

afterEach(() => bin.remove())

function provider(
  runQuery: ReturnType<typeof fakeRunQuery>['runQuery'],
  env: Record<string, string> = {},
  auth: ClaudeAuth = TEST_AUTH,
) {
  const merged = {
    PATH: bin.dir,
    CLAUDECODE: '1',
    CLAUDE_CODE_SESSION_ID: 'outer',
    DFS_CONSOLE_ROOT: '/x',
    HOME: '/home/u',
    ...env,
  }
  return new ClaudeProvider({
    env: merged,
    runQuery,
    config: () => ({ ...defaultSessionConfig('claude', merged), autoCompactWindow: null, auth }),
  })
}

function withPrompt(messages: SDKMessage[], uuid: string) {
  return messages.map((message) =>
    message.type === 'result' ? { ...message, user_message_uuid: uuid, user_message_uuids: [uuid] } : message,
  )
}

function claudeContext(sink: AgentSink): SessionContext {
  return {
    threadId: 'thr',
    cwd: '/work/video',
    providerSessionId: 'abc',
    resume: false,
    model: 'haiku',
    permissionMode: 'supervised',
    mcpServers: [],
    sink,
  }
}

describe('Claude 会话', () => {
  it('第一轮传我们分配的 sessionId，按选项启动本机的 claude，环境变量去掉外层会话', async () => {
    const fake = fakeRunQuery()
    const recorded = recordingSink()
    const session = provider(fake.runQuery).open({
      ...claudeContext(recorded.sink),
      providerSessionId: 'f0f0f0f0-0000-4000-8000-000000000000',
      permissionMode: 'auto-accept-edits',
    })
    await session.startTurn({
      turnId: 'turn_1',
      text: '把标注改小',
      model: 'haiku',
      permissionMode: 'auto-accept-edits',
    })
    const [query] = fake.queries
    expect(query.options).toMatchObject({
      cwd: '/work/video',
      model: 'haiku',
      permissionMode: 'acceptEdits',
      pathToClaudeCodeExecutable: join(bin.dir, 'claude'),
      settingSources: ['user', 'project', 'local'],
      includePartialMessages: true,
      systemPrompt: { type: 'preset', preset: 'claude_code' },
      sessionId: 'f0f0f0f0-0000-4000-8000-000000000000',
    })
    expect(query.options.resume).toBeUndefined()
    expect(query.options.env).toMatchObject({ HOME: '/home/u', CLAUDE_AGENT_SDK_CLIENT_APP: 'dfs-console/0.0.0' })
    expect(query.options.env).not.toHaveProperty('CLAUDECODE')
    expect(query.options.env).not.toHaveProperty('CLAUDE_CODE_SESSION_ID')
    expect(query.options.env).not.toHaveProperty('DFS_CONSOLE_ROOT')
    await until(() => query.prompts.length === 1)
    expect(query.prompts[0].message).toEqual({ role: 'user', content: '把标注改小' })
    for (const message of withPrompt(fixture, query.prompts[0].uuid as string)) query.push(message)
    await until(() => recorded.outcomes.length === 1)
    expect(recorded.outcomes).toEqual([{ status: 'completed' }])
    expect([...recorded.items.values()].some((item) => item.type === 'file_change')).toBe(true)
  })

  it('首轮跳过建议，迟到的旧流建议不串轮，同一条流只接本会话的一条', async () => {
    const fake = fakeRunQuery()
    const recorded = recordingSink()
    const agent = provider(fake.runQuery)
    const invalidated: string[] = []
    recorded.sink.predictionInvalidated = (id) => invalidated.push(id)
    const session = agent.open(claudeContext(recorded.sink))
    const turn = {
      text: '改口播',
      model: 'haiku',
      permissionMode: 'supervised',
      promptSuggestions: true,
    } as const
    const finish = async (turnId: string) => {
      const count = recorded.outcomes.length
      await session.startTurn({ ...turn, turnId })
      const query = fake.queries[fake.queries.length - 1]
      await until(() => query.prompts.length > 0)
      offer(query, '太早')
      query.push({
        type: 'result',
        subtype: 'success',
        is_error: false,
        session_id: 'abc',
        user_message_uuid: query.prompts.at(-1)?.uuid,
      } as SDKMessage)
      await until(() => recorded.outcomes.length > count)
      return query
    }
    const offer = (query: FakeQuery, suggestion: string, session_id = 'abc') =>
      query.push({ type: 'prompt_suggestion', suggestion, session_id, uuid: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' })
    const first = await finish('first')
    expect(await session.predict?.('first', () => true)).toBeNull()
    const second = await finish('second')
    offer(first, '首轮迟到')
    offer(second, '别的会话', 'xyz')
    offer(second, '拆成三个分镜')
    offer(second, '重复')
    expect(await session.predict?.('second', () => true)).toBe('拆成三个分镜')
    expect(first.options.promptSuggestions).toBe(false)
    expect(second.options).toMatchObject({ promptSuggestions: true, resume: 'abc' })
    expect(await finish('third')).toBe(second)
    expect(await session.predict?.('second', () => true)).toBeNull()
    const fourth = await finish('fourth')
    offer(second, '第三轮迟到')
    offer(fourth, '补充镜头')
    expect(await session.predict?.('fourth', () => true)).toBe('补充镜头')
    const config = agent.config()
    agent.config = () => ({ ...config, fingerprint: 'changed' })
    expect(await session.predict?.('fourth', () => true)).toBeNull()
    agent.invalidate()
    agent.config = () => config
    expect(await session.predict?.('fourth', () => true)).toBeNull()
    expect(invalidated.at(-1)).toBe('fourth')
    await session.close()
  })

  it('工作台的说明（视图链接怎么写）追加在 Claude Code 的系统提示后面', async () => {
    const fake = fakeRunQuery()
    const session = provider(fake.runQuery).open({
      ...claudeContext(recordingSink().sink),
      providerSessionId: 'f0f0f0f0-0000-4000-8000-000000000000',
      instructions: '关于回复里的链接：这个对话是 /t/thr。',
    })
    await session.startTurn({ turnId: 'turn_1', text: '给个链接', model: 'haiku', permissionMode: 'supervised' })
    const [query] = fake.queries
    expect(query.options.systemPrompt).toEqual({
      type: 'preset',
      preset: 'claude_code',
      append: '关于回复里的链接：这个对话是 /t/thr。',
    })
    await session.close()
  })

  it('工作台的 skill 目录用 SDK 的 plugins 挂上，只随这个会话', async () => {
    const fake = fakeRunQuery()
    const session = provider(fake.runQuery).open({
      ...claudeContext(recordingSink().sink),
      providerSessionId: 'f0f0f0f0-0000-4000-8000-000000000000',
      skills: { pluginDir: '/data/agent-skills/abc', skillsRoot: '/data/agent-skills/abc/skills', skills: [] },
    })
    await session.startTurn({ turnId: 'turn_1', text: '设计', model: 'haiku', permissionMode: 'supervised' })
    expect(fake.queries[0].options.plugins).toEqual([{ type: 'local', path: '/data/agent-skills/abc' }])
    expect(fake.queries[0].options.settingSources).toEqual(['user', 'project', 'local'])
    await session.close()
  })

  it('服务重启后用 resume 续上同一个会话', async () => {
    const fake = fakeRunQuery()
    const session = provider(fake.runQuery).open({ ...claudeContext(recordingSink().sink), resume: true })
    await session.startTurn({ turnId: 'turn_2', text: '继续', model: 'haiku', permissionMode: 'supervised' })
    expect(fake.queries[0].options).toMatchObject({ resume: 'abc', permissionMode: 'default' })
    expect(fake.queries[0].options.sessionId).toBeUndefined()
  })

  it('canUseTool 记一条等批准，拒绝时把用户的话带给 Claude', async () => {
    const fake = fakeRunQuery()
    const recorded = recordingSink(() => ({ decision: 'decline', feedback: '先备份再删' }))
    const session = provider(fake.runQuery).open(claudeContext(recorded.sink))
    await session.startTurn({ turnId: 'turn_1', text: '清理', model: 'haiku', permissionMode: 'supervised' })
    const canUseTool = fake.queries[0].options.canUseTool as CanUseTool
    const result = await canUseTool(
      'Bash',
      { command: 'rm -rf out', description: '删掉输出' },
      { signal: new AbortController().signal, toolUseID: 'toolu_1', requestId: 'r1' },
    )
    expect(recorded.approvals).toEqual([{ kind: 'command', command: 'rm -rf out', cwd: null, reason: '删掉输出' }])
    expect(result).toEqual({
      behavior: 'deny',
      message: 'The user declined this tool call and said:\n先备份再删',
      toolUseID: 'toolu_1',
    })
    expect(recorded.items.get('toolu_1')).toMatchObject({ type: 'command', command: 'rm -rf out' })
  })

  it('取消批准等于拒绝并中断，这一轮记成被停止而不是出错', async () => {
    const fake = fakeRunQuery()
    const recorded = recordingSink(() => ({ decision: 'cancel', feedback: null }))
    const session = provider(fake.runQuery).open(claudeContext(recorded.sink))
    await session.startTurn({ turnId: 'turn_1', text: '删文件', model: 'haiku', permissionMode: 'supervised' })
    const [query] = fake.queries
    await until(() => query.prompts.length === 1)
    const canUseTool = query.options.canUseTool as CanUseTool
    const result = await canUseTool(
      'Bash',
      { command: 'rm notes.txt' },
      { signal: new AbortController().signal, toolUseID: 'toolu_2', requestId: 'r2' },
    )
    expect(result).toMatchObject({ behavior: 'deny', interrupt: true })
    query.push({
      type: 'result',
      subtype: 'error_during_execution',
      is_error: true,
      errors: ['[ede_diagnostic] result_type=user'],
      user_message_uuid: query.prompts[0].uuid,
    } as unknown as SDKMessage)
    await until(() => recorded.outcomes.length === 1)
    expect(recorded.outcomes).toEqual([{ status: 'interrupted', reason: null }])
    expect(recorded.items.get('toolu_2')).toMatchObject({ type: 'command' })
  })

  it('停止：interrupt 之后这一轮记成被停止', async () => {
    const fake = fakeRunQuery()
    const recorded = recordingSink()
    const session = provider(fake.runQuery).open(claudeContext(recorded.sink))
    await session.startTurn({ turnId: 'turn_1', text: '长任务', model: 'haiku', permissionMode: 'supervised' })
    const [query] = fake.queries
    await until(() => query.prompts.length === 1)
    const stopping = session.stop()
    await until(() => query.interrupts === 1)
    query.push({
      type: 'result',
      subtype: 'error_during_execution',
      is_error: true,
      errors: [],
      user_message_uuid: query.prompts[0].uuid,
    } as unknown as SDKMessage)
    await stopping
    expect(recorded.outcomes).toEqual([{ status: 'interrupted', reason: null }])
    expect(query.closed).toBe(false)
  })

  it('会话中途改权限模式和模型，立即生效；被设置禁用时降一档并在会话里说明', async () => {
    const fake = fakeRunQuery()
    const recorded = recordingSink()
    const session = provider(fake.runQuery).open(claudeContext(recorded.sink))
    await session.startTurn({ turnId: 'turn_1', text: '开始', model: 'haiku', permissionMode: 'supervised' })
    const [query] = fake.queries
    await session.setPermissionMode('auto-accept-edits')
    await session.setModel('sonnet')
    expect(query.modes).toEqual(['acceptEdits'])
    expect(query.models).toEqual(['sonnet'])
    query.push({ type: 'system', subtype: 'init', permissionMode: 'default' } as unknown as SDKMessage)
    await until(() => [...recorded.items.values()].some((item) => item.type === 'notice'))
    const notice = [...recorded.items.values()].find((item) => item.type === 'notice')
    expect(notice).toMatchObject({ text: expect.stringContaining('自动接受文件修改') })
  })

  it('claude 进程退出时这一轮记成失败，下一轮用 resume 重开', async () => {
    const fake = fakeRunQuery()
    const recorded = recordingSink()
    const session = provider(fake.runQuery).open(claudeContext(recorded.sink))
    await session.startTurn({ turnId: 'turn_1', text: '开始', model: 'haiku', permissionMode: 'supervised' })
    fake.queries[0].end()
    await until(() => recorded.outcomes.length === 1)
    expect(recorded.outcomes[0].status).toBe('failed')
    await session.startTurn({ turnId: 'turn_2', text: '再来', model: 'haiku', permissionMode: 'supervised' })
    expect(fake.queries[1].options).toMatchObject({ resume: 'abc' })
  })
})

describe.runIf(CLAUDE_SUBSCRIPTION)('Claude 安装和登录状态（自用版）', () => {
  it('没装：写明怎么装、怎么登录', async () => {
    const status = await new ClaudeProvider({
      env: { PATH: '/nonexistent' },
      runQuery: fakeRunQuery().runQuery,
    }).status()
    expect(status).toMatchObject({ installed: false, loggedIn: false })
    expect(status.problem).toContain('claude auth login')
  })

  it('装了没登录：从初始化结果判断，模型列表照样给出，探测的 query 不落盘、不跑钩子', async () => {
    const fake = fakeRunQuery()
    const status = await provider(fake.runQuery).status()
    expect(status).toMatchObject({
      installed: true,
      version: '2.1.326',
      loggedIn: false,
      models: [{ id: 'haiku', name: 'Haiku', description: '快' }],
      defaultModel: 'haiku',
      problem: LOGIN_HINT,
    })
    expect(fake.queries[0].options).toMatchObject({
      persistSession: false,
      settings: { disableAllHooks: true },
      allowedTools: [],
      mcpServers: {},
      strictMcpConfig: true,
    })
    expect(fake.queries[0].closed).toBe(true)
  })
})

describe('Claude 用插件的工具（MCP）', () => {
  const editor = {
    name: 'editor',
    url: 'http://127.0.0.1:9010/agent/mcp/editor',
    headers: { Authorization: 'Bearer t0ken' },
  }

  function openWithTools(fake: ReturnType<typeof fakeRunQuery>, recorded: ReturnType<typeof recordingSink>) {
    return provider(fake.runQuery).open({ ...claudeContext(recorded.sink), mcpServers: [editor] })
  }

  it('把插件配成 http 的 MCP 服务器，服务名是插件 ID，工具预先放行', async () => {
    const fake = fakeRunQuery()
    await openWithTools(fake, recordingSink()).startTurn({
      turnId: 'turn_1',
      text: '截几帧',
      model: 'haiku',
      permissionMode: 'supervised',
    })
    const { options } = fake.queries[0]
    expect(options.mcpServers).toEqual({
      editor: {
        type: 'http',
        url: editor.url,
        headers: editor.headers,
        timeout: CLAUDE_MCP_TOOL_TIMEOUT_MS,
        alwaysLoad: true,
      },
    })
    expect(options.allowedTools).toEqual(['mcp__editor__*'])
    expect(options.disallowedTools).toBeUndefined()
  })

  it('没有插件工具时不配 MCP', () => {
    expect(claudeMcpOptions([])).toEqual({})
  })

  it('截帧工具不弹批准，别的工具照常问', async () => {
    const fake = fakeRunQuery()
    const recorded = recordingSink()
    await openWithTools(fake, recorded).startTurn({
      turnId: 'turn_1',
      text: '截几帧',
      model: 'haiku',
      permissionMode: 'supervised',
    })
    const canUseTool = fake.queries[0].options.canUseTool as CanUseTool
    const input = { composition: 'Main', frames: [0, 90] }
    const allowed = await canUseTool('mcp__editor__grab_frames', input, {
      signal: new AbortController().signal,
      toolUseID: 'toolu_mcp',
      requestId: 'r1',
    })
    expect(allowed).toEqual({ behavior: 'allow', updatedInput: input, toolUseID: 'toolu_mcp' })
    expect(recorded.approvals).toEqual([])
    expect(recorded.items.get('toolu_mcp')).toMatchObject({ type: 'tool', name: 'editor/grab_frames' })
    await canUseTool(
      'mcp__other__delete',
      {},
      {
        signal: new AbortController().signal,
        toolUseID: 'toolu_other',
        requestId: 'r2',
      },
    )
    expect(recorded.approvals).toHaveLength(1)
  })
})

describe('Claude 插话', () => {
  function openSession(fake: ReturnType<typeof fakeRunQuery>, recorded = recordingSink()) {
    const session = provider(fake.runQuery).open({ ...claudeContext(recorded.sink), permissionMode: 'auto' })
    return { session, recorded }
  }

  const image = { mimeType: 'image/jpeg', data: 'AAAA', path: '/data/media/x.jpg' }

  it('推一条 priority next 的用户消息；Claude 开始处理它（command_lifecycle started）就算送到', async () => {
    const fake = fakeRunQuery()
    const { session, recorded } = openSession(fake)
    await session.startTurn({ turnId: 'turn_1', text: '改字幕', model: 'haiku', permissionMode: 'auto' })
    const [query] = fake.queries
    await until(() => query.prompts.length === 1)
    const outcome = session.steer({ steerId: 'steer_1', text: '顺便改小一点', images: [image] })
    await until(() => query.prompts.length === 2)
    const steer = query.prompts[1]
    expect(steer).toMatchObject({
      type: 'user',
      priority: 'next',
      message: {
        role: 'user',
        content: [
          { type: 'text', text: '顺便改小一点' },
          { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'AAAA' } },
        ],
      },
    })
    expect(steer.uuid).not.toBe(query.prompts[0].uuid)
    query.push({ type: 'command_lifecycle', command_uuid: steer.uuid, state: 'queued' } as unknown as SDKMessage)
    query.push({ type: 'command_lifecycle', command_uuid: steer.uuid, state: 'started' } as unknown as SDKMessage)
    expect(await outcome).toBe('delivered')
    for (const message of fixture) {
      query.push(
        message.type === 'result'
          ? {
              ...message,
              user_message_uuid: steer.uuid,
              user_message_uuids: [query.prompts[0].uuid as string, steer.uuid as string],
            }
          : message,
      )
    }
    await until(() => recorded.outcomes.length === 1)
    expect(recorded.outcomes).toEqual([{ status: 'completed' }])
  })

  it('这一轮的 result 里带了插话的 uuid 也算送到', async () => {
    const fake = fakeRunQuery()
    const { session, recorded } = openSession(fake)
    await session.startTurn({ turnId: 'turn_1', text: '改字幕', model: 'haiku', permissionMode: 'auto' })
    const [query] = fake.queries
    const outcome = session.steer({ steerId: 'steer_1', text: '顺便改小', images: [] })
    await until(() => query.prompts.length === 2)
    const [first, steer] = query.prompts
    for (const message of fixture) {
      query.push(
        message.type === 'result'
          ? {
              ...message,
              user_message_uuid: steer.uuid,
              user_message_uuids: [first.uuid as string, steer.uuid as string],
            }
          : message,
      )
    }
    expect(await outcome).toBe('delivered')
    await until(() => recorded.outcomes.length === 1)
  })

  it('这一轮结束时还没读到：算没送到；Claude 随后自己跑的那一轮由下一次开始认领，不再推消息', async () => {
    const fake = fakeRunQuery()
    const { session, recorded } = openSession(fake)
    await session.startTurn({ turnId: 'turn_1', text: '只回 ok', model: 'haiku', permissionMode: 'auto' })
    const [query] = fake.queries
    await until(() => query.prompts.length === 1)
    const outcome = session.steer({ steerId: 'steer_1', text: '说 BANANA', images: [] })
    await until(() => query.prompts.length === 2)
    const [first, steer] = query.prompts
    for (const message of withPrompt(fixture, first.uuid as string)) query.push(message)
    expect(await outcome).toBe('missed')
    expect(recorded.outcomes).toEqual([{ status: 'completed' }])
    query.push({ type: 'command_lifecycle', command_uuid: steer.uuid, state: 'started' } as unknown as SDKMessage)
    for (const message of withPrompt(fixture, steer.uuid as string)) query.push(message)
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(recorded.outcomes).toHaveLength(1)
    recorded.items.clear()
    await session.startTurn({
      turnId: 'turn_2',
      text: '说 BANANA',
      steerId: 'steer_1',
      model: 'haiku',
      permissionMode: 'auto',
    })
    await until(() => recorded.outcomes.length === 2)
    expect(query.prompts).toHaveLength(2)
    expect(recorded.outcomes[1]).toEqual({ status: 'completed' })
    expect([...recorded.items.values()].some((item) => item.type === 'file_change')).toBe(true)
  })

  it('没有进行中的一轮时直接算没送到', async () => {
    const fake = fakeRunQuery()
    const { session } = openSession(fake)
    expect(await session.steer({ steerId: 'steer_1', text: '改', images: [] })).toBe('missed')
  })

  it('认领不了（Claude 退出过）就照常推一条消息开始', async () => {
    const fake = fakeRunQuery()
    const { session, recorded } = openSession(fake)
    await session.startTurn({ turnId: 'turn_1', text: '改', model: 'haiku', permissionMode: 'auto' })
    const [query] = fake.queries
    const outcome = session.steer({ steerId: 'steer_1', text: '再改', images: [] })
    await until(() => query.prompts.length === 2)
    query.end()
    expect(await outcome).toBe('missed')
    await until(() => recorded.outcomes.length === 1)
    await session.startTurn({
      turnId: 'turn_2',
      text: '再改',
      steerId: 'steer_1',
      model: 'haiku',
      permissionMode: 'auto',
    })
    await until(() => fake.queries.length === 2 && fake.queries[1].prompts.length === 1)
    expect(fake.queries[1].prompts[0].message).toEqual({ role: 'user', content: '再改' })
  })
})

describe('Claude 的设置', () => {
  function configured(
    overrides: Partial<{
      variables: { name: string; value: string }[]
      launch: string[]
      window: number | null
      generation: number
    }> = {},
  ): ClaudeConfig {
    return {
      ...buildSessionConfig({
        provider: 'claude',
        command: 'claude',
        configDir: null,
        launchArgs: overrides.launch ?? [],
        variables: overrides.variables ?? [],
        base: { PATH: bin.dir, DFS_CONSOLE_ROOT: '/x' },
        generation: overrides.generation ?? 0,
      }),
      autoCompactWindow: overrides.window ?? null,
      auth: TEST_AUTH,
    }
  }

  function open(fake: ReturnType<typeof fakeRunQuery>, current: { config: ClaudeConfig }) {
    const recorded = recordingSink()
    const session = new ClaudeProvider({ runQuery: fake.runQuery, config: () => current.config }).open({
      ...claudeContext(recorded.sink),
      providerSessionId: 'sess-1',
    })
    return { session, recorded }
  }

  async function finishTurn(query: FakeQuery, index: number) {
    await until(() => query.prompts.length > index)
    query.push({
      type: 'result',
      subtype: 'success',
      is_error: false,
      result: 'ok',
      user_message_uuids: [query.prompts[index].uuid],
    } as unknown as SDKMessage)
  }

  it('环境变量、启动参数和自动压缩上限在开会话时带上', async () => {
    const fake = fakeRunQuery()
    const current = {
      config: configured({
        variables: [{ name: 'ANTHROPIC_BASE_URL', value: 'https://proxy.test' }],
        launch: ['--chrome', '--add-dir', '/extra', '--permission-mode', 'bypassPermissions', '--model', 'opus'],
        window: 300000,
      }),
    }
    const { session } = open(fake, current)
    await session.startTurn({ turnId: 'turn_1', text: 'hi', model: 'haiku', permissionMode: 'supervised' })
    const options = fake.queries[0].options
    expect(options.env).toMatchObject({ ANTHROPIC_BASE_URL: 'https://proxy.test' })
    expect(options.env).not.toHaveProperty('DFS_CONSOLE_ROOT')
    expect(options.extraArgs).toEqual({ chrome: null })
    expect(options.additionalDirectories).toEqual(['/extra'])
    expect(options.permissionMode).toBe('default')
    expect(options.settings).toMatchObject({ showThinkingSummaries: true, autoCompactWindow: 300000 })
  })

  it('会话配置没变：下一轮接着用同一个会话；变了：下一轮前关掉、用 resume 重开，会话里说明', async () => {
    const fake = fakeRunQuery()
    const current = { config: configured() }
    const { session, recorded } = open(fake, current)
    await session.startTurn({ turnId: 'turn_1', text: '一', model: 'haiku', permissionMode: 'supervised' })
    await finishTurn(fake.queries[0], 0)
    await until(() => recorded.outcomes.length === 1)
    await session.startTurn({ turnId: 'turn_2', text: '二', model: 'haiku', permissionMode: 'supervised' })
    expect(fake.queries).toHaveLength(1)
    await finishTurn(fake.queries[0], 1)
    await until(() => recorded.outcomes.length === 2)

    current.config = configured({ variables: [{ name: 'ANTHROPIC_API_KEY', value: 'sk-test' }] })
    await session.startTurn({ turnId: 'turn_3', text: '三', model: 'haiku', permissionMode: 'supervised' })
    expect(fake.queries).toHaveLength(2)
    expect(fake.queries[0].closed).toBe(true)
    expect(fake.queries[1].options).toMatchObject({ resume: 'sess-1' })
    expect(fake.queries[1].options.env).toMatchObject({ ANTHROPIC_API_KEY: 'sk-test' })
    expect([...recorded.items.values()]).toContainEqual({ type: 'notice', tone: 'info', text: CLAUDE_REOPEN_NOTICE() })
    await finishTurn(fake.queries[1], 0)
    await until(() => recorded.outcomes.length === 3)
    expect(recorded.outcomes.every((outcome) => outcome.status === 'completed')).toBe(true)
  })

  it('正在进行的一轮不受影响：改了设置，这一轮照常在原来的会话里做完', async () => {
    const fake = fakeRunQuery()
    const current = { config: configured() }
    const { session, recorded } = open(fake, current)
    await session.startTurn({ turnId: 'turn_1', text: '一', model: 'haiku', permissionMode: 'supervised' })
    current.config = configured({ generation: 1 })
    await finishTurn(fake.queries[0], 0)
    await until(() => recorded.outcomes.length === 1)
    expect(fake.queries[0].closed).toBe(false)
    expect(recorded.outcomes).toEqual([{ status: 'completed' }])
  })

  const OPUS = {
    value: 'opus',
    resolvedModel: 'claude-opus-5-5',
    displayName: 'Opus',
    description: '',
    supportsEffort: true,
    supportedEffortLevels: ['low', 'medium', 'high', 'xhigh', 'max'],
    supportsFastMode: true,
  }
  const HAIKU = {
    value: 'haiku',
    resolvedModel: 'claude-haiku-5-5',
    displayName: 'Haiku',
    description: '',
    supportsEffort: true,
    supportedEffortLevels: ['low', 'medium', 'high'],
  }

  async function probed(fake: ReturnType<typeof fakeRunQuery>, current: { config: ClaudeConfig }) {
    const claude = new ClaudeProvider({ runQuery: fake.runQuery, config: () => current.config })
    await claude.status()
    fake.queries.splice(0)
    const recorded = recordingSink()
    const session = claude.open({ ...claudeContext(recorded.sink), providerSessionId: 'sess-1', model: 'opus' })
    return { session, recorded }
  }

  it('推理强度、快、Ultracode：开会话时放进 effort 和 settings；模型不支持的不传', async () => {
    const fake = fakeRunQuery([OPUS, HAIKU])
    const current = { config: configured() }
    const { session, recorded } = await probed(fake, current)
    const traits = { effort: 'xhigh', fast: true, ultracode: true }
    await session.startTurn({ turnId: 'turn_1', text: '一', model: 'opus', permissionMode: 'supervised', traits })
    expect(fake.queries[0].options).toMatchObject({ model: 'opus', effort: 'xhigh' })
    expect(fake.queries[0].options.settings).toMatchObject({ fastMode: true, ultracode: true })
    await finishTurn(fake.queries[0], 0)
    await until(() => recorded.outcomes.length === 1)

    const other = fakeRunQuery([OPUS, HAIKU])
    const second = await probed(other, current)
    await second.session.startTurn({
      turnId: 'turn_1',
      text: '一',
      model: 'haiku',
      permissionMode: 'supervised',
      traits,
    })
    expect(other.queries[0].options.effort).toBeUndefined()
    expect(other.queries[0].options.settings).not.toHaveProperty('fastMode')
    expect(other.queries[0].options.settings).not.toHaveProperty('ultracode')
  })

  it('推理强度、快、Ultracode 改了：下一轮前一起 applyFlagSettings，没改不发；换了模型重发一遍', async () => {
    const fake = fakeRunQuery([OPUS, HAIKU])
    const current = { config: configured() }
    const { session, recorded } = await probed(fake, current)
    const start = (
      index: number,
      model: string,
      traits: { effort: string | null; fast: boolean; ultracode: boolean },
    ) =>
      session.startTurn({ turnId: `turn_${index}`, text: String(index), model, permissionMode: 'supervised', traits })
    await start(1, 'opus', { effort: 'high', fast: false, ultracode: false })
    expect(fake.queries[0].options.effort).toBe('high')
    await finishTurn(fake.queries[0], 0)
    await until(() => recorded.outcomes.length === 1)

    await start(2, 'opus', { effort: 'high', fast: false, ultracode: false })
    expect(fake.queries[0].flagSettings).toEqual([])
    await finishTurn(fake.queries[0], 1)
    await until(() => recorded.outcomes.length === 2)

    await start(3, 'opus', { effort: 'low', fast: true, ultracode: true })
    expect(fake.queries[0].flagSettings).toEqual([{ effortLevel: 'low', fastMode: true, ultracode: true }])
    await finishTurn(fake.queries[0], 2)
    await until(() => recorded.outcomes.length === 3)

    await start(4, 'haiku', { effort: 'low', fast: true, ultracode: true })
    expect(fake.queries[0].models).toEqual(['haiku'])
    expect(fake.queries[0].flagSettings.at(-1)).toEqual({ effortLevel: 'low', fastMode: null, ultracode: null })
    expect(fake.queries).toHaveLength(1)
  })

  it('只改自动压缩上限：不重开，下一轮前 applyFlagSettings', async () => {
    const fake = fakeRunQuery()
    const current = { config: configured() }
    const { session, recorded } = open(fake, current)
    await session.startTurn({ turnId: 'turn_1', text: '一', model: 'haiku', permissionMode: 'supervised' })
    await finishTurn(fake.queries[0], 0)
    await until(() => recorded.outcomes.length === 1)
    current.config = { ...current.config, autoCompactWindow: 500000 }
    await session.startTurn({ turnId: 'turn_2', text: '二', model: 'haiku', permissionMode: 'supervised' })
    expect(fake.queries).toHaveLength(1)
    expect(fake.queries[0].flagSettings).toEqual([{ autoCompactWindow: 500000 }])
  })

  it('启动参数：工作台自己管的丢掉，--add-dir 可以多个', () => {
    expect(
      claudeLaunchOptions([
        '--chrome',
        '--add-dir',
        '/a',
        '--add-dir=/b',
        '--settings',
        'x.json',
        '--verbose',
        '--max-turns',
        '3',
      ]),
    ).toEqual({ extraArgs: { chrome: null, verbose: null, 'max-turns': '3' }, additionalDirectories: ['/a', '/b'] })
    expect(claudeLaunchOptions([])).toEqual({})
  })

  it('会话取原件的只读目录接在 --add-dir 后面（0203）', () => {
    expect(withReadDirs(claudeLaunchOptions(['--add-dir', '/a']), ['/files'])).toEqual({
      additionalDirectories: ['/a', '/files'],
    })
    expect(withReadDirs({}, [])).toEqual({})
  })

  it('账号：邮箱和套餐（只在自用版）、API key、第三方；用 API key 时不写订阅的邮箱和套餐', () => {
    expect(claudeAccount({ email: 'a@b.c', subscriptionType: 'max', tokenSource: 'claude.ai' })).toEqual(
      CLAUDE_SUBSCRIPTION ? { email: 'a@b.c', plan: 'max' } : null,
    )
    expect(claudeAccount({ apiKeySource: 'ANTHROPIC_API_KEY' })).toEqual({ email: null, plan: 'API key' })
    expect(
      claudeAccount({
        email: 'a@b.c',
        subscriptionType: 'max',
        tokenSource: 'claude.ai',
        apiKeySource: 'ANTHROPIC_API_KEY',
      }),
    ).toEqual({ email: null, plan: 'API key' })
    expect(claudeAccount({ apiProvider: 'bedrock' })).toEqual({ email: null, plan: 'Amazon Bedrock' })
    expect(claudeAccount(undefined)).toBeNull()
  })

  it('模型：Claude 的默认模型写成"默认 · 它实际用的模型"，说明里没写就只写默认；别的照原样', () => {
    expect(
      claudeModelOption({
        value: 'default',
        displayName: 'Default (recommended)',
        description: 'Opus 5.5 · Best for everyday, complex tasks',
      }),
    ).toMatchObject({
      id: 'default',
      name: '默认 · Opus 5.5',
      description: 'Opus 5.5 · Best for everyday, complex tasks',
    })
    expect(
      claudeModelOption({
        value: 'default',
        displayName: 'Default (recommended)',
        description: 'Opus for complex work',
      }),
    ).toMatchObject({ id: 'default', name: '默认', description: 'Opus for complex work' })
    expect(claudeModelOption({ value: 'haiku', displayName: 'Haiku', description: '' })).toEqual({
      id: 'haiku',
      name: 'Haiku',
      description: null,
      efforts: [],
      defaultEffort: null,
      fast: false,
      ultracode: false,
    })
  })

  it('模型能做什么：推理强度和快取 Claude Code 报的，默认档按模型查表，支持超高的才有 Ultracode', () => {
    expect(
      claudeModelOption({
        value: 'opus',
        resolvedModel: 'claude-opus-5-5',
        displayName: 'Opus',
        description: '',
        supportsEffort: true,
        supportedEffortLevels: ['max', 'low', 'xhigh', 'medium', 'high'],
        supportsFastMode: true,
      }),
    ).toMatchObject({
      efforts: ['low', 'medium', 'high', 'xhigh', 'max'],
      defaultEffort: 'medium',
      fast: true,
      ultracode: true,
    })
    expect(
      claudeModelOption({
        value: 'sonnet[1m]',
        resolvedModel: 'claude-sonnet-4-6[1m]',
        displayName: 'Sonnet',
        description: '',
        supportsEffort: true,
        supportedEffortLevels: ['low', 'medium', 'high', 'max'],
      }),
    ).toMatchObject({ defaultEffort: 'high', fast: false, ultracode: false })
    expect(
      claudeModelOption({
        value: 'claude-next',
        displayName: 'Next',
        description: '',
        supportsEffort: true,
        supportedEffortLevels: ['low', 'high'],
      }),
    ).toMatchObject({ efforts: ['low', 'high'], defaultEffort: null, ultracode: false })
    expect(canonicalClaudeModel('us.anthropic.claude-opus-4-6-v1')).toBe('claude-opus-4-6')
    expect(canonicalClaudeModel('claude-haiku-4-5-20251001')).toBe('claude-haiku-4-5')
  })

  it('推理强度、快、Ultracode 换成 Claude 的选项：开会话时放 effort 和 settings，中途用 applyFlagSettings', () => {
    expect(claudeTraitOptions({ effort: 'xhigh', fast: true, ultracode: true })).toEqual({
      effort: 'xhigh',
      settings: { fastMode: true, ultracode: true },
    })
    expect(claudeTraitOptions({ effort: null, fast: false, ultracode: false })).toEqual({ settings: {} })
    expect(claudeTraitOptions({ effort: 'minimal', fast: false, ultracode: false })).toEqual({ settings: {} })
    expect(claudeTraitFlags({ effort: 'low', fast: false, ultracode: true })).toEqual({
      effortLevel: 'low',
      fastMode: null,
      ultracode: true,
    })
    expect(claudeTraitFlags({ effort: null, fast: true, ultracode: false })).toEqual({
      effortLevel: null,
      fastMode: true,
      ultracode: null,
    })
  })

  it.runIf(CLAUDE_SUBSCRIPTION)('配置目录没登录时，提示里带上这个目录', () => {
    const auth: ClaudeAuth = { mode: 'login', missing: [] }
    expect(claudeLoginHint({ configDir: null, auth })).toBe(LOGIN_HINT)
    expect(claudeLoginHint({ configDir: '/tmp/empty', auth })).toContain(
      'CLAUDE_CONFIG_DIR=/tmp/empty claude auth login',
    )
  })

  it('选了 API key 或云厂商：提示不叫人去终端登录，叫人去设置', () => {
    const auth: ClaudeAuth = { mode: 'bedrock', missing: [] }
    expect(claudeLoginHint({ configDir: null, auth })).toContain('设置 › Provider › Claude')
    expect(claudeLoginHint({ configDir: null, auth })).not.toContain('claude auth login')
    expect(claudeInstallHint({ command: 'claude', auth })).not.toContain('claude auth login')
    expect(claudeAuthProblem({ mode: 'bedrock', missing: ['区域'] })).toContain('所需的配置：区域')
    expect(claudeAuthProblem({ mode: 'bedrock', missing: [] })).toBeNull()
    expect(claudeAuthProblem({ mode: 'apiKey', missing: ['API key'] })).toBe(
      CLAUDE_SUBSCRIPTION
        ? '在设置 › Provider › Claude 中补充 API key 登录所需的配置：API key'
        : claudeReleaseAuthHint(),
    )
    expect(claudeAuthMismatch({ mode: 'bedrock', missing: [] }, { apiKeySource: 'ANTHROPIC_API_KEY' })).toContain(
      'API key（ANTHROPIC_API_KEY）',
    )
  })
})

describe('Claude 状态检查和设置', () => {
  it.runIf(CLAUDE_SUBSCRIPTION)('检查进行到一半时设置改了：不沿用这次检查，按新设置重新检查', async () => {
    const releases: (() => void)[] = []
    const homes: (string | undefined)[] = []
    const runQuery = ((params: { options?: Options }) => {
      homes.push(params.options?.env?.CLAUDE_CONFIG_DIR)
      const home = params.options?.env?.CLAUDE_CONFIG_DIR
      return {
        initializationResult: () =>
          new Promise((resolve) =>
            releases.push(() =>
              resolve({
                models: [],
                account: home ? { tokenSource: 'none' } : { email: 'a@b.c', subscriptionType: 'max' },
              }),
            ),
          ),
        close: () => {},
      } as unknown as Query
    }) as unknown as typeof import('@anthropic-ai/claude-agent-sdk').query
    const base = { PATH: bin.dir }
    let configDir: string | null = null
    const provider = new ClaudeProvider({
      runQuery,
      config: () => ({
        ...buildSessionConfig({
          provider: 'claude',
          command: 'claude',
          configDir,
          launchArgs: [],
          variables: [],
          base,
          generation: 0,
        }),
        autoCompactWindow: null,
        auth: { mode: 'login', missing: [] },
      }),
    })
    const first = provider.status()
    await until(() => releases.length === 1)
    configDir = '/tmp/empty-home'
    provider.invalidate()
    const second = provider.status()
    await until(() => releases.length === 2)
    for (const release of releases) release()
    expect((await first).loggedIn).toBe(true)
    expect(await second).toMatchObject({
      loggedIn: false,
      problem: expect.stringContaining('CLAUDE_CONFIG_DIR=/tmp/empty-home'),
    })
    expect(homes).toEqual([undefined, '/tmp/empty-home'])
    expect((await provider.status()).loggedIn).toBe(false)
  })
})

describe('Claude 的登录方式：API key、云厂商', () => {
  const SUBSCRIBED = { email: 'a@b.c', subscriptionType: 'max', tokenSource: 'claude.ai', apiKeySource: 'none' }
  const KEYED = { ...SUBSCRIBED, apiKeySource: 'ANTHROPIC_API_KEY' }

  it('没填 API key：不起 claude，状态写明去设置', async () => {
    const fake = fakeRunQuery([], SUBSCRIBED)
    const status = await provider(fake.runQuery, {}, { mode: 'apiKey', missing: ['API key'] }).status()
    expect(status).toMatchObject({ installed: true, loggedIn: false, problemAction: 'settings' })
    expect(fake.queries).toHaveLength(0)
    if (!CLAUDE_SUBSCRIPTION) expect(status.problem).toBe(claudeReleaseAuthHint())
  })

  it('没填 API key：不开会话，这一轮写明原因', async () => {
    const fake = fakeRunQuery([], SUBSCRIBED)
    const session = provider(fake.runQuery, {}, { mode: 'apiKey', missing: ['API key'] }).open({
      ...claudeContext(recordingSink().sink),
      providerSessionId: null,
    })
    await expect(
      session.startTurn({ turnId: 't', text: '开始', model: 'haiku', permissionMode: 'supervised' }),
    ).rejects.toThrow('设置 › Provider › Claude')
    expect(fake.queries).toHaveLength(0)
  })

  it('填了 API key、本机 claude 登着订阅：用的是 API key，账号写 API key，不写订阅', async () => {
    const fake = fakeRunQuery(PROBED_MODELS, KEYED)
    const status = await provider(fake.runQuery, {}, { mode: 'apiKey', missing: [] }).status()
    expect(status).toMatchObject({ loggedIn: true, problem: null, account: { email: null, plan: 'API key' } })
  })

  it('填了 API key 但 claude 报的是订阅：状态写明没用上', async () => {
    const fake = fakeRunQuery(PROBED_MODELS, SUBSCRIBED)
    const status = await provider(fake.runQuery, {}, { mode: 'apiKey', missing: [] }).status()
    expect(status).toMatchObject({ loggedIn: false, account: null, problemAction: 'settings' })
    expect(status.problem).toEqual(CLAUDE_SUBSCRIPTION ? expect.stringContaining('未使用') : claudeReleaseAuthHint())
  })

  it('云厂商：claude 报的 apiProvider 对上才算登录', async () => {
    const bedrock = await provider(
      fakeRunQuery(PROBED_MODELS, { apiProvider: 'bedrock' }).runQuery,
      {},
      {
        mode: 'bedrock',
        missing: [],
      },
    ).status()
    expect(bedrock).toMatchObject({ loggedIn: true, account: { email: null, plan: 'Amazon Bedrock' } })
    const vertex = await provider(
      fakeRunQuery(PROBED_MODELS, { apiProvider: 'bedrock' }).runQuery,
      {},
      {
        mode: 'vertex',
        missing: [],
      },
    ).status()
    expect(vertex).toMatchObject({ loggedIn: false, problemAction: 'settings' })
  })

  it.runIf(!CLAUDE_SUBSCRIPTION)('发布版：会话开起来发现走的是订阅，关掉会话、这一轮不发', async () => {
    const fake = fakeRunQuery(PROBED_MODELS, SUBSCRIBED)
    const recorded = recordingSink()
    const session = provider(fake.runQuery, {}, { mode: 'apiKey', missing: [] }).open(claudeContext(recorded.sink))
    await expect(
      session.startTurn({ turnId: 't', text: '开始', model: 'haiku', permissionMode: 'supervised' }),
    ).rejects.toThrow(claudeReleaseAuthHint())
    expect(fake.queries[0].closed).toBe(true)
    expect(fake.queries[0].prompts).toHaveLength(0)
    const keyed = fakeRunQuery(PROBED_MODELS, KEYED)
    const next = provider(keyed.runQuery, {}, { mode: 'apiKey', missing: [] }).open(claudeContext(recorded.sink))
    await next.startTurn({ turnId: 't2', text: '开始', model: 'haiku', permissionMode: 'supervised' })
    await until(() => keyed.queries[0].prompts.length === 1)
    expect(keyed.queries[0].options).toMatchObject({ sessionId: 'abc' })
  })

  it.runIf(!CLAUDE_SUBSCRIPTION)('发布版：没有"终端里的登录"，订阅的账号不算登录', () => {
    expect(claudeAccount(SUBSCRIBED)).toBeNull()
    expect(claudeAuthMismatch({ mode: 'apiKey', missing: [] }, SUBSCRIBED)).toBe(claudeReleaseAuthHint())
  })
})
