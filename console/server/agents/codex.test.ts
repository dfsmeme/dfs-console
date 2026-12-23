import {
  chmodSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ApprovalRequest, ThreadItem } from '../../shared/api.ts'
import { openDataDir } from '../db.ts'
import { deferred } from '../deferred.ts'
import { EventHub } from '../events.ts'
import { SecretStore } from '../secrets.ts'
import { grantedTestProject } from '../test-fixtures/remote-project.ts'
import { addProject, makeVideoRepo, startTestConsole, tempDir, until, writeText } from '../testing.ts'
import { Conversations } from '../threads/conversations.ts'
import {
  CODEX_INSTALL_HINT,
  CODEX_LOGIN_HINT,
  CODEX_REOPEN_NOTICE,
  CODEX_STANDARD_TIER,
  type CodexAuthSource,
  CodexProvider,
  codexAccount,
  codexEffortNotice,
  codexFastTier,
  codexStartupFailure,
  codexUserInput,
} from './codex.ts'
import { CodexAuth } from './codex-auth.ts'
import { CodexLocalLogin, visibleProviders } from './codex-local.ts'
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
import { CodexTestLogin } from './codex-test-login.ts'
import { codexDeveloperInstructions, codexSandboxNote } from './modes.ts'
import { skillIndexText } from './skills.ts'

const LINK_NOTE = '关于回复里的链接：这个对话是 /t/thr。'

import { buildSessionConfig, type CodexConfig } from './session-config.ts'
import type { AgentSink, ApprovalAnswer, SessionContext, ToolImageData, TurnOutcome } from './types.ts'

type Fields = Record<string, unknown>
type Recorded = { notification?: string; request?: string; params: Fields }

function loadFixture(name: string) {
  return JSON.parse(readFileSync(new URL(`../test-fixtures/agents/${name}`, import.meta.url), 'utf8')) as Recorded[]
}

class RpcFailure {
  readonly message: string
  readonly code: number
  constructor(message: string, code = -32600) {
    this.code = code
    this.message = message
  }
}

interface FakeServer {
  sent: Fields[]
  exit?: (detail: string) => void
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
                ? { id: message.id, error: { code: result.code, message: result.message } }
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
    const exited = new Promise<string>((resolve) => {
      server.exit = resolve
    })
    return { rpc, exited, kill: () => rpc.close(new Error('process killed')) }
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

function codexContext(sink: AgentSink): SessionContext {
  return {
    threadId: 'thr',
    cwd: '/work/video',
    providerSessionId: null,
    resume: false,
    model: 'gpt-6-luna',
    permissionMode: 'supervised',
    mcpServers: [],
    sink,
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

  it('原轮只采样一次，换轮和登录变化时取消，旧进程明确不支持后不再尝试', async () => {
    let source = 'first'
    const late = deferred<Fields>()
    const fake = fakeCodex((message) => {
      if (message.method !== 'thread/sample') return responder('native', source)(message)
      if (source === 'pending' || source === 'switch') return late.promise
      if (source === 'failed') return new RpcFailure('unavailable')
      if (source === 'missing') return new RpcFailure('not implemented', -32601)
      return { sourceTurnId: source === 'stale' ? 'first' : source, text: source === 'empty' ? null : '拆分镜' }
    })
    const auth = new CodexAuth({ secrets: new SecretStore(join(bin.dir, 'secrets')) })
    auth.setApiKey('fixture')
    const provider = new CodexProvider({ env: { PATH: bin.dir }, spawn: fake.spawn, auth })
    const predictionInvalidated = vi.fn()
    const session = provider.open(codexContext({ ...recordingSink().sink, predictionInvalidated }))
    const samples = () => fake.server.sent.filter((m) => m.method === 'thread/sample')
    const run = async (id: string) => {
      source = id
      await session.startTurn({ turnId: id, text: '整理口播', model: 'gpt-6-luna', permissionMode: 'supervised' })
      fake.server.notify('turn/completed', { threadId: 'native', turn: { id, status: 'completed' } })
      return session.predict?.(id, () => true)
    }
    expect(await run('first')).toBe('拆分镜')
    expect(samples()[0].params).toMatchObject({
      threadId: 'native',
      expectedTurnId: 'first',
      disableMcp: true,
      interruptOnCancel: true,
      effort: 'low',
      threadSource: 'composer_predictions',
      turnTrigger: 'composer_predictions',
      responsesapiClientMetadata: { generation_trigger: 'composer_prediction' },
      prompt: expect.stringContaining('NO_PREDICTION'),
    })
    auth.setApiKey('changed')
    expect(session.predictionCurrent?.('first')).toBe(false)
    expect(await session.predict?.('first', () => true)).toBeNull()
    auth.setApiKey('fixture')
    const pending = run('pending')
    await until(() => samples().length === 2)
    expect(await run('empty')).toBeNull()
    expect(await pending).toBeNull()
    const switching = run('switch')
    await until(() => samples().length === 4)
    provider.disconnect('remote')
    expect(await switching).toBeNull()
    expect(predictionInvalidated).toHaveBeenLastCalledWith('switch')
    expect(fake.server.sent.filter((m) => m.method === 'thread/sample/cancel').map((m) => m.params)).toEqual([
      { requestId: samples()[1].id },
      { requestId: samples()[3].id },
    ])
    late.resolve({ sourceTurnId: 'switch', text: '旧账号的建议' })
    for (const id of ['failed', 'stale', 'missing', 'skip']) expect(await run(id)).toBeNull()
    expect(samples().map((m) => (m.params as Fields).expectedTurnId)).toEqual([
      'first',
      'pending',
      'empty',
      'switch',
      'failed',
      'stale',
      'missing',
    ])
    expect(fake.server.spawns).toBe(1)
    await provider.shutdown()
  })

  it('命令：开会话、开一轮、批准往返，最后这一轮完成', async () => {
    const fixture = loadFixture('codex-turn.json')
    const { threadId, turnId } = threadAndTurn(fixture)
    const fake = fakeCodex(responder(threadId, turnId))
    const provider = new CodexProvider({ env: { PATH: bin.dir }, spawn: fake.spawn })
    const recorded = recordingSink()
    const session = provider.open(codexContext(recorded.sink))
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
    const session = provider.open({ ...codexContext(recorded.sink), providerSessionId: threadId, resume: true })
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
    const session = provider.open({ ...codexContext(recorded.sink), permissionMode: 'full-access' })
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
    const session = provider.open(codexContext(recorded.sink))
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
    const answer = deferred<ApprovalAnswer>()
    const approval = vi.spyOn(recorded.sink, 'approval').mockReturnValue(answer.promise)
    const reply = fake.server.request(900, 'item/commandExecution/requestApproval', {
      threadId,
      turnId,
      itemId: 'exec-3',
      command: 'git status',
    })
    const [, , signal] = await until(() => approval.mock.calls[0])
    expect(signal?.aborted).toBe(false)
    const stopping = session.stop()
    const interrupt = await until(() => fake.server.sent.find((message) => message.method === 'turn/interrupt'))
    expect(interrupt.params).toEqual({ threadId, turnId })
    expect.soft(signal?.aborted).toBe(true)
    answer.resolve({ decision: 'cancel', feedback: null })
    expect((await reply).result).toEqual({ decision: 'cancel' })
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
    expect(recorded.outcomes).toEqual([])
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
        const outcomes = () =>
          chats.store
            .eventsAfter(id, 0)
            .filter(
              (event) => event.kind === 'turn' && ['completed', 'failed', 'interrupted'].includes(event.data.type),
            )
        expect(outcomes()).toHaveLength(1)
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
        expect(outcomes()[0].data).toMatchObject({ type: 'failed' })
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
    const session = provider.open(codexContext(recorded.sink))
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

describe('本机 Codex 登录（0127）', () => {
  const threadId = '01a29492-332e-7c62-87db-882c92f386d3'
  function setup() {
    const data = join(bin.dir, 'data')
    const db = openDataDir(data)
    const managed = new CodexLocalLogin(db, data)
    const config = buildSessionConfig({
      provider: 'codex',
      command: 'codex',
      configDir: join(bin.dir, 'official'),
      base: { PATH: bin.dir },
      launchArgs: [],
      variables: [
        { name: 'ACCESS_TOKEN', value: 'fixture' },
        { name: 'openai_api_key', value: 'fixture' },
      ],
      generation: 0,
    })
    mkdirSync(join(bin.dir, 'official'))
    return { db, data, managed, config }
  }

  it('只在本机显示授权，原订阅失效也能派生。新一轮重新核对账号，缺失、换号和非 ChatGPT 均不发出', async () => {
    const { db, data, managed, config } = setup()
    let account: unknown = { type: 'chatgpt', email: 'user@example.invalid', planType: 'plus' }
    const base = responder('cx', 'turn')
    const { spawn, server } = fakeCodex((message) => {
      if (message.method === 'account/read') return { account }
      if (message.method === 'thread/read') return { thread: { id: threadId, modelProvider: 'openai_chatgpt_plan' } }
      if (message.method === 'thread/fork')
        return { thread: { id: 'cx', modelProvider: 'openai' }, modelProvider: 'openai' }
      return base(message)
    })
    const localCodex = new CodexProvider({ managed, spawn, config: () => config })
    const provider = new CodexProvider({ localCodex, spawn, env: { PATH: bin.dir } })
    try {
      expect(provider.localSelected).toBe(false)
      managed.select(true)
      const status = await provider.status()
      expect(status.codexLocal?.status?.loggedIn).toBe(true)
      expect(visibleProviders([status], false)[0].codexLocal).toBeUndefined()
      expect(new CodexLocalLogin(db, data).selected).toBe(true)
      const { sink, sessions } = recordingSink()
      const session = localCodex.open({
        ...codexContext(sink),
        resume: true,
        providerSessionId: threadId,
        codexLocalOnly: true,
      })
      const request = { turnId: 't', model: 'gpt-6-luna', text: '继续', permissionMode: 'supervised' as const }
      await session.startTurn(request)
      expect(sessions).toEqual(['cx'])
      const env = server.env.at(-1)
      expect(env).toMatchObject({ CODEX_HOME: config.configDir, CODEX_SQLITE_HOME: join(data, 'codex-local-state') })
      expect(env).not.toHaveProperty('ACCESS_TOKEN')
      expect(env).not.toHaveProperty('openai_api_key')
      server.notify('turn/completed', { threadId: 'cx', turn: { id: 'turn', status: 'completed' } })
      const sent = server.sent.length
      expect(session.predictionCurrent?.('t')).toBe(true)
      expect(await session.predict?.('t', () => true)).toBeNull()
      expect(server.sent).toHaveLength(sent)
      server.notify('account/updated', { authMode: null })
      expect(session.predictionCurrent?.('t')).toBe(false)
      for (account of [null, { type: 'apiKey' }, { type: 'chatgpt', email: 'other@example.invalid' }]) {
        await expect(session.startTurn(request)).rejects.toThrow(/本机/)
      }
      managed.select(false)
      await expect(session.startTurn(request)).rejects.toThrow(/本机/)
      expect(server.sent.filter((m) => m.method === 'turn/start')).toHaveLength(1)
      expect(server.sent.filter((m) => m.method === 'thread/fork')).toHaveLength(1)
      expect(server.sent.some((m) => m.method === 'account/logout')).toBe(false)
    } finally {
      await provider.shutdown()
      db.close()
    }
  })

  it.each(['续接', '停止', '换号', '其他写者', '超时'])(
    '本机换轮只等自己持有原记录的进程退出：%s',
    async (scenario) => {
      const { db, managed, config } = setup()
      managed.select(true)
      let email = 'user@example.invalid'
      let locked = scenario === '其他写者'
      const thread = { id: threadId, modelProvider: 'openai' }
      const base = responder(threadId, 'turn')
      const { server, spawn } = fakeCodex((message) => {
        if (message.method === 'account/read') return { account: { type: 'chatgpt', email } }
        if (message.method === 'thread/read') return { thread }
        if (message.method === 'thread/resume' && locked) return new RpcFailure('already has an active writer')
        if (message.method === 'thread/start' || message.method === 'thread/resume')
          return { thread, modelProvider: 'openai' }
        return base(message)
      })
      const retiring = deferred()
      const provider = new CodexProvider({
        managed,
        config: () => config,
        spawn: (executable, env, handlers) => {
          const process = spawn(executable, env, handlers)
          return {
            ...process,
            kill: () => {
              retiring.resolve()
              process.kill()
            },
          }
        },
      })
      const { sink, sessions, outcomes } = recordingSink()
      const session = provider.open({ ...codexContext(sink), codexLocalOnly: true })
      const beforeSend = vi.fn()
      const send = (turnId: string) =>
        session.startTurn({ turnId, model: 'gpt-6-luna', text: turnId, permissionMode: 'supervised', beforeSend })
      const calls = (name: string) => server.sent.filter((message) => message.method === name)
      try {
        await send('first')
        const exit = server.exit
        server.notify('turn/completed', { threadId, turn: { id: 'turn', status: 'completed' } })
        if (scenario === '超时') vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
        const next = send('second')
        await retiring.promise
        expect(calls('thread/resume')).toHaveLength(0)
        if (scenario === '停止') {
          await session.stop()
          await next
          expect(outcomes.map((o) => o.status)).toEqual(['completed', 'interrupted'])
          expect(calls('thread/resume')).toHaveLength(0)
        } else if (scenario === '超时') {
          const rejected = expect(next).rejects.toThrow(/原 Codex 会话/)
          await vi.advanceTimersByTimeAsync(20_001)
          await rejected
          expect(calls('thread/resume')).toHaveLength(0)
        } else {
          if (scenario === '换号') email = 'other@example.invalid'
          exit?.('')
          if (scenario === '续接') await next
          else await expect(next).rejects.toThrow(scenario === '换号' ? /本机/ : /原 Codex 会话/)
          expect(calls('thread/resume')).toMatchObject([{ params: { threadId } }])
        }
        expect(beforeSend).toHaveBeenCalledTimes(scenario === '续接' ? 2 : 1)
        expect(calls('turn/start')).toHaveLength(scenario === '续接' ? 2 : 1)
        if (scenario === '其他写者') {
          locked = false
          await send('third')
          expect(calls('thread/resume')).toHaveLength(2)
          expect(calls('turn/start')).toHaveLength(2)
          expect(JSON.stringify(calls('turn/start')[1].params)).toContain('third')
        }
        expect(sessions).toEqual([threadId])
      } finally {
        vi.useRealTimers()
        await provider.shutdown()
        db.close()
      }
    },
  )

  it('只接续 ID 匹配的私有记录，不覆盖已存在的文件或导入其他会话', async () => {
    const { db, data, managed, config } = setup()
    const day = join('sessions', '2026', '12', '21')
    const name = `rollout-2026-12-21T01-48-59-${threadId}.jsonl`
    const source = join(data, 'codex-home', day, name)
    const dest = join(bin.dir, 'official', day, name)
    const header = JSON.stringify({ type: 'session_meta', payload: { session_id: threadId } })
    try {
      writeText(source, JSON.stringify({ type: 'session_meta', payload: { id: 'other', parent: { id: threadId } } }))
      writeText(join(data, 'codex-home', day, 'other.jsonl'), header)
      expect(await managed.importSession(config, threadId, true)).toBe(false)
      writeText(source, header)
      const adjacent = join('sessions', '2026', '12', '20', name.replace('21T', '20T'))
      for (const root of [join(data, 'codex-home'), join(bin.dir, 'official')]) {
        const duplicate = join(root, adjacent)
        writeText(duplicate, header)
        expect(await managed.importSession(config, threadId, true)).toBe(false)
        rmSync(duplicate)
      }
      expect(await managed.importSession(config, threadId, true)).toBe(true)
      expect(readFileSync(source, 'utf8')).toBe(header)
      expect(readdirSync(join(bin.dir, 'official', day))).toEqual([name])
      writeText(dest, 'existing')
      expect(await managed.importSession(config, threadId, true)).toBe(false)
      expect(readFileSync(dest, 'utf8')).toBe('existing')
    } finally {
      db.close()
    }
  })
})

describe('源码测试登录', () => {
  const marker = 'synthetic-private-error'
  const account = { account: { type: 'chatgpt' } }
  const place = () => ({ key: 't', home: join(bin.dir, 'remote'), workDir: join(bin.dir, 'work') })

  function fixture(respond: (message: Fields) => unknown) {
    const user = join(bin.dir, 'owner')
    const home = join(user, '.cache', 'dfs-test', 'codex-home')
    const data = join(bin.dir, 'data')
    mkdirSync(home, { recursive: true, mode: 0o700 })
    const file = join(home, 'auth.json')
    writeFileSync(file, '{}', { mode: 0o600 })
    const fake = fakeCodex(respond)
    function create(dir: string) {
      mkdirSync(dir)
      return new CodexProvider({
        env: { PATH: bin.dir },
        spawn: fake.spawn,
        testLogin: new CodexTestLogin(home, dir, user),
        codexHome: join(dir, 'codex-home'),
      })
    }
    return { user, home, data, file, provider: create(data), create, server: fake.server }
  }

  it('只用独立、归属当前用户、权限 700 的绝对路径，拒绝家目录、工作台、个人登录和链接', () => {
    const { user, home, data, file } = fixture(() => account)
    const personal = join(user, '.dfs-console')
    mkdirSync(personal, { recursive: true, mode: 0o700 })
    const alias = join(bin.dir, 'alias')
    symlinkSync(home, alias)
    const login = (dir: string, consoleDir = data) => new CodexTestLogin(dir, consoleDir, user)
    expect(login(home).problem()).toBeNull()
    vi.stubEnv('HOME', user)
    try {
      expect(new CodexTestLogin(home, data).problem()).toContain('系统账户')
    } finally {
      vi.unstubAllEnvs()
    }
    const custom = join(user, 'custom')
    mkdirSync(custom, { mode: 0o700 })
    writeFileSync(join(custom, 'auth.json'), '{}', { mode: 0o600 })
    for (const dir of [
      '',
      '  ',
      '.',
      '../..',
      bin.dir,
      user,
      custom,
      join(user, '.codex'),
      join(user, '.codex', 'test'),
      personal,
      join(personal, 'codex-home'),
      data,
      join(data, 'codex-home'),
      alias,
    ]) {
      expect(login(dir).problem()).toContain('系统账户')
    }
    expect(login(home, personal).problem()).toContain('系统账户')
    expect(login(home, bin.dir).problem()).toContain('系统账户')
    expect(login(home, home).problem()).toContain('系统账户')
    const real = join(bin.dir, 'real')
    renameSync(home, real)
    symlinkSync(real, home)
    expect(login(home).problem()).toContain('系统账户')
    rmSync(home)
    renameSync(real, home)
    symlinkSync(home, join(user, '.codex'))
    expect(login(home).problem()).toContain('系统账户')
    rmSync(join(user, '.codex'))
    symlinkSync(file, join(home, 'auth.lock'))
    expect(login(home).problem()).toContain('不可用')
    rmSync(join(home, 'auth.lock'))
    renameSync(file, join(home, 'other'))
    symlinkSync(join(home, 'other'), file)
    expect(login(home).problem()).toContain('不可用')
  })

  it('缺目录、缺登录、文件只读或目录权限不合规，本地和远程都不启动', async () => {
    const { home, file, provider, server } = fixture(() => account)
    async function blocked() {
      await expect(provider.connectForTurn()).rejects.toThrow('测试登录')
      await expect(provider.connectRemote(place())).rejects.toThrow('测试登录模式下不开远程会话')
      expect((await provider.status()).loggedIn).toBe(false)
    }
    chmodSync(home, 0o500)
    await blocked()
    chmodSync(home, 0o000)
    await blocked()
    chmodSync(home, 0o700)
    chmodSync(file, 0o400)
    await blocked()
    chmodSync(file, 0o000)
    await blocked()
    rmSync(file)
    await blocked()
    rmSync(home, { recursive: true })
    await blocked()
    expect(server.spawns).toBe(0)
  })

  it('账号为空只重读一次，失败时不发用户消息', async () => {
    const { provider, server } = fixture(() => ({ account: null, requiresOpenaiAuth: false }))
    await expect(chat(provider).send('turn', 'private prompt')).rejects.toThrow('测试登录不可用')
    expect(server.spawns).toBe(2)
    expect(server.sent.filter((msg) => msg.method === 'account/read')).toHaveLength(2)
    expect(server.sent.some((msg) => msg.method === 'turn/start')).toBe(false)
    await provider.shutdown()
  })

  it('另一进程刚续期时，两个本地副本的旧连接各自重启一次重读，之后复用', async () => {
    let release = () => {}
    const renewed = new Promise<void>((resolve) => {
      release = resolve
    })
    let checks = 0
    const { provider, server, home, file, create } = fixture(async (msg) => {
      if (msg.method !== 'account/read') return {}
      const old = ++checks <= 2
      if (old) await renewed
      return old ? new RpcFailure(marker) : account
    })
    const other = create(join(bin.dir, 'other'))
    const pair = Promise.all([provider.connectForTurn(), other.connectForTurn()])
    await until(() => checks === 2)
    writeFileSync(join(home, 'next'), '{}', { mode: 0o600 })
    renameSync(join(home, 'next'), file)
    release()
    await pair
    expect(server.spawns).toBe(4)
    expect(checks).toBe(4)
    await Promise.all([provider.connectForTurn(), other.connectForTurn()])
    expect(server.spawns).toBe(4)
    await Promise.all([provider.shutdown(), other.shutdown()])
  })

  it('本地第二轮旧进程读账号失败，换进程恢复会话，两轮分别只发一次', async () => {
    let reads = 0
    let starts = 0
    const { provider, server } = fixture((msg) => {
      if (msg.method === 'account/read') return ++reads === 2 ? new RpcFailure(marker) : account
      if (msg.method === 'turn/start') return { turn: { id: String(++starts) } }
      return responder('th', 't')(msg)
    })
    const { send, outcomes } = chat(provider)
    for (const id of ['1', '2']) {
      await send(id, id)
      server.notify('turn/completed', { threadId: 'th', turn: { id, status: 'completed' } })
    }
    expect(outcomes.map((o) => o.status)).toEqual(['completed', 'completed'])
    expect(server.spawns).toBe(2)
    expect(reads).toBe(3)
    expect(server.sent.filter((msg) => msg.method === 'thread/resume')).toMatchObject([{ params: { threadId: 'th' } }])
    expect(server.sent.filter((msg) => msg.method === 'turn/start')).toMatchObject(
      ['1', '2'].map((value) => ({ params: { input: [{ text: value }] } })),
    )
    await provider.shutdown()
  })

  it('拒绝 API key 账号，RPC 的认证错误不重放轮次，新进程退出不带出 stderr', async () => {
    let allowed = false
    let starts = 0
    const { provider, server } = fixture((msg) => {
      if (msg.method === 'account/read') return allowed ? account : { account: { type: 'apiKey' } }
      if (msg.method === 'turn/start' && ++starts === 1) return new RpcFailure(`401 ${marker}`)
      return responder('th', 'turn')(msg)
    })
    await expect(provider.connectForTurn()).rejects.toThrow('测试登录不可用')
    allowed = true
    const { send, outcomes } = chat(provider)
    await expect(send('one')).rejects.toThrow('Codex 测试登录不可用')
    expect(starts).toBe(1)
    const before = server.spawns
    await send('two')
    expect(server.spawns).toBe(before + 1)
    server.exit?.(`stderr: ${marker}`)
    await until(() => outcomes.length > 0)
    expect(outcomes[0].status).toBe('failed')
    expect(JSON.stringify(outcomes)).not.toContain(marker)
    await provider.shutdown()
  })

  const shot = {
    model: 'gpt-mini',
    effort: 'low',
    prompt: '起标题',
    schema: { type: 'object' },
    timeoutMs: 2000,
  }

  function chat(provider: CodexProvider) {
    const { sink, outcomes } = recordingSink()
    const session = provider.open({
      threadId: 't',
      cwd: bin.dir,
      providerSessionId: null,
      resume: false,
      model: 'gpt-mini',
      permissionMode: 'supervised',
      mcpServers: [],
      sink,
    })
    const send = (turnId = 'one', text = 'hello') =>
      session.startTurn({ turnId, text, model: 'gpt-mini', permissionMode: 'supervised' })
    return { session, outcomes, send }
  }

  it.each(['重试成功', '重试时退出', '用户打断'])('收到 401 后仍保留原有语义：%s', async (scenario) => {
    const { provider, server } = fixture((msg) =>
      msg.method === 'account/read' ? account : responder('chat', 'turn')(msg),
    )
    const { send, session, outcomes } = chat(provider)
    await send()
    server.notify('error', {
      threadId: 'chat',
      turnId: 'turn',
      willRetry: scenario !== '用户打断',
      error: { message: marker, codexErrorInfo: 'unauthorized' },
    })
    if (scenario === '重试成功') {
      server.notify('turn/completed', { threadId: 'chat', turn: { id: 'turn', status: 'completed' } })
      expect(outcomes).toEqual([{ status: 'completed' }])
      await provider.connectForTurn()
      expect(server.spawns).toBe(1)
    } else {
      const stopping = scenario === '用户打断' ? session.stop() : null
      server.exit?.(marker)
      await stopping
      await until(() => outcomes.length === 1)
      if (scenario === '用户打断') expect(outcomes[0].status).toBe('interrupted')
      else expect(outcomes[0]).toMatchObject({ status: 'failed', failure: { kind: 'exited', retryable: true } })
    }
    expect(JSON.stringify(outcomes)).not.toContain(marker)
    await provider.shutdown()
  })

  it('标题最终 401 后没收到结束通知，超时换进程，等并发的对话结束再清理旧连接', async () => {
    const { provider, server } = fixture((msg) => {
      if (msg.method === 'account/read') return account
      if (msg.method === 'thread/start' && (msg.params as Fields).ephemeral) return { thread: { id: 'title' } }
      return responder('chat', 'turn')(msg)
    })
    const { send, outcomes } = chat(provider)
    await send()
    const original = provider.connections[0]
    const notify = server.notify
    const failed = expect(provider.oneShot({ ...shot, cwd: bin.dir, timeoutMs: 150 })).rejects.toThrow('测试登录不可用')
    await until(() => server.sent.filter((msg) => msg.method === 'turn/start').length === 2)
    notify('error', {
      threadId: 'title',
      turnId: 'turn',
      willRetry: false,
      error: { message: marker, codexErrorInfo: 'unauthorized' },
    })
    await failed
    expect(server.spawns).toBe(1)
    const next = await provider.connectForTurn()
    expect(next).not.toBe(original)
    expect(server.spawns).toBe(2)
    expect(server.sent.filter((msg) => msg.method === 'account/read')).toHaveLength(3)
    expect(provider.connections).toContain(original)
    expect(outcomes).toEqual([])
    notify('turn/completed', { threadId: 'chat', turn: { id: 'turn', status: 'completed' } })
    expect(outcomes).toEqual([{ status: 'completed' }])
    expect(provider.connections).toEqual([next])
    await expect(original.rpc.request('thread/read')).rejects.toThrow('process killed')
    expect(server.sent.filter((msg) => msg.method === 'turn/start')).toHaveLength(2)
    await provider.shutdown()
  })

  it.each([false, true])('自动标题的 401 让下次连接重读账号，不重放标题请求，前置错误=%s', async (early) => {
    const { provider, server } = fixture((msg) =>
      msg.method === 'account/read' ? account : responder('title', 'turn')(msg),
    )
    const result = provider.oneShot({ ...shot, cwd: bin.dir })
    const failed = expect(result).rejects.toThrow('Codex 测试登录不可用')
    await until(() => server.sent.some((msg) => msg.method === 'turn/start'))
    const error = { message: marker, codexErrorInfo: 'unauthorized' }
    if (early) server.notify('error', { threadId: 'title', turnId: 'turn', willRetry: false, error })
    server.notify('turn/completed', {
      threadId: 'title',
      turn: { id: 'turn', status: 'failed', error: early ? { message: 'failed' } : error },
    })
    await failed
    expect(server.spawns).toBe(1)
    await provider.connectForTurn()
    expect(server.spawns).toBe(2)
    expect(server.sent.filter((msg) => msg.method === 'account/read')).toHaveLength(2)
    expect(server.sent.filter((msg) => msg.method === 'turn/start')).toHaveLength(1)
    await provider.shutdown()
  })

  it.each([401, 502, null, '进程退出'])(
    '401 优先于结束错误 %s，不发继续，事件和数据库没有敏感原文',
    async (statusCode) => {
      let fail = true
      const { provider, server } = fixture((msg) => {
        if (msg.method === 'account/read') return fail ? new RpcFailure(marker) : account
        if (msg.method === 'thread/start') return { thread: { id: 'th' } }
        if (msg.method === 'turn/start') return { turn: { id: 'turn' } }
        if (msg.method === 'model/list') return { data: [] }
        return {}
      })
      const status = await provider.status()
      expect(status.problem).toBe('Codex 测试登录不可用')
      expect(JSON.stringify(status)).not.toContain(marker)
      fail = false
      const c = await startTestConsole({ providers: [provider] })
      try {
        makeVideoRepo(c.root, 'video')
        const { id } = await c.conversations.create(addProject(c, 'video'), {
          provider: 'codex',
          model: 'gpt-mini',
          permissionMode: 'supervised',
          text: 'hello',
        })
        await until(() => server.sent.some((msg) => msg.method === 'turn/start'))
        const error = {
          message: `Bearer ${marker}`,
          additionalDetails: marker,
          codexErrorInfo: { httpConnectionFailed: { httpStatusCode: 401, details: marker } },
        }
        const tool = (id: string, response: Fields) =>
          server.notify('item/completed', {
            threadId: 'th',
            turnId: 'turn',
            item: { type: 'mcpToolCall', id, server: 'demo', tool: id, arguments: {}, ...response },
          })
        tool('failed', {
          status: 'failed',
          error: { message: `Bearer ${marker} sk-test-private eyJhbGciOiJub25lIn0.eyJhIjoiYiJ9.fake` },
        })
        tool('structured', {
          status: 'completed',
          result: { isError: true, content: [{ type: 'text', text: `Bearer ${marker}` }] },
        })
        tool('ok', { status: 'completed', result: { content: [{ type: 'text', text: 'normal tool output' }] } })
        server.notify('error', { threadId: 'th', turnId: 'turn', willRetry: false, error })
        if (statusCode === '进程退出') server.exit?.(marker)
        else {
          const final = {
            message: 'failed',
            codexErrorInfo: statusCode ? { httpConnectionFailed: { httpStatusCode: statusCode } } : null,
          }
          server.notify('error', { threadId: 'th', turnId: 'turn', willRetry: false, error: final })
          server.notify('turn/completed', { threadId: 'th', turn: { id: 'turn', status: 'failed', error: final } })
        }
        const ended = await until(() => c.conversations.summary(c.conversations.get(id)).lastTurn)
        expect(ended).toMatchObject({
          outcome: 'failed',
          error: 'Codex 测试登录不可用',
          failure: { kind: 'auth', status: 401, retryable: false },
        })
        expect(JSON.stringify(ended)).not.toContain(marker)
        const tools = c.conversations.store
          .threadItems(id)
          .map(({ item }) => item)
          .filter((item) => item.type === 'tool')
        expect(tools).toMatchObject([
          { name: 'demo/failed', status: 'failed' },
          { name: 'demo/structured', status: 'failed' },
          { name: 'demo/ok', status: 'completed', output: 'normal tool output' },
        ])
        const events = JSON.stringify(c.db.prepare('SELECT data FROM events').all())
        expect(events).not.toContain('retrying')
        for (const safe of ['demo/failed', 'demo/structured', 'Codex 测试会话失败', 'normal tool output'])
          expect(events).toContain(safe)
        for (const unsafe of [marker, 'sk-test-private', 'eyJhbGciOiJub25lIn0']) expect(events).not.toContain(unsafe)
        expect(server.sent.filter((m) => m.method === 'turn/start')).toHaveLength(1)
        const before = server.spawns
        const reads = server.sent.filter((m) => m.method === 'account/read').length
        await provider.connectForTurn()
        expect(server.spawns).toBe(before + 1)
        expect(server.sent.filter((m) => m.method === 'account/read')).toHaveLength(reads + 1)
        expect(server.sent.filter((m) => m.method === 'turn/start')).toHaveLength(1)
      } finally {
        await c.close()
        await provider.shutdown()
      }
    },
  )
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

  it('原生生图只保存有效的完成结果一次，不读取路径，也不把内容写进工作记录', async () => {
    const fake = fakeCodex(responder('cx-thread', 'cx-turn'))
    const recorded = recordingSink()
    const save = vi.fn(() => ({ hash: 'f'.repeat(64), mimeType: 'image/png', caption: null }))
    recorded.sink.image = save
    const { provider, session } = openWithTools(fake, recorded, null)
    await session.startTurn({ turnId: 'turn_1', text: '生图', model: 'gpt-6.3-astra', permissionMode: 'supervised' })
    const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
    const emit = (id: string, fields: Fields, phase = 'completed') =>
      fake.server.notify(`item/${phase}`, {
        threadId: 'cx-thread',
        turnId: 'cx-turn',
        item: {
          type: 'imageGeneration',
          id,
          status: 'completed',
          savedPath: 'C:/Users/example/generated_images/other.png',
          ...fields,
        },
      })
    emit('img', { status: 'in_progress', result: '' }, 'started')
    expect(recorded.items.get('img')).toMatchObject({ status: 'running' })
    emit('img', { result: png })
    emit('img', { result: png })
    emit('empty', { result: '' })
    emit('invalid', { result: png.slice(0, 60) })
    emit('limit', { failure: { type: 'usageLimitExceeded' }, result: png })
    emit('stop', { status: 'cancelled', result: png })
    expect(save).toHaveBeenCalledTimes(1)
    expect(recorded.items.get('img')).toMatchObject({ status: 'completed', images: [{ mimeType: 'image/png' }] })
    for (const id of ['empty', 'invalid', 'limit'])
      expect(recorded.items.get(id)).toMatchObject({ status: 'failed', output: expect.any(String) })
    expect(recorded.items.get('stop')).toMatchObject({ status: 'interrupted' })
    recorded.sink.image = () => null
    emit('storage', { result: png })
    expect(recorded.items.get('storage')).toMatchObject({ status: 'failed', output: expect.stringContaining('存储') })
    expect(JSON.stringify([...recorded.items.values()])).not.toMatch(/iVBOR|generated_images/)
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
    const session = provider.open({ ...codexContext(recorded.sink), permissionMode: 'full-access' })
    return { fake, provider, session, recorded, threadId, turnId }
  }

  it.each(['turn/start', 'turn/steer'])('等待就绪期间失去授权，真正发出 %s 前复核', async (method) => {
    const target = method === 'turn/start' ? 'thread/start' : 'turn/start'
    let release = () => {}
    let allowed = true
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const base = responder('thread', 'turn')
    const fake = fakeCodex((msg) => (msg.method === target ? gate.then(() => base(msg)) : base(msg)))
    const provider = new CodexProvider({ env: { PATH: bin.dir }, spawn: fake.spawn })
    const session = provider.open({ ...codexContext(recordingSink().sink), permissionMode: 'full-access' })
    const beforeSend = () => {
      if (!allowed) throw new Error('已封存')
    }
    try {
      const starting = session.startTurn({
        turnId: 'turn',
        text: '开始',
        model: 'gpt-6-luna',
        permissionMode: 'full-access',
        beforeSend,
      })
      await until(() => fake.server.sent.some((msg) => msg.method === target))
      const steering =
        method === 'turn/steer' ? session.steer({ steerId: 'steer', text: '插话', images: [], beforeSend }) : null
      allowed = false
      release()
      if (steering) {
        await starting
        await expect(steering).resolves.toBe('missed')
      } else await expect(starting).rejects.toThrow('已封存')
      expect(fake.server.sent.some((msg) => msg.method === method)).toBe(false)
    } finally {
      release()
      await provider.shutdown()
    }
  })

  it.each(['同一轮', '其他轮', '无轮次'])('插话回执只确认对应轮次的卡片（%s）', async (reply) => {
    const { provider, session, turnId } = setup(() =>
      reply === '无轮次' ? {} : { turnId: reply === '同一轮' ? turnId : 'other' },
    )
    const onAccepted = vi.fn()
    try {
      await session.startTurn({ turnId: 'turn_1', text: '改字幕', model: 'gpt-6-luna', permissionMode: 'full-access' })
      await session.steer({ steerId: 'steer_1', text: '插话', images: [], onAccepted })
      expect(onAccepted).toHaveBeenCalledTimes(reply === '同一轮' ? 1 : 0)
    } finally {
      await provider.shutdown()
    }
  })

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

  it('插话发出后回执不明确，不当成可以补发的轮次结束', async () => {
    const { provider, session } = setup(() => new RpcFailure('internal error'))
    try {
      await session.startTurn({ turnId: 'turn_1', text: '改字幕', model: 'gpt-6-luna', permissionMode: 'full-access' })
      await expect(session.steer({ steerId: 'steer_1', text: '顺便改小', images: [] })).resolves.toBe('unknown')
    } finally {
      await provider.shutdown()
    }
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
    const session = provider.open({ ...codexContext(recorded.sink), permissionMode: 'full-access' })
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
    expect(recorded.items.get('notice:turn_1:preparing')).toMatchObject({ text: 'Codex 已就绪' })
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
    const session = provider.open({ ...codexContext(recorded.sink), permissionMode: 'full-access' })
    const error = await session
      .startTurn({ turnId: 'turn_1', text: 'hi', model: 'gpt-6-luna', permissionMode: 'full-access' })
      .catch((e) => e)
    expect(error.failure).toMatchObject({ kind: 'startup', retryable: false })
    expect(error.failure.reason).toContain('另一个 Codex 进程正在整理本机会话记录')
    expect(error.message).toContain('timed out waiting for state db backfill')
    expect(recorded.items.get('notice:turn_1:preparing')).toMatchObject({ text: 'Codex 准备中' })
    const status = await provider.status()
    expect(status.problem).toContain('另一个 Codex 进程正在整理本机会话记录')
    await provider.shutdown()
  })

  it('按 stderr 认出常见原因', () => {
    expect(codexStartupFailure('exited', 'Error: database is locked').failure.reason).toContain('占用')
    expect(
      codexStartupFailure('exited', 'Codex detected a damaged local database, moved it into a backup folder').failure
        .reason,
    ).toContain('损坏')
    expect(codexStartupFailure('quiet', 'WARNING: x').failure.reason).toContain('60 秒无响应')
    expect(codexStartupFailure('tooLong', '').failure.reason).toContain('10 分钟')
    expect(codexStartupFailure('exited', 'boom').error).toBe(
      'Codex 在启动时退出。选择“重新检查”重试，若仍无法启动，查看错误详情\nboom',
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

describe('远程项目的会话（0206）', () => {
  function remoteProvider(
    environments: unknown,
    overrides: Partial<CodexAuthSource> = {},
    startReply?: unknown,
    fork = false,
  ) {
    let turns = 0
    const fake = fakeCodex((message) => {
      if (message.method === 'thread/start') return { thread: { id: 'thr_codex', environments: [] } }
      if (message.method === 'thread/resume')
        return { thread: { id: 'thr_codex', modelProvider: fork ? 'other' : undefined } }
      if (message.method === 'thread/fork') return { thread: { id: 'thr_forked' } }
      if (message.method === 'thread/settings/update') return {}
      if (message.method === 'thread/read')
        return typeof environments === 'function'
          ? environments()
          : { thread: { id: (message.params as Fields).threadId, cwd: join(bin.dir, 'work'), environments } }
      if (message.method === 'turn/start')
        return ++turns === 1 ? (startReply ?? { turn: { id: 'turn_codex' } }) : { turn: { id: `turn_${turns}` } }
      return {}
    })
    const launches: { command: string; args: string[]; env: Record<string, string | undefined> }[] = []
    const provider = new CodexProvider({
      env: {
        PATH: bin.dir,
        HOME: '/home/owner',
        CODEX_HOME: '/home/owner/.codex',
        OPENAI_API_KEY: 'ambient-key',
        ACCESS_TOKEN: 'ambient-token',
      },
      spawn: fake.spawn,
      auth: {
        credential: async () => ({ method: 'chatgpt', token: 'isolated', clientId: null }),
        state: () => ({ method: 'chatgpt', apiKey: false, accounts: [], error: null, notice: null, pending: null }),
        summary: () => ({ usable: true, email: null, plan: null, problem: null }),
        unauthorized: () => 'lost',
        ...overrides,
      },
      remoteSpawn: (place, args, env) => {
        const launch = { command: 'bwrap', args: ['--', place.executable, ...args], env }
        launches.push(launch)
        return launch
      },
    })
    return { fake, provider, launches }
  }

  function open(
    provider: CodexProvider,
    sink: AgentSink,
    resume: string | null = null,
    isolation = () => 'verified',
    url = 'http://127.0.0.1:1/agent/mcp/remote',
  ) {
    return provider.open({
      threadId: 'thr',
      cwd: join(bin.dir, 'work'),
      providerSessionId: resume,
      resume: Boolean(resume),
      model: 'gpt-6-luna',
      permissionMode: 'full-access',
      mcpServers: [{ name: 'remote', url, headers: {} }],
      remote: { key: 'thr', isolation, home: join(bin.dir, 'home'), workDir: join(bin.dir, 'work') },
      sink,
    })
  }

  const turn = { turnId: 'turn_1', text: '读镜头', model: 'gpt-6-luna', permissionMode: 'full-access' as const }

  function remoteChats(provider: CodexProvider) {
    const db = openDataDir(join(bin.dir, 'data'))
    const project = grantedTestProject(db)
    const conversations = new Conversations({
      db,
      hub: new EventHub(),
      providers: [provider],
      projects: { resolve: vi.fn() },
      retryDelays: [1, 1],
      remote: {
        owns: (id) => id === project,
        resolve: (id) => ({ id, name: '项目', dir: bin.dir }),
        place: (key) => ({
          key,
          home: join(bin.dir, 'home'),
          workDir: join(bin.dir, 'work'),
          isolation: () => 'verified',
        }),
        ready: async () => null,
        blocked: () => null,
        servers: () => [],
        instructions: () => '',
        regranted: () => '',
        scopes: () => null,
        forget: vi.fn(),
        turnChanges: async () => ({ files: [], plugins: [], undone: false }),
        turnPatch: vi.fn(),
        undo: vi.fn(),
      },
    })
    return { db, project, conversations }
  }

  it.each(['回执晚到', '重复停止', '中断超时', '旧回执晚于新轮'])(
    '通知先到时只中断一次，停止后仍可续聊（%s）',
    async (scenario) => {
      let reply = () => {}
      const pending = new Promise<void>((resolve) => {
        reply = resolve
      })
      const { fake, provider } = remoteProvider(
        [],
        {},
        pending.then(() => ({ turn: { id: 'first' } })),
      )
      const { db, project, conversations } = remoteChats(provider)
      const requests = (method: string) => fake.server.sent.filter((message) => message.method === method)
      const asset = 'ast_01ARZ3NDEKTSV4RRFFQ69G5FAV'
      const cards = [{ title: '素材', text: asset, source: { window: 'assets', params: { asset } } }]
      const notify = (id: string, status?: string) => {
        fake.server.notify(status ? 'turn/completed' : 'turn/started', { threadId: 'thr_codex', turn: { id, status } })
      }
      try {
        const { id } = await conversations.create(project, {
          provider: 'codex',
          model: turn.model,
          permissionMode: 'supervised',
          text: '开始',
          cards,
        })
        await until(() => requests('turn/start').length === 1)
        notify('first')
        if (scenario === '中断超时') vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
        const settled = vi.fn()
        const stops = [conversations.stop(id).then(settled)]
        expect(requests('turn/interrupt')).toHaveLength(1)
        if (scenario === '重复停止') stops.push(conversations.stop(id).then(settled))
        if (scenario !== '旧回执晚于新轮') reply()
        await new Promise<void>((resolve) => setImmediate(resolve))
        expect(settled).not.toHaveBeenCalled()
        expect(conversations.currentTurn(id)).not.toBeNull()
        if (scenario === '中断超时') {
          await vi.advanceTimersByTimeAsync(10_001)
          vi.useRealTimers()
        } else notify('first', 'interrupted')
        await Promise.all(stops)
        expect(conversations.state(id)).toBe('idle')
        expect(conversations.store.lastTurn(id)?.outcome).toBe('stopped')
        expect(conversations.hasDeliveredAsset(id, asset)).toBe(false)
        await conversations.send(id, { text: '继续' })
        expect(requests('turn/start')).toHaveLength(2)
        if (scenario === '旧回执晚于新轮') reply()
        await new Promise<void>((resolve) => setImmediate(resolve))
        expect(conversations.hasDeliveredAsset(id, asset)).toBe(false)
        expect(conversations.currentTurn(id)).not.toBeNull()
        notify('turn_2', 'completed')
        expect(conversations.state(id)).toBe('idle')
        expect(conversations.store.lastTurn(id)?.outcome).toBe('completed')
        expect(requests('turn/interrupt').map((message) => message.params)).toEqual([
          { threadId: 'thr_codex', turnId: 'first' },
        ])
      } finally {
        vi.useRealTimers()
        reply()
        await conversations.shutdown()
        db.close()
      }
    },
  )

  it('远程自动续发已提交再停止，记停止且不再续发', async () => {
    const { fake, provider } = remoteProvider(async () => ({
      thread: {
        id: 'thr_codex',
        cwd: process.platform === 'win32' ? '/work' : join(bin.dir, 'work'),
        environments: [],
      },
    }))
    const { db, project, conversations } = remoteChats(provider)
    try {
      const { id } = await conversations.create(project, {
        provider: 'codex',
        model: turn.model,
        permissionMode: 'supervised',
        text: '开始',
      })
      const starts = () => fake.server.sent.filter((message) => message.method === 'turn/start').length
      await until(() => starts() === 1)
      fake.server.notify('turn/completed', {
        threadId: 'thr_codex',
        turn: {
          id: 'turn_codex',
          status: 'failed',
          error: { message: 'overloaded', codexErrorInfo: 'serverOverloaded' },
        },
      })
      await until(() => starts() === 2)
      const stopping = conversations.stop(id)
      await until(() => fake.server.sent.some((message) => message.method === 'turn/interrupt'))
      fake.server.notify('turn/completed', { threadId: 'thr_codex', turn: { id: 'turn_2', status: 'interrupted' } })
      await stopping
      expect(conversations.store.lastTurn(id)?.outcome).toBe('stopped')
      expect(starts()).toBe(2)
    } finally {
      await conversations.shutdown()
      db.close()
    }
  })

  it.each([true, false])('自动续发读回缺少执行环境（主动停止 %s）', async (stopped) => {
    let release = () => {}
    const pending = new Promise<void>((resolve) => {
      release = resolve
    })
    let reads = 0
    const { fake, provider } = remoteProvider(async () => {
      const thread = { id: 'thr_codex', cwd: process.platform === 'win32' ? '/work' : join(bin.dir, 'work') }
      if (++reads !== 2) return { thread: { ...thread, environments: [] } }
      await pending
      return { thread }
    })
    const { db, project, conversations } = remoteChats(provider)
    const asset = 'ast_01ARZ3NDEKTSV4RRFFQ69G5FAV'
    try {
      const { id } = await conversations.create(project, {
        provider: 'codex',
        model: turn.model,
        permissionMode: 'supervised',
        text: '开始',
        cards: [{ title: '素材', text: asset, source: { window: 'assets', params: { asset } } }],
      })
      await until(() => conversations.hasDeliveredAsset(id, asset))
      const delivered = conversations.store.threadItems(id).filter(({ item }) => item.type === 'user')
      expect(delivered).toHaveLength(1)
      const error = { message: 'overloaded', codexErrorInfo: 'serverOverloaded' }
      fake.server.notify('turn/completed', {
        threadId: 'thr_codex',
        turn: { id: 'turn_codex', status: 'failed', error },
      })
      await until(() => reads === 2)
      if (stopped) await conversations.stop(id)
      release()
      await until(() => conversations.state(id) === 'idle')
      expect(conversations.currentTurn(id)).toBeNull()
      expect(reads).toBe(2)
      const methods = fake.server.sent
        .map(({ method }) => method)
        .filter((method) => String(method).startsWith('turn/'))
      expect(methods).toEqual(['turn/start'])
      const items = conversations.store.threadItems(id)
      expect(items.filter(({ item }) => item.type === 'user')).toEqual(delivered)
      const reason = '无法关闭 Codex 会话的本机执行环境'
      const last = conversations.store.lastTurn(id)
      if (stopped) {
        expect(last).toMatchObject({ outcome: 'failed', error: 'overloaded', failure: { kind: 'server' } })
      } else {
        expect(last).toMatchObject({ outcome: 'failed', error: expect.stringContaining(reason) })
      }
      const warnings = items.filter(({ item }) => item.type === 'notice' && item.text.includes(reason))
      expect(warnings).toHaveLength(stopped ? 1 : 0)
      if (stopped) expect(warnings[0].turnId).toBe(delivered[0].turnId)
      await conversations.send(id, { text: '继续' })
      expect(reads).toBe(3)
      fake.server.notify('turn/completed', { threadId: 'thr_codex', turn: { id: 'turn_2', status: 'completed' } })
      expect(conversations.store.lastTurn(id)?.outcome).toBe('completed')
    } finally {
      release()
      await conversations.shutdown()
      db.close()
    }
  })

  it.each(['普通轮', '补发轮', '自动续发', '插话', '插话已收中断', '等待补发', '首轮带待发插话'])(
    '远程会话主动停止后不再发送，仍可手动续聊（%s）',
    async (scenario) => {
      const first = scenario === '普通轮' || scenario === '首轮带待发插话'
      const resending = scenario === '补发轮' || scenario === '等待补发'
      const running = scenario === '插话' || scenario === '插话已收中断' || scenario === '等待补发'
      const pauseAt = first ? 1 : resending ? 3 : 2
      let release = () => {}
      const gate = new Promise<void>((resolve) => {
        release = resolve
      })
      let reads = 0
      const { fake, provider } = remoteProvider(async () => {
        const n = ++reads
        if (n === pauseAt) await gate
        const thread = { id: 'thr_codex', cwd: process.platform === 'win32' ? '/work' : join(bin.dir, 'work') }
        return { thread: resending && n === 2 ? thread : { ...thread, environments: [] } }
      })
      const { db, project, conversations } = remoteChats(provider)
      const count = (method: string) => fake.server.sent.filter((message) => message.method === method).length
      const finish = (status: string) => {
        const id = count('turn/start') === 1 ? 'turn_codex' : `turn_${count('turn/start')}`
        const error = status === 'failed' ? { message: 'overloaded', codexErrorInfo: 'serverOverloaded' } : null
        fake.server.notify('turn/completed', { threadId: 'thr_codex', turn: { id, status, error } })
      }
      const asset = 'ast_01ARZ3NDEKTSV4RRFFQ69G5FAV'
      const cards = [{ title: '素材', text: asset, source: { window: 'assets', params: { asset } } }]
      try {
        const { id } = await conversations.create(project, {
          provider: 'codex',
          model: turn.model,
          permissionMode: 'supervised',
          text: '开始',
          cards: first ? cards : [],
        })
        const steer = () =>
          conversations.store
            .threadItems(id)
            .flatMap(({ item }) => (item.type === 'user' && item.steer ? [item.steer] : []))
        const starts = first ? 0 : 1
        await until(() => (first ? reads === 1 : count('turn/start') === 1))
        if (scenario === '自动续发') finish('failed')
        else if (scenario !== '普通轮') {
          await conversations.send(id, { text: '插话', cards }, { steer: true })
          if (resending) {
            await until(() => steer().includes('resent'))
            if (scenario === '补发轮') finish('completed')
          }
        }
        if (scenario !== '等待补发') await until(() => reads === pauseAt)
        expect(count('turn/start')).toBe(starts)
        expect(count('turn/steer')).toBe(0)
        const stopped = conversations.stop(id)
        if (running) {
          await until(() => count('turn/interrupt') === 1)
          if (scenario !== '插话') finish('interrupted')
        }
        if (scenario !== '插话') await stopped
        release()
        await new Promise<void>((resolve) => setImmediate(resolve))
        if (scenario === '插话') finish('interrupted')
        await stopped
        await new Promise<void>((resolve) => setImmediate(resolve))
        expect({
          starts: count('turn/start') - starts,
          steers: count('turn/steer'),
          interrupts: count('turn/interrupt'),
          busy: conversations.currentTurn(id) !== null,
          attached: conversations.hasDeliveredAsset(id, asset),
          steer: steer(),
        }).toEqual({
          starts: 0,
          steers: 0,
          interrupts: running ? 1 : 0,
          busy: false,
          attached: false,
          steer: scenario === '补发轮' ? ['resent'] : running || scenario === '首轮带待发插话' ? ['dropped'] : [],
        })
        expect(conversations.state(id)).toBe('idle')
        const last = conversations.store.lastTurn(id)
        if (scenario === '自动续发') expect(last).toMatchObject({ outcome: 'failed', error: 'overloaded' })
        else expect(last?.outcome).toBe('stopped')
        await conversations.send(id, { text: '继续', cards })
        expect(count('turn/start')).toBe(starts + 1)
        expect(conversations.hasDeliveredAsset(id, asset)).toBe(true)
        finish('completed')
        expect(conversations.state(id)).toBe('idle')
      } finally {
        release()
        await conversations.shutdown()
        db.close()
      }
    },
  )

  it('没有工作台认证源时不回退到进程环境或原生登录', async () => {
    const provider = new CodexProvider({ env: { PATH: bin.dir, OPENAI_API_KEY: 'ambient' } })
    expect(provider.remoteLoginProblem()).toContain('工作台的 Codex 登录')
    await expect(open(provider, recordingSink().sink).startTurn(turn)).rejects.toThrow('工作台的 Codex 登录')
    expect(provider.connections).toHaveLength(0)
    await provider.shutdown()
  })

  it.runIf(process.platform === 'linux')('恢复时会话目录被换成共用目录的链接，既不写状态库也不挂载', async () => {
    const shared = join(bin.dir, 'shared')
    mkdirSync(shared)
    symlinkSync(shared, join(bin.dir, 'home'), 'dir')
    const { provider, launches } = remoteProvider([])
    await expect(open(provider, recordingSink().sink, 'thr_codex').startTurn(turn)).rejects.toThrow('符号链接')
    expect(readdirSync(shared)).toEqual([])
    expect(launches).toEqual([])
    await provider.shutdown()
  })

  it.each(['取登录', '握手', '执行', '换账号'])('%s 时登录变化，旧进程不能继续，已发送的轮次不重发', async (stage) => {
    const { fake, provider, launches } = remoteProvider([])
    const { sink, outcomes } = recordingSink()
    const session = open(provider, sink)
    const started = session.startTurn({
      ...turn,
      onPreparing: () => {
        if (stage === '握手') queueMicrotask(() => provider.disconnect())
      },
    })
    const submitted = stage === '执行' || stage === '换账号'
    if (submitted) await started
    if (stage !== '握手') provider.disconnect(stage === '换账号' ? 'remote' : 'all')
    if (!submitted) await expect(started).rejects.toThrow('登录已变')
    expect(launches).toHaveLength(stage === '取登录' ? 0 : 1)
    expect(fake.server.sent.filter((msg) => msg.method === 'turn/start')).toHaveLength(submitted ? 1 : 0)
    expect(outcomes).toMatchObject([{ status: 'failed', failure: { kind: 'auth', retryable: false } }])
    expect(provider.connections).toHaveLength(0)
    await provider.shutdown()
  })

  it.each(['确认', '取消', '冲突', '拒绝'])('远程发轮的卡片只在有效回执时确认（%s）', async (result) => {
    let reply: (value: unknown) => void = () => {}
    const gate = new Promise<unknown>((resolve) => {
      reply = resolve
    })
    const { fake, provider } = remoteProvider([], {}, gate)
    const session = open(provider, recordingSink().sink)
    const onAccepted = vi.fn()
    try {
      const pending = session.startTurn({ ...turn, onAccepted })
      await until(() => fake.server.sent.some((message) => message.method === 'turn/start'))
      expect(onAccepted).not.toHaveBeenCalled()
      if (result === '取消') await session.stop()
      if (result === '冲突') fake.server.notify('turn/started', { threadId: 'thr_codex', turn: { id: 'other' } })
      reply(result === '拒绝' ? new RpcFailure('invalid input') : { turn: { id: 'turn_codex' } })
      if (result === '拒绝') await expect(pending).rejects.toThrow('invalid input')
      else await pending
      expect(onAccepted).toHaveBeenCalledTimes(result === '确认' ? 1 : 0)
      if (result === '取消') {
        expect(fake.server.sent.filter((message) => message.method === 'turn/interrupt')).toMatchObject([
          { params: { threadId: 'thr_codex', turnId: 'turn_codex' } },
        ])
        fake.server.notify('turn/completed', {
          threadId: 'thr_codex',
          turn: { id: 'turn_codex', status: 'interrupted' },
        })
      }
    } finally {
      await provider.shutdown()
    }
  })

  it('远程请求出错时，错误正文里的行号 401 不能使工作台登录失效', async () => {
    const unauthorized = vi.fn(() => 'lost' as const)
    const { provider } = remoteProvider([], { unauthorized }, new RpcFailure('invalid input at line 401'))
    await expect(open(provider, recordingSink().sink).startTurn(turn)).rejects.toThrow('invalid input at line 401')
    expect(unauthorized).not.toHaveBeenCalled()
    await provider.shutdown()
  })

  it.each(['进程退出', '通用报错', 'RPC 拒绝'])('远程认证失败（%s）保留不可重试的原因，丢弃原文', async (stage) => {
    const unauthorized = vi.fn(() => 'lost' as const)
    const { fake, provider } = remoteProvider(
      [],
      {
        unauthorized,
        summary: () => ({ usable: false, email: null, plan: null, problem: 'Codex 登录已失效' }),
      },
      stage === 'RPC 拒绝' ? new RpcFailure('401 private detail') : undefined,
    )
    const { sink, outcomes } = recordingSink()
    await open(provider, sink).startTurn(turn)
    if (stage !== 'RPC 拒绝') {
      fake.server.notify('error', {
        threadId: 'thr_codex',
        turnId: 'turn_codex',
        willRetry: false,
        error: { message: 'private detail', codexErrorInfo: 'unauthorized' },
      })
      if (stage === '进程退出') fake.server.exit?.('private detail')
      else
        fake.server.notify('turn/completed', {
          threadId: 'thr_codex',
          turn: {
            id: 'turn_codex',
            status: 'failed',
            error: { message: 'server', codexErrorInfo: 'serverOverloaded' },
          },
        })
    }
    await until(() => outcomes.length === 1)
    expect(outcomes).toMatchObject([
      { status: 'failed', error: 'Codex 登录已失效', failure: { kind: 'auth', retryable: false, status: 401 } },
    ])
    expect(JSON.stringify(outcomes)).not.toContain('private detail')
    expect(unauthorized).toHaveBeenCalledOnce()
    await provider.shutdown()
  })

  it('普通模式远程登录轮换时先登记新会话再清旧进程，恢复原线程只发新一轮', async () => {
    let token = 'first'
    const { fake, provider, launches } = remoteProvider([], {
      credential: async () => ({ method: 'chatgpt', token, clientId: null }),
    })
    const { sink, outcomes } = recordingSink()
    const session = open(provider, sink)
    const complete = (id: string) =>
      fake.server.notify('turn/completed', { threadId: 'thr_codex', turn: { id, status: 'completed' } })
    await session.startTurn(turn)
    complete('turn_codex')
    const old = provider.connections[0]
    const exit = fake.server.exit
    token = 'second'
    const next = session.startTurn({ ...turn, turnId: 'turn_2', text: '再读一次' })
    await until(() => old.retiring)
    await new Promise<void>((resolve) => setImmediate(resolve))
    expect(fake.server.sent.filter((msg) => msg.method === 'thread/resume')).toHaveLength(0)
    exit?.('')
    await next
    complete('turn_2')
    expect(launches.map((launch) => launch.env.ACCESS_TOKEN)).toEqual(['first', 'second'])
    expect(launches.every((launch) => !launch.env.OPENAI_API_KEY)).toBe(true)
    expect(provider.connections).toHaveLength(1)
    expect(provider.connections[0]).not.toBe(old)
    await expect(old.rpc.request('thread/read')).rejects.toThrow('process killed')
    expect(fake.server.sent.filter((msg) => msg.method === 'thread/resume')).toMatchObject([
      { params: { threadId: 'thr_codex' } },
    ])
    expect(fake.server.sent.filter((msg) => msg.method === 'turn/start')).toMatchObject([
      { params: { input: [{ text: '读镜头' }] } },
      { params: { input: [{ text: '再读一次' }] } },
    ])
    expect(outcomes.map((outcome) => outcome.status)).toEqual(['completed', 'completed'])
    await provider.shutdown()
  })

  it('改授权重开同一远程会话时，新会话也等旧进程退出再接原线程', async () => {
    const { fake, provider } = remoteProvider([])
    const { sink } = recordingSink()
    const session = open(provider, sink)
    const resumes = () => fake.server.sent.filter((msg) => msg.method === 'thread/resume')
    try {
      await session.startTurn(turn)
      fake.server.notify('turn/completed', { threadId: 'thr_codex', turn: { id: 'turn_codex', status: 'completed' } })
      const exit = fake.server.exit
      await session.close()
      const next = open(provider, sink, 'thr_codex').startTurn({ ...turn, turnId: 'turn_2' })
      await until(() => fake.server.spawns === 2 && provider.connections.length === 1)
      await new Promise<void>((resolve) => setImmediate(resolve))
      expect(resumes()).toHaveLength(0)
      exit?.('')
      await next
      expect(resumes()).toMatchObject([{ params: { threadId: 'thr_codex' } }])
    } finally {
      await provider.shutdown()
    }
  })

  it.each(['停止', '超时'])('远程登录轮换后旧进程没退出时不接原线程，也不发出本轮：%s', async (scenario) => {
    let token = 'first'
    const { fake, provider } = remoteProvider([], {
      credential: async () => ({ method: 'chatgpt', token, clientId: null }),
    })
    const { sink, outcomes } = recordingSink()
    const session = open(provider, sink)
    const calls = (method: string) => fake.server.sent.filter((msg) => msg.method === method)
    try {
      await session.startTurn(turn)
      fake.server.notify('turn/completed', { threadId: 'thr_codex', turn: { id: 'turn_codex', status: 'completed' } })
      const old = provider.connections[0]
      const exit = fake.server.exit
      token = 'second'
      if (scenario === '超时') vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      const beforeSend = vi.fn()
      const next = session.startTurn({ ...turn, turnId: 'turn_2', beforeSend })
      const settled = scenario === '超时' ? expect(next).rejects.toThrow('原来的 Codex 进程还没退出') : next
      await vi.waitUntil(() => old.retiring)
      await new Promise<void>((resolve) => setImmediate(resolve))
      if (scenario === '停止') await session.stop()
      else await vi.advanceTimersByTimeAsync(20_001)
      await settled
      if (scenario === '停止') expect(outcomes.map((outcome) => outcome.status)).toEqual(['completed', 'interrupted'])
      expect(beforeSend).not.toHaveBeenCalled()
      expect(calls('thread/resume')).toHaveLength(0)
      expect(calls('turn/start')).toHaveLength(1)
      vi.useRealTimers()
      exit?.('')
      await session.startTurn({ ...turn, turnId: 'turn_3' })
      expect(calls('thread/resume')).toMatchObject([{ params: { threadId: 'thr_codex' } }])
      expect(calls('turn/start')).toHaveLength(2)
    } finally {
      vi.useRealTimers()
      await provider.shutdown()
    }
  })

  it('每一轮都关掉本机环境并读回核对；沙箱里只带自己的数据目录，图片按内容交', async () => {
    const { fake, provider, launches } = remoteProvider([])
    const recorded = recordingSink()
    const session = open(provider, recorded.sink)
    await session.startTurn({ ...turn, images: [{ mimeType: 'image/png', data: 'AAAA', path: '/home/owner/a.png' }] })
    const methods = fake.server.sent.map((message) => message.method).filter(Boolean)
    expect(methods.indexOf('thread/settings/update')).toBeLessThan(methods.indexOf('turn/start'))
    expect(methods.indexOf('thread/read')).toBeLessThan(methods.indexOf('turn/start'))
    const start = fake.server.sent.find((message) => message.method === 'thread/start')?.params as Fields
    const turnStart = fake.server.sent.find((message) => message.method === 'turn/start')?.params as Fields
    expect(start.environments).toEqual([])
    expect(turnStart.environments).toEqual([])
    expect(turnStart.cwd).toBe(join(bin.dir, 'work'))
    expect(JSON.stringify(turnStart.input)).not.toContain('/home/owner/a.png')
    expect(JSON.stringify(turnStart.input)).toContain('data:image/png;base64,AAAA')
    expect(launches[0].command).toBe('bwrap')
    expect(launches[0].env.CODEX_HOME).toBe(join(bin.dir, 'home'))
    expect(launches[0].args.join(' ')).toContain('features.goals=false')
    expect(launches[0].args.join(' ')).toContain('features.shell_snapshot=false')
    expect(fake.server.sent.some((message) => message.method === 'skills/extraRoots/set')).toBe(false)
  })

  it.each(['turn/start', 'turn/steer'])('远程 %s 在读回隔离结果后才同步复核授权', async (method) => {
    let reads = 0
    let allowed = true
    const { fake, provider } = remoteProvider(async () => {
      await Promise.resolve()
      if (++reads === (method === 'turn/start' ? 1 : 2)) allowed = false
      return { thread: { id: 'thr_codex', cwd: join(bin.dir, 'work'), environments: [] } }
    })
    const session = open(provider, recordingSink().sink)
    const beforeSend = vi.fn(() => {
      if (!allowed) throw new Error('已撤权')
    })
    if (method === 'turn/start') await expect(session.startTurn({ ...turn, beforeSend })).rejects.toThrow('已撤权')
    else {
      await session.startTurn(turn)
      await expect(session.steer({ steerId: 'steer', text: '插话', images: [], beforeSend })).resolves.toBe('missed')
    }
    expect(beforeSend).toHaveBeenCalledOnce()
    expect(fake.server.sent.some((message) => message.method === method)).toBe(false)
    await provider.shutdown()
  })

  it('远程自检未过时不启动远程进程，同一个驱动的本机会话仍能开始', async () => {
    const { fake, provider, launches } = remoteProvider([])
    const remote = open(provider, recordingSink().sink, null, () => {
      throw new Error('隔离自检失败')
    })
    await expect(remote.startTurn(turn)).rejects.toThrow('隔离自检失败')
    expect(launches).toEqual([])
    expect(fake.server.spawns).toBe(0)
    const local = provider.open({
      threadId: 'thr_local',
      cwd: bin.dir,
      providerSessionId: null,
      resume: false,
      model: turn.model,
      permissionMode: 'supervised',
      mcpServers: [],
      sink: recordingSink().sink,
    })
    await local.startTurn(turn)
    const starts = fake.server.sent.filter((msg) => msg.method === 'turn/start')
    expect(starts).toHaveLength(1)
    expect((starts[0].params as Fields).cwd).toBe(bin.dir)
    expect(launches).toEqual([])
    await provider.shutdown()
  })

  it('远程读回期间隔离变更，取消本轮，不进入发送', async () => {
    let key = 'passed'
    const { fake, provider } = remoteProvider(() => {
      key = 'new'
      return { thread: { id: 'thr_codex', cwd: join(bin.dir, 'work'), environments: [] } }
    })
    const session = open(provider, recordingSink().sink, null, () => key)
    await expect(session.startTurn(turn)).rejects.toThrow('隔离组件已变更')
    expect(fake.server.sent.some((message) => message.method === 'turn/start')).toBe(false)
    await provider.shutdown()
  })

  it.each([new RpcFailure('unknown method'), { thread: { id: 'thr_codex', cwd: '/project', environments: [] } }, {}])(
    '远程读回失败、工作目录不符或响应缺失写明原因',
    async (reply) => {
      const { fake, provider } = remoteProvider(() => reply)
      await expect(open(provider, recordingSink().sink).startTurn(turn)).rejects.toThrow(
        '无法读取 Codex 会话的执行环境',
      )
      expect(fake.server.sent.some((message) => message.method === 'turn/start')).toBe(false)
      await provider.shutdown()
    },
  )

  it('恢复后派生时父子会话都关环境并读回，接受独立回环地址上的同一桥接', async () => {
    const { fake, provider } = remoteProvider([], {}, undefined, true)
    await open(
      provider,
      recordingSink().sink,
      'thr_codex',
      undefined,
      'http://127.13.5.2:2089/agent/mcp/remote',
    ).startTurn(turn)
    const methods = fake.server.sent.filter((msg) =>
      ['thread/resume', 'thread/fork', 'thread/read', 'turn/start'].includes(String(msg.method)),
    )
    expect(methods.map((msg) => msg.method)).toEqual([
      'thread/resume',
      'thread/read',
      'thread/fork',
      'thread/read',
      'turn/start',
    ])
    for (const msg of methods.filter((m) => m.method !== 'thread/read'))
      expect((msg.params as Fields).environments).toEqual([])
    expect((methods[3].params as Fields).threadId).toBe('thr_forked')
    await provider.shutdown()
  })

  it('拒绝项目以外的 MCP 工具入口', async () => {
    const { fake, provider } = remoteProvider([])
    const session = open(provider, recordingSink().sink, null, undefined, 'http://127.0.0.1:1/agent/mcp/editor')
    await expect(session.startTurn(turn)).rejects.toThrow('只能连接本机的远程项目桥接')
    expect(fake.server.sent.some((message) => message.method === 'thread/start')).toBe(false)
    await provider.shutdown()
  })

  it('读回的环境不是空列表就不发这一轮，写明原因', async () => {
    const { fake, provider } = remoteProvider([{ environmentId: 'local' }])
    const recorded = recordingSink()
    const session = open(provider, recorded.sink)
    await expect(session.startTurn(turn)).rejects.toThrow('无法关闭 Codex 会话的本机执行环境')
    expect(fake.server.sent.some((message) => message.method === 'turn/start')).toBe(false)
  })

  it('读不到环境字段（升级后改了名）也不发', async () => {
    const { fake, provider } = remoteProvider(undefined)
    const session = open(provider, recordingSink().sink)
    await expect(session.startTurn(turn)).rejects.toThrow()
    expect(fake.server.sent.some((message) => message.method === 'turn/start')).toBe(false)
  })

  it('恢复会话后同样先关环境再发', async () => {
    const { fake, provider } = remoteProvider([])
    const session = open(provider, recordingSink().sink, 'thr_codex')
    await session.startTurn(turn)
    const methods = fake.server.sent.map((message) => message.method).filter(Boolean)
    expect(methods).toContain('thread/resume')
    expect(methods.indexOf('thread/settings/update')).toBeGreaterThan(methods.indexOf('thread/resume'))
    expect(methods.indexOf('thread/read')).toBeLessThan(methods.indexOf('turn/start'))
  })

  it('本机工具的请求一律拒绝，不问负责人；用了本机工具就停下这一轮', async () => {
    const { fake, provider } = remoteProvider([])
    const recorded = recordingSink()
    const session = open(provider, recorded.sink)
    await session.startTurn(turn)
    const reply = await fake.server.request(900, 'item/commandExecution/requestApproval', {
      threadId: 'thr_codex',
      turnId: 'turn_codex',
      itemId: 'exec-1',
      command: 'cat /etc/passwd',
    })
    expect(JSON.stringify(reply)).toContain('decline')
    expect(recorded.approvals).toEqual([])
    fake.server.notify('item/completed', {
      threadId: 'thr_codex',
      turnId: 'turn_codex',
      item: { id: 'exec-1', type: 'commandExecution', status: 'completed', command: 'cat x' },
    })
    expect([...recorded.items.values()].some((item) => item.type === 'notice' && item.tone === 'error')).toBe(true)
  })
})
