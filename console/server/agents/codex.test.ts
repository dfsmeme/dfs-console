import { chmodSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ApprovalRequest, ThreadItem } from '../../shared/api.ts'
import { addProject, makeVideoRepo, startTestConsole, tempDir, until, writeText } from '../testing.ts'
import {
  CODEX_INSTALL_HINT,
  CODEX_LOGIN_HINT,
  CODEX_REOPEN_NOTICE,
  CODEX_STANDARD_TIER,
  CodexProvider,
  codexAccount,
  codexEffortNotice,
  codexFastTier,
  codexStartupFailure,
  codexUserInput,
} from './codex.ts'
import {
  CODEX_MCP_STARTUP_TIMEOUT_SEC,
  CODEX_MCP_TOOL_TIMEOUT_SEC,
  codexApprovalRequest,
  codexApprovalResponse,
  codexDeclineFeedback,
  codexFailure,
  codexMcpConfig,
  codexPlan,
  codexThreadItem,
  codexToolImages,
} from './codex-mapping.ts'
import { type CodexProcess, JsonLineRpc, type RpcHandlers } from './codex-rpc.ts'
import { codexDeveloperInstructions, codexSandboxNote } from './modes.ts'
import { skillIndexText } from './skills.ts'

const LINK_NOTE = '关于回复里的链接：这个对话是 /t/thr。'

import { buildSessionConfig, type CodexConfig } from './session-config.ts'
import type { AgentSink, ApprovalAnswer, ToolImageData, TurnOutcome } from './types.ts'

type Fields = Record<string, unknown>
type Recorded = { notification?: string; request?: string; params: Fields }

function loadFixture(name: string) {
  return JSON.parse(readFileSync(new URL(`../test-fixtures/agents/${name}`, import.meta.url), 'utf8')) as Recorded[]
}

class RpcFailure {
  readonly message: string

  constructor(message: string) {
    this.message = message
  }
}

interface FakeServer {
  sent: Fields[]
  notify: (method: string, params: unknown) => void
  request: (id: number, method: string, params: unknown) => Promise<Fields>
  spawns: number
  env: Record<string, string | undefined>[]
}

function fakeCodex(respond: (message: Fields) => unknown) {
  const server: FakeServer = { sent: [], notify: () => {}, request: async () => ({}), spawns: 0, env: [] }
  const spawn = (_executable: string, env: Record<string, string | undefined>, handlers: RpcHandlers): CodexProcess => {
    server.spawns++
    server.env.push(env)
    const rpc: JsonLineRpc = new JsonLineRpc((line) => {
      const message = JSON.parse(line) as Fields
      server.sent.push(message)
      if (message.method && message.id !== undefined) {
        void Promise.resolve(respond(message)).then((result) =>
          rpc.receive(
            JSON.stringify(
              result instanceof RpcFailure
                ? { id: message.id, error: { code: -32600, message: result.message } }
                : { id: message.id, result },
            ),
          ),
        )
      }
    }, handlers)
    server.notify = (method, params) => rpc.receive(JSON.stringify({ method, params }))
    server.request = async (id, method, params) => {
      rpc.receive(JSON.stringify({ id, method, params }))
      const reply = await until(() => server.sent.find((message) => message.id === id && !message.method))
      return reply
    }
    return { rpc, exited: new Promise(() => {}), kill: () => {} }
  }
  return { server, spawn }
}

function recordingSink(answer: () => ApprovalAnswer = () => ({ decision: 'accept', feedback: null })) {
  const items = new Map<string, ThreadItem>()
  const approvals: { itemId: string | null; request: ApprovalRequest }[] = []
  const outcomes: TurnOutcome[] = []
  const sessions: string[] = []
  const sink: AgentSink = {
    item: (itemId, item) => items.set(itemId, item),
    approval: async (itemId, request) => {
      approvals.push({ itemId, request })
      return answer()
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
  writeText(join(bin.dir, 'codex'), '#!/bin/sh\necho "codex-cli 0.169.0"\n')
  chmodSync(join(bin.dir, 'codex'), 0o755)
})

afterEach(() => bin.remove())

function threadAndTurn(fixture: Recorded[]) {
  const started = fixture.find((entry) => entry.notification === 'turn/started')
  const turn = started?.params.turn as Fields
  return { threadId: started?.params.threadId as string, turnId: turn.id as string }
}

function responder(threadId: string, turnId: string) {
  return (message: Fields) => {
    if (message.method === 'thread/start') return { thread: { id: threadId } }
    if (message.method === 'turn/start') return { turn: { id: turnId } }
    if (message.method === 'account/read') return { account: null, requiresOpenaiAuth: true }
    if (message.method === 'thread/backgroundTerminals/list') {
      return {
        data: [
          { itemId: 'exec-2', processId: '777' },
          { itemId: 'exec-from-earlier-turn', processId: '888' },
        ],
        nextCursor: null,
      }
    }
    if (message.method === 'model/list') {
      const params = message.params as Fields
      return params.cursor
        ? {
            data: [
              {
                id: 'm2',
                model: 'gpt-6-luna',
                displayName: 'GPT-6-Luna',
                description: '便宜',
                hidden: false,
                isDefault: false,
              },
            ],
            nextCursor: null,
          }
        : {
            data: [
              {
                id: 'm1',
                model: 'gpt-6.2-sol',
                displayName: 'GPT-6.2-Sol',
                description: '常用',
                hidden: false,
                isDefault: true,
              },
              {
                id: 'm0',
                model: 'hidden-model',
                displayName: 'Hidden',
                description: '',
                hidden: true,
                isDefault: false,
              },
            ],
            nextCursor: 'page2',
          }
    }
    return {}
  }
}

async function replay(server: FakeServer, fixture: Recorded[]) {
  let id = 9000
  for (const entry of fixture) {
    if (entry.notification) server.notify(entry.notification, entry.params)
    else if (entry.request) await server.request(id++, entry.request, entry.params)
  }
}

describe('Codex 适配器（录下来的一轮）', () => {
  it('initialize 写我们自己的客户端名，不带 jsonrpc 字段，也不设改写身份的变量', async () => {
    const fixture = loadFixture('codex-turn.json')
    const { threadId, turnId } = threadAndTurn(fixture)
    const fake = fakeCodex(responder(threadId, turnId))
    const provider = new CodexProvider({
      env: { PATH: bin.dir, CODEX_INTERNAL_ORIGINATOR_OVERRIDE: 'x', DFS_CONSOLE_ROOT: '/r' },
      spawn: fake.spawn,
    })
    await provider.connection()
    const [initialize, initialized] = fake.server.sent
    expect(initialize).toEqual({
      id: 1,
      method: 'initialize',
      params: {
        clientInfo: { name: 'dfs-console', title: 'DFS Console', version: '0.0.0' },
        capabilities: { experimentalApi: true },
      },
    })
    expect(initialized).toEqual({ method: 'initialized' })
    expect(fake.server.sent.every((message) => !('jsonrpc' in message))).toBe(true)
    expect(fake.server.env[0]).not.toHaveProperty('DFS_CONSOLE_ROOT')
    await provider.shutdown()
  })

  it('命令：开会话、开一轮、批准往返，最后这一轮完成', async () => {
    const fixture = loadFixture('codex-turn.json')
    const { threadId, turnId } = threadAndTurn(fixture)
    const fake = fakeCodex(responder(threadId, turnId))
    const provider = new CodexProvider({ env: { PATH: bin.dir }, spawn: fake.spawn })
    const recorded = recordingSink()
    const session = provider.open({
      threadId: 'thr',
      cwd: '/work/video',
      providerSessionId: null,
      resume: false,
      model: 'gpt-6-luna',
      permissionMode: 'supervised',
      mcpServers: [],
      sink: recorded.sink,
    })
    await session.startTurn({
      turnId: 'turn_1',
      text: '跑个命令',
      model: 'gpt-6-luna',
      permissionMode: 'supervised',
      traits: { effort: 'low', fast: false, ultracode: false },
    })
    expect(recorded.sessions).toEqual([threadId])
    const turnStart = fake.server.sent.find((message) => message.method === 'turn/start')
    expect(turnStart?.params).toEqual({
      threadId,
      input: [{ type: 'text', text: '跑个命令', text_elements: [] }],
      cwd: '/work/video',
      model: 'gpt-6-luna',
      approvalPolicy: 'on-request',
      approvalsReviewer: 'user',
      sandboxPolicy: { type: 'readOnly' },
      effort: 'low',
    })
    await replay(fake.server, fixture)
    await until(() => recorded.outcomes.length === 1)
    expect(recorded.outcomes).toEqual([{ status: 'completed' }])
    expect(recorded.approvals).toEqual([
      {
        itemId: expect.stringMatching(/^exec-/),
        request: {
          kind: 'command',
          command: "/bin/bash -lc 'echo hello > notes.txt'",
          cwd: '/work/video',
          reason: null,
        },
      },
    ])
    const answer = fake.server.sent.find((message) => message.id === 9000)
    expect(answer).toEqual({ id: 9000, result: { decision: 'accept' } })
    const items = [...recorded.items.values()]
    expect(items.find((item) => item.type === 'command')).toMatchObject({ status: 'completed', exitCode: 0 })
    expect(items.find((item) => item.type === 'assistant')).toMatchObject({ streaming: false })
    await provider.shutdown()
  })

  it('改文件：批准卡片带上文件和补丁；拒绝时附的话用 turn/steer 告诉 Codex', async () => {
    const fixture = loadFixture('codex-edit-turn.json')
    const { threadId, turnId } = threadAndTurn(fixture)
    const fake = fakeCodex(responder(threadId, turnId))
    const provider = new CodexProvider({ env: { PATH: bin.dir }, spawn: fake.spawn })
    const recorded = recordingSink(() => ({ decision: 'decline', feedback: '不要改这个文件' }))
    const session = provider.open({
      threadId: 'thr',
      cwd: '/work/video',
      providerSessionId: threadId,
      resume: true,
      model: 'gpt-6-luna',
      permissionMode: 'supervised',
      mcpServers: [],
      sink: recorded.sink,
    })
    await session.startTurn({ turnId: 'turn_1', text: '改文件', model: 'gpt-6-luna', permissionMode: 'supervised' })
    expect(fake.server.sent.some((message) => message.method === 'thread/resume')).toBe(true)
    await replay(fake.server, fixture)
    const fileApproval = recorded.approvals.find((approval) => approval.request.kind === 'file_change')
    expect(fileApproval?.request).toEqual({
      kind: 'file_change',
      changes: [{ path: '/work/video/notes.txt', kind: 'update', diff: '@@ -1 +1 @@\n-hello\n+hi\n' }],
      reason: null,
    })
    const steer = await until(() => fake.server.sent.find((message) => message.method === 'turn/steer'))
    expect(steer.params).toEqual({
      threadId,
      expectedTurnId: turnId,
      input: [{ type: 'text', text: 'The user declined this tool call and said:\n不要改这个文件', text_elements: [] }],
    })
    await provider.shutdown()
  })

  it('通知比 turn/start 的回复先到：先缓冲，登记后再处理', async () => {
    const fixture = loadFixture('codex-turn.json')
    const { threadId, turnId } = threadAndTurn(fixture)
    let release: (() => void) | undefined
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const base = responder(threadId, turnId)
    const fake = fakeCodex((message) =>
      message.method === 'turn/start' ? gate.then(() => base(message)) : base(message),
    )
    const provider = new CodexProvider({ env: { PATH: bin.dir }, spawn: fake.spawn })
    const recorded = recordingSink()
    const session = provider.open({
      threadId: 'thr',
      cwd: '/work/video',
      providerSessionId: null,
      resume: false,
      model: 'gpt-6-luna',
      permissionMode: 'full-access',
      mcpServers: [],
      sink: recorded.sink,
    })
    const delta = fixture.find((entry) => entry.notification === 'item/agentMessage/delta') as Recorded
    const starting = session.startTurn({
      turnId: 'turn_1',
      text: '你好',
      model: 'gpt-6-luna',
      permissionMode: 'full-access',
    })
    await until(() => fake.server.sent.some((message) => message.method === 'turn/start'))
    fake.server.notify('item/agentMessage/delta', { ...delta.params, delta: '先到的字' })
    expect(recorded.items.size).toBe(0)
    release?.()
    await starting
    await until(() => recorded.items.size === 1)
    expect([...recorded.items.values()][0]).toEqual({ type: 'assistant', text: '先到的字', streaming: true })
    const turnStart = fake.server.sent.find((message) => message.method === 'turn/start')
    expect(turnStart?.params).toMatchObject({
      approvalPolicy: {
        granular: {
          mcp_elicitations: true,
          request_permissions: false,
          rules: false,
          sandbox_approval: false,
          skill_approval: false,
        },
      },
      approvalsReviewer: 'user',
      sandboxPolicy: { type: 'dangerFullAccess' },
    })
    await provider.shutdown()
  })

  it('停止：等批准的请求作废，发 turn/interrupt', async () => {
    const fixture = loadFixture('codex-turn.json')
    const { threadId, turnId } = threadAndTurn(fixture)
    const fake = fakeCodex(responder(threadId, turnId))
    const provider = new CodexProvider({ env: { PATH: bin.dir }, spawn: fake.spawn })
    const recorded = recordingSink()
    const session = provider.open({
      threadId: 'thr',
      cwd: '/work/video',
      providerSessionId: null,
      resume: false,
      model: 'gpt-6-luna',
      permissionMode: 'supervised',
      mcpServers: [],
      sink: recorded.sink,
    })
    await session.startTurn({ turnId: 'turn_1', text: '长任务', model: 'gpt-6-luna', permissionMode: 'supervised' })
    fake.server.notify('item/commandExecution/outputDelta', { threadId, turnId, itemId: 'exec-1', delta: 'tick 1\n' })
    fake.server.notify('item/started', {
      threadId,
      turnId,
      item: { type: 'commandExecution', id: 'exec-1', command: 'sleep 30', processId: '4242', status: 'inProgress' },
    })
    expect(recorded.items.get('exec-1')).toMatchObject({ output: 'tick 1\n', status: 'running' })
    fake.server.notify('item/started', {
      threadId,
      turnId,
      item: { type: 'commandExecution', id: 'exec-2', command: 'pnpm dev', processId: null, status: 'inProgress' },
    })
    const stopping = session.stop()
    const interrupt = await until(() => fake.server.sent.find((message) => message.method === 'turn/interrupt'))
    expect(interrupt.params).toEqual({ threadId, turnId })
    await until(
      () =>
        fake.server.sent.filter((message) => message.method === 'thread/backgroundTerminals/terminate').length === 2,
    )
    const terminated = fake.server.sent
      .filter((message) => message.method === 'thread/backgroundTerminals/terminate')
      .map((message) => message.params)
    expect(terminated).toEqual([
      { threadId, processId: '4242' },
      { threadId, processId: '777' },
    ])
    fake.server.notify('turn/completed', { threadId, turn: { id: turnId, status: 'interrupted', error: null } })
    await stopping
    expect(recorded.outcomes).toEqual([{ status: 'interrupted', reason: null }])
    await provider.shutdown()
  })
})

describe('共享订阅不支持输入', () => {
  const raw = JSON.stringify({
    error: {
      code: 'subscription_sharing_unsupported_capability',
      param: 'input',
      message: 'Remove unsupported input items',
    },
  })
  const rejected = {
    message: 'Bad Request',
    codexErrorInfo: 'other',
    additionalDetails: `unexpected status 400: ${raw}`,
  }
  async function setup(method: 'chatgpt' | 'apiKey' = 'chatgpt') {
    let threads = 0
    let turns = 0
    const fake = fakeCodex((msg) => {
      if (msg.method === 'thread/start') return { thread: { id: `native-${++threads}` } }
      if (msg.method === 'turn/start') return { turn: { id: `turn-${++turns}` } }
      return {}
    })
    const provider = new CodexProvider({
      env: { PATH: bin.dir },
      spawn: fake.spawn,
      auth: {
        credential: async () => ({ method, token: 'mock', clientId: null }),
        state: () => ({ method, apiKey: false, accounts: [], error: null, notice: null, pending: null }),
        summary: () => ({ usable: true, email: null, plan: null, problem: null }),
        unauthorized: () => 'lost',
      },
    })
    const c = await startTestConsole({ providers: [provider] })
    const chats = c.conversations
    makeVideoRepo(c.root, 'video')
    const { id } = await chats.create(addProject(c, 'video'), {
      provider: 'codex',
      model: 'gpt-mini',
      permissionMode: 'supervised',
      text: '约定词 Aurora，先导出一次，再校验字幕',
    })
    const notify = (method: string, params: Fields) =>
      fake.server.notify(method, { threadId: `native-${threads}`, turnId: `turn-${turns}`, ...params })
    const end = (status: string, error: Fields | null = null) =>
      notify('turn/completed', { turn: { id: `turn-${turns}`, status, error } })
    const summary = () => chats.summary(chats.get(id))
    const starts = () =>
      fake.server.sent
        .filter((msg) => msg.method === 'turn/start')
        .map((msg) => msg.params as { threadId: string; input: { text: string }[] })
    return {
      id,
      chats,
      notify,
      end,
      summary,
      starts,
      server: fake.server,
      close: async () => {
        await c.close()
        await provider.shutdown()
      },
    }
  }

  it.each(['continue', 'message'] as const)(
    '%s 只换一次原生会话，旧线程和工具不重放，后续沿用新线程',
    async (intent) => {
      const { chats, id, notify, end, summary, starts, server, close } = await setup()
      try {
        notify('item/completed', {
          item: {
            type: 'commandExecution',
            id: 'cmd',
            command: 'private-command',
            aggregatedOutput: 'private-result',
            status: 'completed',
            exitCode: 0,
          },
        })
        notify('item/completed', { item: { type: 'reasoning', id: 'hidden', summary: ['private-thought'] } })
        notify('item/completed', { item: { type: 'agentMessage', id: 'said', text: '已经导出，待校验字幕' } })
        notify('error', { willRetry: true, error: rejected })
        expect(summary().state).toBe('running')
        expect(summary().recoveryTurnId).toBeUndefined()
        await expect(chats.send(id, '继续', { steer: true })).rejects.toMatchObject({ status: 409 })
        notify('error', { willRetry: false, error: rejected })
        notify('error', { willRetry: false, error: rejected })
        expect(summary().recoveryTurnId).toBeUndefined()
        end('failed', null)
        end('failed', rejected)
        notify('error', { willRetry: false, error: rejected })
        expect(starts()).toHaveLength(1)
        expect(chats.store.turnOutcomes(id)).toHaveLength(1)
        expect(summary().lastTurn?.failure).toMatchObject({ retryable: false, codexInputSession: 'native-1' })
        expect(summary().lastTurn?.failure?.detail).toContain(raw)
        const turnId = summary().recoveryTurnId as string
        const send = () =>
          chats.send(id, intent === 'message' ? '只告诉我约定词' : '接着做', {
            steer: true,
            recovery: { turnId, intent },
          })
        const result = await Promise.allSettled([send(), send()])
        expect(result.map((r) => r.status)).toEqual(['fulfilled', 'rejected'])
        expect(starts().map((p) => p.threadId)).toEqual(['native-1', 'native-2'])
        const prompt = starts()[1].input[0].text
        expect(prompt).toContain('Aurora')
        expect(prompt).toContain('已经导出')
        expect(prompt).toContain(intent === 'message' ? '只告诉我约定词' : '先只读核实')
        expect(prompt).not.toMatch(/private-|subscription_sharing_|native-1/)
        expect(server.sent.map((msg) => msg.method)).not.toContain('thread/resume')
        expect(server.sent.map((msg) => msg.method)).not.toContain('thread/fork')
        end('completed')
        await expect(send()).rejects.toMatchObject({ status: 409 })
        await chats.send(id, '下一句')
        expect(starts()[2]).toMatchObject({ threadId: 'native-2', input: [{ text: '下一句' }] })
        end('completed')
        expect(chats.store.turnOutcomes(id)[0].data).toMatchObject({ type: 'failed' })
      } finally {
        await close()
      }
    },
  )

  it('旧记录的 badRequest 包装只在当前会话最后一轮生效，关闭后仍能新开', async () => {
    const { chats, id, summary, server, starts, end, close } = await setup()
    try {
      end('completed')
      const turnId = 'old'
      chats.store.append(id, { kind: 'item', itemId: 'old-user', turnId, data: { type: 'user', text: '继续做片头' } })
      chats.store.append(id, {
        kind: 'turn',
        itemId: turnId,
        turnId,
        data: {
          type: 'failed',
          error: 'Bad Request',
          failure: codexFailure({
            codexErrorInfo: { badRequest: { httpStatusCode: 400 } },
            additionalDetails: JSON.stringify({ error: { message: raw } }),
          }),
        },
      })
      expect(summary().recoveryTurnId).toBe(turnId)
      await chats.closeIdle(0)
      await chats.send(id, '新意图', { recovery: { turnId, intent: 'message' } })
      expect(server.sent.map((m) => m.method)).not.toContain('thread/resume')
      expect(starts()[1].threadId).toBe('native-2')
      end('completed')
      expect(summary().recoveryTurnId).toBeUndefined()
    } finally {
      await close()
    }
  })

  it('粘贴原文、工具回显、其他参数、当前原生会话不匹配都不恢复', async () => {
    const { chats, id, summary, notify, end, close } = await setup()
    try {
      notify('item/completed', {
        item: { type: 'commandExecution', id: 'cmd', command: 'echo', aggregatedOutput: raw, status: 'completed' },
      })
      end('completed')
      await chats.send(id, raw)
      end('failed', { message: raw.replace('"input"', '"model"'), codexErrorInfo: 'badRequest' })
      expect(summary().recoveryTurnId).toBeUndefined()
      await chats.send(id, '新消息')
      end('failed', rejected)
      expect(summary().recoveryTurnId).toBeTruthy()
      chats.store.setProviderSession(id, 'elsewhere')
      expect(summary().recoveryTurnId).toBeUndefined()
    } finally {
      await close()
    }
  })

  it('终态先到，随后同轮补报；恢复遇到临时失败也不再重试', async () => {
    const { chats, id, notify, end, summary, starts, close } = await setup()
    try {
      end('failed')
      notify('error', { willRetry: false, error: rejected })
      const turnId = await until(() => summary().recoveryTurnId)
      await chats.send(id, '只核实', { recovery: { turnId, intent: 'message' } })
      end('failed', { message: 'server error', codexErrorInfo: 'internalServerError' })
      expect(summary().lastTurn?.failure).toMatchObject({ recoveryFailed: true, retryable: false })
      expect(summary().state).toBe('idle')
      expect(starts()).toHaveLength(2)
    } finally {
      await close()
    }
  })

  it.each(['chatgpt', 'apiKey'] as const)('%s 成功或 API key 不能触发', async (method) => {
    const { notify, end, summary, close } = await setup(method)
    try {
      notify('error', { willRetry: false, error: rejected, turnId: 'another' })
      notify('error', { willRetry: method === 'chatgpt', error: rejected })
      end(method === 'chatgpt' ? 'completed' : 'failed', method === 'chatgpt' ? null : rejected)
      expect(summary().recoveryTurnId).toBeUndefined()
    } finally {
      await close()
    }
  })
})

describe('Codex 一轮出错', () => {
  const BAD_REQUEST =
    '{\n  "error": {\n    "message": "Bad Request",\n    "type": null,\n    "code": null,\n    "param": null\n  },\n  "status": 400\n}'

  async function failingTurn(completedError: Fields | null) {
    const threadId = 'codex-thread'
    const turnId = 'codex-turn'
    const fake = fakeCodex(responder(threadId, turnId))
    const provider = new CodexProvider({ env: { PATH: bin.dir }, spawn: fake.spawn })
    const recorded = recordingSink()
    const session = provider.open({
      threadId: 'thr',
      cwd: '/work/video',
      providerSessionId: null,
      resume: false,
      model: 'gpt-6-luna',
      permissionMode: 'supervised',
      mcpServers: [],
      sink: recorded.sink,
    })
    await session.startTurn({ turnId: 'turn_1', text: '调研', model: 'gpt-6-luna', permissionMode: 'supervised' })
    const error = { message: BAD_REQUEST, codexErrorInfo: 'badRequest', additionalDetails: 'request id abc' }
    fake.server.notify('error', {
      threadId,
      turnId,
      willRetry: true,
      error: { message: 'stream disconnected', codexErrorInfo: { responseStreamDisconnected: {} } },
    })
    fake.server.notify('error', { threadId, turnId, willRetry: false, error })
    fake.server.notify('turn/completed', {
      threadId,
      turn: { id: turnId, status: 'failed', error: completedError === null ? null : { ...error, ...completedError } },
    })
    await until(() => recorded.outcomes.length > 0)
    await provider.shutdown()
    return recorded
  }

  it('先报 error（不再重试）再报 turn/completed（失败）：只记一次失败，不另写提示，带上 Codex 的归类', async () => {
    const recorded = await failingTurn({})
    expect([...recorded.items.values()].filter((item) => item.type === 'notice')).toEqual([])
    expect(recorded.outcomes).toEqual([
      {
        status: 'failed',
        error: BAD_REQUEST,
        failure: {
          kind: 'badRequest',
          retryable: true,
          service: 'OpenAI',
          status: 400,
          reason: null,
          action: null,
          detail: 'codexErrorInfo: "badRequest"\nrequest id abc',
        },
      },
    ])
  })

  it('turn/completed 的 turn.error 为空时用记下的 error', async () => {
    const recorded = await failingTurn(null)
    expect(recorded.outcomes[0]).toMatchObject({
      status: 'failed',
      error: BAD_REQUEST,
      failure: { kind: 'badRequest' },
    })
  })
})

describe('Codex 状态', () => {
  it('没装：写明怎么装，装好后在设置里登录', async () => {
    const status = await new CodexProvider({ env: { PATH: '/nonexistent' } }).status()
    expect(status).toMatchObject({ installed: false, problem: CODEX_INSTALL_HINT() })
    expect(status.problem).toContain('在设置里登录')
  })

  it('没登录：account/read 没有账号又要求登录；模型按页取完，隐藏的不列', async () => {
    const fake = fakeCodex(responder('t', 'u'))
    const provider = new CodexProvider({ env: { PATH: bin.dir }, spawn: fake.spawn })
    const status = await provider.status()
    expect(status).toMatchObject({
      installed: true,
      version: '0.169.0',
      loggedIn: false,
      problem: CODEX_LOGIN_HINT(),
      defaultModel: 'gpt-6.2-sol',
      models: [
        { id: 'gpt-6.2-sol', name: 'GPT-6.2-Sol', description: '常用' },
        { id: 'gpt-6-luna', name: 'GPT-6-Luna', description: '便宜' },
      ],
    })
    expect(fake.server.sent.find((message) => message.method === 'account/read')?.params).toEqual({})
    await provider.shutdown()
  })
})

describe('Codex 映射', () => {
  it('各种条目', () => {
    expect(
      codexThreadItem(
        {
          type: 'commandExecution',
          id: 'c',
          command: 'ls',
          aggregatedOutput: 'a\n',
          exitCode: 0,
          status: 'completed',
        },
        'completed',
      ),
    ).toEqual({ type: 'command', command: 'ls', output: 'a\n', exitCode: 0, status: 'completed' })
    expect(
      codexThreadItem(
        {
          type: 'fileChange',
          id: 'f',
          changes: [{ path: '/a', kind: { type: 'add' }, diff: '+x' }],
          status: 'declined',
        },
        'completed',
      ),
    ).toEqual({ type: 'file_change', changes: [{ path: '/a', kind: 'add', diff: '+x' }], status: 'declined' })
    expect(
      codexThreadItem(
        {
          type: 'fileChange',
          id: 'g',
          changes: [{ path: '/old.ts', kind: { type: 'update', move_path: '/new.ts' }, diff: '' }],
          status: 'completed',
        },
        'completed',
      ),
    ).toEqual({
      type: 'file_change',
      changes: [{ path: '/old.ts', movePath: '/new.ts', kind: 'update', diff: '' }],
      status: 'completed',
    })
    expect(
      codexThreadItem(
        {
          type: 'mcpToolCall',
          id: 'm',
          server: 'editor',
          tool: 'grab_frame',
          arguments: { frame: 10 },
          result: { content: [{ type: 'text', text: 'ok' }] },
          error: null,
          status: 'completed',
        },
        'completed',
      ),
    ).toMatchObject({ type: 'tool', name: 'editor/grab_frame', output: 'ok', status: 'completed' })
    expect(codexThreadItem({ type: 'userMessage', id: 'u' }, 'started')).toBeNull()
    expect(codexThreadItem({ type: 'reasoning', id: 'r', summary: [], content: [] }, 'started')).toBeNull()
  })

  it('计划', () => {
    expect(
      codexPlan({
        explanation: '分三步',
        plan: [
          { step: '读代码', status: 'completed' },
          { step: '改', status: 'inProgress' },
          { step: '验证', status: 'pending' },
        ],
      }),
    ).toEqual({
      type: 'plan',
      explanation: '分三步',
      steps: [
        { text: '读代码', status: 'completed' },
        { text: '改', status: 'in_progress' },
        { text: '验证', status: 'pending' },
      ],
    })
  })

  it('权限请求：批准给出请求的权限，拒绝回空权限', () => {
    const params = { permissions: { network: { enabled: true }, fileSystem: null }, reason: '要联网' }
    expect(codexApprovalRequest('item/permissions/requestApproval', params, undefined)).toMatchObject({
      kind: 'permissions',
      reason: '要联网',
    })
    expect(
      codexApprovalResponse('item/permissions/requestApproval', params, { decision: 'accept', feedback: null }),
    ).toEqual({ permissions: { network: { enabled: true } }, scope: 'turn' })
    expect(
      codexApprovalResponse('item/permissions/requestApproval', params, { decision: 'decline', feedback: null }),
    ).toEqual({ permissions: {}, scope: 'turn' })
    expect(
      codexApprovalResponse('item/commandExecution/requestApproval', {}, { decision: 'cancel', feedback: null }),
    ).toEqual({ decision: 'cancel' })
    expect(codexDeclineFeedback({ decision: 'decline', feedback: '  ' })).toBeNull()
    expect(codexDeclineFeedback({ decision: 'cancel', feedback: '为什么' })).toBeNull()
  })
})

describe('Codex 用插件的工具（MCP）', () => {
  const editor = {
    name: 'editor',
    url: 'http://127.0.0.1:9010/agent/mcp/editor',
    headers: { Authorization: 'Bearer t0ken' },
  }
  const expectedConfig = {
    'mcp_servers.editor': {
      url: editor.url,
      http_headers: editor.headers,
      default_tools_approval_mode: 'approve',
      startup_timeout_sec: CODEX_MCP_STARTUP_TIMEOUT_SEC,
      tool_timeout_sec: CODEX_MCP_TOOL_TIMEOUT_SEC,
    },
  }

  function openWithTools(
    fake: ReturnType<typeof fakeCodex>,
    recorded: ReturnType<typeof recordingSink>,
    providerSessionId: string | null,
  ) {
    const provider = new CodexProvider({ env: { PATH: bin.dir }, spawn: fake.spawn })
    const session = provider.open({
      threadId: 'thr',
      cwd: '/work/video',
      providerSessionId,
      resume: providerSessionId !== null,
      model: 'gpt-6.2-sol',
      permissionMode: 'supervised',
      mcpServers: [editor],
      instructions: LINK_NOTE,
      sink: recorded.sink,
    })
    return { provider, session }
  }

  it('thread/start 和 thread/resume 带上开发者说明（只读沙箱里照常用 apply_patch 改文件，视图链接怎么写），config 里配 mcp_servers.<插件 ID>，工具一律直接放行', async () => {
    const fake = fakeCodex(responder('cx-thread', 'cx-turn'))
    const { provider, session } = openWithTools(fake, recordingSink(), null)
    await session.startTurn({ turnId: 'turn_1', text: '截帧', model: 'gpt-6.2-sol', permissionMode: 'supervised' })
    const start = fake.server.sent.find((message) => message.method === 'thread/start')
    expect(start?.params).toEqual({
      cwd: '/work/video',
      model: 'gpt-6.2-sol',
      developerInstructions: codexDeveloperInstructions(LINK_NOTE, 'zh'),
      config: expectedConfig,
    })
    await provider.shutdown()

    const resumed = fakeCodex(responder('cx-thread', 'cx-turn'))
    const again = openWithTools(resumed, recordingSink(), 'cx-thread')
    await again.session.startTurn({
      turnId: 'turn_2',
      text: '再截',
      model: 'gpt-6.2-sol',
      permissionMode: 'supervised',
    })
    const resume = resumed.server.sent.find((message) => message.method === 'thread/resume')
    expect(resume?.params).toEqual({
      threadId: 'cx-thread',
      cwd: '/work/video',
      model: 'gpt-6.2-sol',
      developerInstructions: codexDeveloperInstructions(LINK_NOTE, 'zh'),
      config: expectedConfig,
    })
    await again.provider.shutdown()
  })

  const SKILLS = {
    pluginDir: '/data/agent-skills/abc',
    skillsRoot: '/data/agent-skills/abc/skills',
    skills: [
      {
        name: 'storyboard-design',
        description: '做设计时先读',
        file: '/data/agent-skills/abc/skills/storyboard-design/SKILL.md',
      },
    ],
  }

  function openWithSkills(
    fake: ReturnType<typeof fakeCodex>,
    skills: typeof SKILLS | null = SKILLS,
    provider = new CodexProvider({ env: { PATH: bin.dir }, spawn: fake.spawn }),
    threadId = 'thr',
  ) {
    const session = provider.open({
      threadId,
      cwd: '/work/video',
      providerSessionId: null,
      resume: false,
      model: 'gpt-6.2-sol',
      permissionMode: 'supervised',
      mcpServers: [],
      instructions: LINK_NOTE,
      skills,
      sink: recordingSink().sink,
    })
    return { provider, session }
  }

  it('开线程前把工作台的 skill 目录交给 Codex（skills/extraRoots/set），开发者说明里不列索引', async () => {
    const fake = fakeCodex(responder('cx-thread', 'cx-turn'))
    const { provider, session } = openWithSkills(fake)
    await session.startTurn({ turnId: 'turn_1', text: '设计', model: 'gpt-6.2-sol', permissionMode: 'supervised' })
    const methods = fake.server.sent.map((message) => message.method).filter(Boolean)
    expect(methods.indexOf('skills/extraRoots/set')).toBeLessThan(methods.indexOf('thread/start'))
    expect(fake.server.sent.find((message) => message.method === 'skills/extraRoots/set')?.params).toEqual({
      extraRoots: [SKILLS.skillsRoot],
    })
    const start = fake.server.sent.find((message) => message.method === 'thread/start')
    expect((start?.params as Fields | undefined)?.developerInstructions).toBe(
      codexDeveloperInstructions(LINK_NOTE, 'zh'),
    )
    await provider.shutdown()
  })

  it('skill 全删了时，新开的线程前把 Codex 的 skill 目录清空', async () => {
    const fake = fakeCodex(responder('cx-thread', 'cx-turn'))
    const { provider, session } = openWithSkills(fake)
    await session.startTurn({ turnId: 'turn_1', text: '设计', model: 'gpt-6.2-sol', permissionMode: 'supervised' })
    const bare = openWithSkills(fake, null, provider, 'thr2').session
    await bare.startTurn({ turnId: 'turn_2', text: '设计', model: 'gpt-6.2-sol', permissionMode: 'supervised' })
    const roots = fake.server.sent
      .filter((message) => message.method === 'skills/extraRoots/set')
      .map((message) => message.params)
    expect(roots).toEqual([{ extraRoots: [SKILLS.skillsRoot] }, { extraRoots: [] }])
    await provider.shutdown()
  })

  it('Codex 认不了 skill 目录时，在开发者说明后面列 skill 索引', async () => {
    const base = responder('cx-thread', 'cx-turn')
    const fake = fakeCodex((message) =>
      message.method === 'skills/extraRoots/set'
        ? new RpcFailure('unknown variant `skills/extraRoots/set`')
        : base(message),
    )
    const { provider, session } = openWithSkills(fake)
    await session.startTurn({ turnId: 'turn_1', text: '设计', model: 'gpt-6.2-sol', permissionMode: 'supervised' })
    const start = fake.server.sent.find((message) => message.method === 'thread/start')
    expect((start?.params as Fields | undefined)?.developerInstructions).toBe(
      codexDeveloperInstructions(`${LINK_NOTE}\n\n${skillIndexText(SKILLS.skills, 'zh')}`, 'zh'),
    )
    await provider.shutdown()
  })

  it('工作台的说明（视图链接怎么写）接在权限的开发者说明后面', () => {
    expect(codexDeveloperInstructions(undefined, 'zh')).toBe(codexSandboxNote('zh'))
    expect(codexDeveloperInstructions('关于回复里的链接：这个对话是 /t/thr。', 'zh')).toBe(
      `${codexSandboxNote('zh')}\n\n关于回复里的链接：这个对话是 /t/thr。`,
    )
  })

  it('没有插件工具时不带 config', () => {
    expect(codexMcpConfig([])).toEqual({})
  })

  it('自己的工具万一来要批准（elicitation）就直接接受；别的服务器的照旧回 method not found', async () => {
    const fake = fakeCodex(responder('cx-thread', 'cx-turn'))
    const recorded = recordingSink()
    const { provider, session } = openWithTools(fake, recorded, null)
    await session.startTurn({ turnId: 'turn_1', text: '截帧', model: 'gpt-6.2-sol', permissionMode: 'supervised' })
    const ours = await fake.server.request(7001, 'mcpServer/elicitation/request', {
      threadId: 'cx-thread',
      turnId: 'cx-turn',
      serverName: 'editor',
      mode: 'form',
      _meta: { codex_approval_kind: 'mcp_tool_call' },
      message: 'Allow editor/grab_frames?',
      requestedSchema: {
        type: 'object',
        properties: { persist: { type: 'boolean', default: false } },
      },
    })
    expect(ours).toEqual({ id: 7001, result: { action: 'accept', content: { persist: false }, _meta: null } })
    const theirs = await fake.server.request(7002, 'mcpServer/elicitation/request', {
      threadId: 'cx-thread',
      turnId: 'cx-turn',
      serverName: 'someone-else',
      mode: 'form',
      _meta: null,
      message: '?',
      requestedSchema: { type: 'object', properties: {} },
    })
    expect((theirs.error as Fields).code).toBe(-32601)
    expect(recorded.approvals).toEqual([])
    await provider.shutdown()
  })

  it('mcpToolCall 结束时把返回的图片存成引用', async () => {
    const fake = fakeCodex(responder('cx-thread', 'cx-turn'))
    const saved: ToolImageData[] = []
    const recorded = recordingSink()
    recorded.sink.image = (image) => {
      saved.push(image)
      return { hash: 'f'.repeat(64), mimeType: image.mimeType, caption: image.caption }
    }
    const { provider, session } = openWithTools(fake, recorded, null)
    await session.startTurn({ turnId: 'turn_1', text: '截帧', model: 'gpt-6.2-sol', permissionMode: 'supervised' })
    const jpeg = Buffer.from([0xff, 0xd8]).toString('base64')
    fake.server.notify('item/completed', {
      threadId: 'cx-thread',
      turnId: 'cx-turn',
      item: {
        type: 'mcpToolCall',
        id: 'call-1',
        server: 'editor',
        tool: 'grab_frames',
        status: 'completed',
        arguments: { frames: [0] },
        result: {
          content: [
            { type: 'text', text: '帧 0（0 秒）' },
            { type: 'image', data: jpeg, mimeType: 'image/jpeg' },
          ],
          structuredContent: null,
          _meta: null,
        },
        error: null,
      },
    })
    await until(() => recorded.items.get('call-1'))
    expect(saved).toEqual([{ mimeType: 'image/jpeg', data: jpeg, caption: '帧 0（0 秒）' }])
    expect(recorded.items.get('call-1')).toEqual({
      type: 'tool',
      name: 'editor/grab_frames',
      input: JSON.stringify({ frames: [0] }, null, 2),
      output: '帧 0（0 秒）',
      status: 'completed',
      images: [{ hash: 'f'.repeat(64), mimeType: 'image/jpeg', caption: '帧 0（0 秒）' }],
    })
    expect(codexToolImages({ type: 'commandExecution', id: 'x' })).toEqual([])
    await provider.shutdown()
  })
})

describe('Codex 插话', () => {
  function setup(steerReply: (message: Fields) => unknown) {
    const fixture = loadFixture('codex-turn.json')
    const { threadId, turnId } = threadAndTurn(fixture)
    const base = responder(threadId, turnId)
    const fake = fakeCodex((message) => (message.method === 'turn/steer' ? steerReply(message) : base(message)))
    const provider = new CodexProvider({ env: { PATH: bin.dir }, spawn: fake.spawn })
    const recorded = recordingSink()
    const session = provider.open({
      threadId: 'thr',
      cwd: '/work/video',
      providerSessionId: null,
      resume: false,
      model: 'gpt-6-luna',
      permissionMode: 'full-access',
      mcpServers: [],
      sink: recorded.sink,
    })
    return { fake, provider, session, recorded, threadId, turnId }
  }

  it('turn/steer 带上这一轮的 ID 和插话 ID，成功即送到', async () => {
    const { fake, provider, session, threadId, turnId } = setup(() => ({ turnId }))
    await session.startTurn({ turnId: 'turn_1', text: '改字幕', model: 'gpt-6-luna', permissionMode: 'full-access' })
    const image = { mimeType: 'image/jpeg', data: 'AAAA', path: '/data/media/a.jpg' }
    expect(await session.steer({ steerId: 'steer_1', text: '顺便改小', images: [image] })).toBe('delivered')
    const steer = fake.server.sent.find((message) => message.method === 'turn/steer')
    expect(steer?.params).toEqual({
      threadId,
      expectedTurnId: turnId,
      input: [
        { type: 'text', text: '顺便改小', text_elements: [] },
        { type: 'localImage', path: '/data/media/a.jpg' },
      ],
      clientUserMessageId: 'steer_1',
    })
    await provider.shutdown()
  })

  it('这一轮已经结束（no active turn to steer）算没送到', async () => {
    const { provider, session } = setup(() => new RpcFailure('no active turn to steer'))
    await session.startTurn({ turnId: 'turn_1', text: '改字幕', model: 'gpt-6-luna', permissionMode: 'full-access' })
    expect(await session.steer({ steerId: 'steer_1', text: '顺便改小', images: [] })).toBe('missed')
    await provider.shutdown()
  })

  it('没有进行中的一轮时直接算没送到', async () => {
    const { fake, provider, session } = setup(() => ({}))
    expect(await session.steer({ steerId: 'steer_1', text: '改', images: [] })).toBe('missed')
    expect(fake.server.sent.some((message) => message.method === 'turn/steer')).toBe(false)
    await provider.shutdown()
  })

  it('开一轮的消息带上图片：有文件路径用 localImage，没有就用 data URL', () => {
    expect(
      codexUserInput('看图', [
        { mimeType: 'image/png', data: 'AAAA', path: '/m/a.png' },
        { mimeType: 'image/jpeg', data: 'BBBB', path: null },
      ]),
    ).toEqual([
      { type: 'text', text: '看图', text_elements: [] },
      { type: 'localImage', path: '/m/a.png' },
      { type: 'image', url: 'data:image/jpeg;base64,BBBB' },
    ])
  })
})

describe('Codex 的设置', () => {
  interface FakeProcess {
    env: Record<string, string | undefined>
    args: string[]
    sent: Fields[]
    killed: boolean
    notify: (method: string, params: unknown) => void
  }

  function multiCodex() {
    const processes: FakeProcess[] = []
    let turns = 0
    const spawn = (
      _executable: string,
      env: Record<string, string | undefined>,
      handlers: RpcHandlers,
      args: string[],
    ): CodexProcess => {
      const proc: FakeProcess = { env, args, sent: [], killed: false, notify: () => {} }
      processes.push(proc)
      const rpc: JsonLineRpc = new JsonLineRpc((line) => {
        const message = JSON.parse(line) as Fields
        proc.sent.push(message)
        if (!message.method || message.id === undefined) return
        const result =
          message.method === 'thread/start'
            ? { thread: { id: 'cdx-thread' } }
            : message.method === 'turn/start'
              ? { turn: { id: `cdx-turn-${++turns}` } }
              : message.method === 'account/read'
                ? {
                    account: { type: 'chatgpt', email: 'owner@example.com', planType: 'plus' },
                    requiresOpenaiAuth: true,
                  }
                : message.method === 'model/list'
                  ? {
                      data: [
                        {
                          model: 'gpt-mini',
                          displayName: 'GPT mini',
                          supportedReasoningEfforts: [{ reasoningEffort: 'medium' }, { reasoningEffort: 'low' }],
                          defaultReasoningEffort: 'medium',
                        },
                        {
                          model: 'gpt-sol',
                          displayName: 'GPT Sol',
                          supportedReasoningEfforts: [{ reasoningEffort: 'low' }, { reasoningEffort: 'high' }],
                          defaultReasoningEffort: 'high',
                          serviceTiers: [{ id: 'priority', name: 'Fast', description: '' }],
                        },
                      ],
                      nextCursor: null,
                    }
                  : {}
        void Promise.resolve().then(() => rpc.receive(JSON.stringify({ id: message.id, result })))
      }, handlers)
      proc.notify = (method, params) => rpc.receive(JSON.stringify({ method, params }))
      return {
        rpc,
        exited: new Promise(() => {}),
        kill: () => {
          proc.killed = true
        },
      }
    }
    return { processes, spawn }
  }

  function configured(variables: { name: string; value: string }[] = [], launch: string[] = []): CodexConfig {
    return buildSessionConfig({
      provider: 'codex',
      command: 'codex',
      configDir: null,
      launchArgs: launch,
      variables,
      base: { PATH: bin.dir },
      generation: 0,
    })
  }

  function session(provider: CodexProvider, threadId: string, providerSessionId: string | null = null) {
    const recorded = recordingSink()
    const opened = provider.open({
      threadId,
      cwd: '/work/video',
      providerSessionId,
      resume: providerSessionId !== null,
      model: 'gpt-mini',
      permissionMode: 'supervised',
      mcpServers: [],
      sink: recorded.sink,
    })
    return { opened, recorded }
  }

  function complete(proc: FakeProcess, turnId: string, threadId = 'cdx-thread') {
    proc.notify('turn/completed', { threadId, turn: { id: turnId, status: 'completed' } })
  }

  it('启动参数接在 app-server 后面，环境变量带给进程', async () => {
    const fake = multiCodex()
    const provider = new CodexProvider({
      spawn: fake.spawn,
      config: () => configured([{ name: 'OPENAI_BASE_URL', value: 'https://proxy.test' }], ['-c', 'x=1']),
    })
    await provider.connection()
    expect(fake.processes[0].args).toEqual(['app-server', '-c', 'x=1'])
    expect(fake.processes[0].env).toMatchObject({ OPENAI_BASE_URL: 'https://proxy.test' })
    await provider.shutdown()
  })

  it('会话配置变了：下一轮在新进程上 thread/resume，会话里说明；旧进程没有进行中的一轮就停掉', async () => {
    const fake = multiCodex()
    const current = { config: configured() }
    const provider = new CodexProvider({ spawn: fake.spawn, config: () => current.config })
    const { opened, recorded } = session(provider, 'thr')
    await opened.startTurn({ turnId: 'turn_1', text: '一', model: 'gpt-mini', permissionMode: 'supervised' })
    complete(fake.processes[0], 'cdx-turn-1')
    await until(() => recorded.outcomes.length === 1)

    await opened.startTurn({ turnId: 'turn_2', text: '二', model: 'gpt-mini', permissionMode: 'supervised' })
    expect(fake.processes).toHaveLength(1)
    complete(fake.processes[0], 'cdx-turn-2')
    await until(() => recorded.outcomes.length === 2)

    current.config = configured([{ name: 'OPENAI_API_KEY', value: 'sk-test' }])
    await opened.startTurn({ turnId: 'turn_3', text: '三', model: 'gpt-mini', permissionMode: 'supervised' })
    expect(fake.processes).toHaveLength(2)
    expect(fake.processes[0].killed).toBe(true)
    expect(fake.processes[1].env).toMatchObject({ OPENAI_API_KEY: 'sk-test' })
    expect(fake.processes[1].sent.find((message) => message.method === 'thread/resume')?.params).toMatchObject({
      threadId: 'cdx-thread',
    })
    expect([...recorded.items.values()]).toContainEqual({ type: 'notice', tone: 'info', text: CODEX_REOPEN_NOTICE() })
    complete(fake.processes[1], 'cdx-turn-3')
    await until(() => recorded.outcomes.length === 3)
    expect(recorded.outcomes.every((outcome) => outcome.status === 'completed')).toBe(true)
    await provider.shutdown()
  })

  it('旧进程上还有进行中的一轮：等它做完再停，这一轮照常完成', async () => {
    const fake = multiCodex()
    const current = { config: configured() }
    const provider = new CodexProvider({ spawn: fake.spawn, config: () => current.config })
    const first = session(provider, 'thr-a')
    await first.opened.startTurn({ turnId: 'turn_a', text: 'a', model: 'gpt-mini', permissionMode: 'supervised' })

    current.config = configured([{ name: 'X', value: '1' }])
    const second = session(provider, 'thr-b', 'cdx-other')
    await second.opened.startTurn({ turnId: 'turn_b', text: 'b', model: 'gpt-mini', permissionMode: 'supervised' })
    expect(fake.processes).toHaveLength(2)
    expect(fake.processes[0].killed).toBe(false)

    complete(fake.processes[0], 'cdx-turn-1')
    await until(() => first.recorded.outcomes.length === 1)
    expect(first.recorded.outcomes).toEqual([{ status: 'completed' }])
    expect(fake.processes[0].killed).toBe(true)
    expect(fake.processes[1].killed).toBe(false)
    await provider.shutdown()
  })

  it('推理强度：模型报了支持哪几档时，不支持的这档不传，会话里说明；支持的照传', async () => {
    const fake = multiCodex()
    const provider = new CodexProvider({ spawn: fake.spawn, config: () => configured() })
    const status = await provider.status()
    expect(status.account).toEqual({ email: 'owner@example.com', plan: 'plus' })
    expect(status.models[0]).toEqual({
      id: 'gpt-mini',
      name: 'GPT mini',
      description: null,
      efforts: ['low', 'medium'],
      defaultEffort: 'medium',
      fast: false,
      ultracode: false,
    })
    expect(status.models[1]).toMatchObject({ id: 'gpt-sol', efforts: ['low', 'high'], fast: true })
    const { opened, recorded } = session(provider, 'thr')
    const start = (turnId: string, effort: string) =>
      opened.startTurn({
        turnId,
        text: turnId,
        model: 'gpt-mini',
        permissionMode: 'supervised',
        traits: { effort, fast: true, ultracode: true },
      })
    await start('turn_1', 'xhigh')
    const first = fake.processes[0].sent.filter((message) => message.method === 'turn/start')
    expect(first[0].params).not.toHaveProperty('effort')
    expect(first[0].params).not.toHaveProperty('serviceTier')
    expect(first[0].params).not.toHaveProperty('serviceTierForTurn')
    expect([...recorded.items.values()]).toContainEqual({
      type: 'notice',
      tone: 'info',
      text: codexEffortNotice('xhigh', 'gpt-mini'),
    })
    complete(fake.processes[0], 'cdx-turn-1')
    await until(() => recorded.outcomes.length === 1)
    await start('turn_2', 'low')
    const second = fake.processes[0].sent.filter((message) => message.method === 'turn/start')
    expect(second[1].params).toMatchObject({ effort: 'low' })
    expect(fake.processes).toHaveLength(1)
    await provider.shutdown()
  })

  it('速度：模型报了快速档时，每一轮用 serviceTierForTurn 写明这一轮的档，关着时是标准档', async () => {
    const fake = multiCodex()
    const provider = new CodexProvider({ spawn: fake.spawn, config: () => configured() })
    await provider.status()
    const { opened, recorded } = session(provider, 'thr')
    const start = (turnId: string, fast: boolean) =>
      opened.startTurn({
        turnId,
        text: turnId,
        model: 'gpt-sol',
        permissionMode: 'supervised',
        traits: { effort: null, fast, ultracode: true },
      })
    await start('turn_1', false)
    complete(fake.processes[0], 'cdx-turn-1')
    await until(() => recorded.outcomes.length === 1)
    await start('turn_2', true)
    const turns = fake.processes[0].sent.filter((message) => message.method === 'turn/start')
    expect(turns[0].params).toMatchObject({ serviceTierForTurn: CODEX_STANDARD_TIER })
    expect(turns[0].params).not.toHaveProperty('effort')
    expect(turns[1].params).toMatchObject({ serviceTierForTurn: 'priority' })
    expect(turns.every((turn) => !('serviceTier' in (turn.params as Fields)))).toBe(true)
    await provider.shutdown()
  })

  it('快速档：认 serviceTiers 里的 priority 或 fast，旧版的 additionalSpeedTiers 也认；只有更贵的档不算', () => {
    expect(codexFastTier({ serviceTiers: [{ id: 'priority', name: 'Fast' }] })).toBe('priority')
    expect(codexFastTier({ additionalSpeedTiers: ['fast'] })).toBe('fast')
    expect(codexFastTier({ serviceTiers: [{ id: 'ultrafast', name: 'Ultrafast' }] })).toBeNull()
    expect(codexFastTier({})).toBeNull()
  })

  it('账号：ChatGPT 取邮箱和套餐，API key 只写 API key', () => {
    expect(codexAccount({ account: { type: 'chatgpt', email: 'a@b.c', planType: 'pro' } })).toEqual({
      email: 'a@b.c',
      plan: 'pro',
    })
    expect(codexAccount({ account: { type: 'apiKey' } })).toEqual({ email: null, plan: 'API key' })
    expect(codexAccount({ account: null })).toBeNull()
  })
})

describe('Codex 启动等回填（0163）', () => {
  const timing = { quietMs: 1_000, maxMs: 3_000, preparingMs: 20, pollMs: 5, respawnMs: 10 }
  const context = (sink: AgentSink) => ({
    threadId: 'thr',
    cwd: '/work/video',
    providerSessionId: null,
    resume: false,
    model: 'gpt-6-luna',
    permissionMode: 'full-access' as const,
    mcpServers: [],
    sink,
  })

  it('initialize 回得慢：状态先写"准备中"，这一轮写"Codex 准备中"，好了接着跑、不判失败', async () => {
    let release = () => {}
    const ready = new Promise<void>((resolve) => {
      release = resolve
    })
    const base = responder('thread-1', 'turn-1')
    const fake = fakeCodex((message) => (message.method === 'initialize' ? ready.then(() => ({})) : base(message)))
    let changes = 0
    const provider = new CodexProvider({
      env: { PATH: bin.dir },
      spawn: fake.spawn,
      startupTiming: timing,
      onChange: () => changes++,
    })
    const recorded = recordingSink()
    const session = provider.open(context(recorded.sink))
    let told = 0
    const turn = session.startTurn({
      turnId: 'turn_1',
      text: 'hi',
      model: 'gpt-6-luna',
      permissionMode: 'full-access',
      onPreparing: () => told++,
    })
    await until(() => recorded.items.get('notice:turn_1:preparing'))
    expect(told).toBe(1)
    expect(recorded.items.get('notice:turn_1:preparing')).toMatchObject({ type: 'notice', text: 'Codex 准备中' })
    const status = await provider.status({ refresh: true })
    expect(status.preparing).toBe('Codex 正在整理本机会话记录（首次或升级后），可能要几分钟')
    expect(status.problem).toBeNull()
    expect(changes).toBeGreaterThan(0)
    release()
    await turn
    expect(recorded.items.get('notice:turn_1:preparing')).toMatchObject({ text: 'Codex 准备好了' })
    expect(fake.server.sent.some((message) => message.method === 'turn/start')).toBe(true)
    expect(recorded.outcomes).toEqual([])
    expect(fake.server.spawns).toBe(1)
    const after = await provider.status()
    expect(after.preparing).toBeUndefined()
    await provider.shutdown()
  })

  it('同一个 CODEX_HOME 同时只起一个：另一份配置等正在启动的那个起好再起', async () => {
    let release = () => {}
    const ready = new Promise<void>((resolve) => {
      release = resolve
    })
    let spawnedBeforeReady = 0
    let initialized = false
    const fake = fakeCodex((message) => {
      if (message.method !== 'initialize') return {}
      return ready.then(() => {
        initialized = true
        return {}
      })
    })
    const spawn: typeof fake.spawn = (...args) => {
      if (!initialized) spawnedBeforeReady++
      return fake.spawn(...args)
    }
    const provider = new CodexProvider({ env: { PATH: bin.dir }, spawn, startupTiming: timing })
    const config = provider.config()
    const first = provider.connect({ ...config, fingerprint: 'a' })
    const second = provider.connect({ ...config, fingerprint: 'b' })
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(spawnedBeforeReady).toBe(1)
    release()
    await Promise.all([first, second])
    expect(fake.server.spawns).toBe(2)
    await provider.shutdown()
  })

  it('状态检查拿到的连接用完前不被换掉：先起的检查和后到的一轮同时等，检查起好后不会被当成旧的停掉', async () => {
    let release = () => {}
    const ready = new Promise<void>((resolve) => {
      release = resolve
    })
    const fake = fakeCodex((message) => (message.method === 'initialize' ? ready.then(() => ({})) : {}))
    const kills: number[] = []
    const spawn: typeof fake.spawn = (...args) => {
      const process = fake.spawn(...args)
      const index = fake.server.spawns
      return { ...process, kill: () => kills.push(index) }
    }
    const provider = new CodexProvider({ env: { PATH: bin.dir }, spawn, startupTiming: timing })
    const config = provider.config()
    const probing = provider.connect({ ...config, fingerprint: 'probe' }, {}, undefined, true)
    const turn = provider.connect({ ...config, fingerprint: 'turn' })
    release()
    const held = await probing
    expect(kills).toEqual([])
    await turn
    expect(kills).toEqual([])
    held.holds = 0
    provider.sweep()
    expect(kills).toEqual([1])
    await provider.shutdown()
  })

  it('等别人的回填租约超过上限：这一轮失败，归"助手启动失败"，标题写原因，详情是 Codex 原话', async () => {
    const spawn = (): CodexProcess => {
      const rpc = new JsonLineRpc(() => {}, { notification: () => {}, request: async () => ({}) })
      const line = 'Error: timed out waiting for state db backfill at /h after 30s (status: running)'
      let exit = (_: string) => {}
      const exited = new Promise<string>((resolve) => {
        exit = resolve
      })
      setTimeout(() => {
        rpc.close(new Error(line))
        exit(line)
      }, 5)
      return { rpc, exited, kill: () => {}, tail: () => line, onOutput: () => () => {}, end: () => {} }
    }
    const provider = new CodexProvider({ env: { PATH: bin.dir }, spawn, startupTiming: { ...timing, maxMs: 60 } })
    const recorded = recordingSink()
    const session = provider.open(context(recorded.sink))
    const error = await session
      .startTurn({ turnId: 'turn_1', text: 'hi', model: 'gpt-6-luna', permissionMode: 'full-access' })
      .catch((e) => e)
    expect(error.failure).toMatchObject({ kind: 'startup', retryable: false })
    expect(error.failure.reason).toContain('另一个 Codex 进程在整理本机会话记录')
    expect(error.message).toContain('timed out waiting for state db backfill')
    expect(recorded.items.get('notice:turn_1:preparing')).toMatchObject({ text: 'Codex 准备中' })
    const status = await provider.status()
    expect(status.problem).toContain('另一个 Codex 进程在整理本机会话记录')
    await provider.shutdown()
  })

  it('按 stderr 认出常见原因', () => {
    expect(codexStartupFailure('exited', 'Error: database is locked').failure.reason).toContain('占着')
    expect(
      codexStartupFailure('exited', 'Codex detected a damaged local database, moved it into a backup folder').failure
        .reason,
    ).toContain('损坏')
    expect(codexStartupFailure('quiet', 'WARNING: x').failure.reason).toContain('60 秒没有动静')
    expect(codexStartupFailure('tooLong', '').failure.reason).toContain('10 分钟')
    expect(codexStartupFailure('exited', 'boom').error).toBe(
      'Codex 启动时退出了：点“重新检查”重试，还不行看详情里的报错\nboom',
    )
  })
})

describe('起标题的临时会话', () => {
  const SCHEMA = { type: 'object' }
  const shot = {
    model: 'm-mini',
    effort: 'low',
    prompt: '起标题',
    schema: SCHEMA,
    cwd: '/data/titles',
    timeoutMs: 2000,
  }

  it('临时、只读、不批准；带 outputSchema 和推理强度；服务端要批准一律拒绝；读最后一条助手消息，结束后退订', async () => {
    const fake = fakeCodex((message) => {
      if (message.method === 'thread/start') return { thread: { id: 'title-thread' } }
      if (message.method === 'turn/start') return { turn: { id: 'title-turn' } }
      return {}
    })
    const provider = new CodexProvider({ env: { PATH: bin.dir }, spawn: fake.spawn })
    const result = provider.oneShot(shot)
    await until(() => fake.server.sent.find((message) => message.method === 'turn/start'))
    const start = fake.server.sent.find((message) => message.method === 'thread/start')
    expect(start?.params).toEqual({
      cwd: '/data/titles',
      model: 'm-mini',
      ephemeral: true,
      threadSource: 'thread_title',
      sandbox: 'read-only',
      approvalPolicy: 'never',
    })
    const turn = fake.server.sent.find((message) => message.method === 'turn/start')
    expect(turn?.params).toMatchObject({
      threadId: 'title-thread',
      model: 'm-mini',
      effort: 'low',
      outputSchema: SCHEMA,
    })
    const declined = await fake.server.request(900, 'item/commandExecution/requestApproval', {
      threadId: 'title-thread',
      itemId: 'x',
    })
    expect(declined.result).toEqual({ decision: 'decline' })
    fake.server.notify('item/agentMessage/delta', { threadId: 'title-thread', itemId: 'a1', delta: '{"title":"开场' })
    fake.server.notify('item/agentMessage/delta', { threadId: 'title-thread', itemId: 'a1', delta: '动效"}' })
    fake.server.notify('item/completed', { threadId: 'title-thread', item: { id: 'a1', type: 'agentMessage' } })
    fake.server.notify('turn/completed', { threadId: 'title-thread', turn: { id: 'title-turn', status: 'completed' } })
    expect(await result).toBe('{"title":"开场动效"}')
    await until(() => fake.server.sent.find((message) => message.method === 'thread/unsubscribe'))
    await provider.shutdown()
  })

  it('这一轮失败就报错；超时打断这一轮', async () => {
    const fake = fakeCodex((message) => {
      if (message.method === 'thread/start') return { thread: { id: 'title-thread' } }
      if (message.method === 'turn/start') return { turn: { id: 'title-turn' } }
      return {}
    })
    const provider = new CodexProvider({ env: { PATH: bin.dir }, spawn: fake.spawn })
    const failing = provider.oneShot(shot)
    await until(() => fake.server.sent.find((message) => message.method === 'turn/start'))
    fake.server.notify('turn/completed', {
      threadId: 'title-thread',
      turn: { id: 'title-turn', status: 'failed', error: { message: 'usage limit' } },
    })
    await expect(failing).rejects.toThrow('usage limit')
    await expect(provider.oneShot({ ...shot, timeoutMs: 50 })).rejects.toThrow()
    await until(() => fake.server.sent.find((message) => message.method === 'turn/interrupt'))
    await provider.shutdown()
  })
})
