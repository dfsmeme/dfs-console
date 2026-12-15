import { chmodSync, lstatSync, readFileSync, readlinkSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ApprovalRequest, PermissionMode, ThreadItem } from '../../shared/api.ts'
import { tempDir, until, writeText } from '../testing.ts'
import {
  AGY_CATALOG_TTL_MS,
  AGY_ENV,
  AGY_FORGET_ARGS,
  AGY_INSTALL_HINT,
  AGY_LAUNCH_ARGS,
  AGY_LOGIN_HINT,
  AntigravityProvider,
  agyAdvisory,
  agyCatalogModels,
  agyOutdatedHint,
} from './antigravity.ts'
import {
  AGY_MIN_VERSION,
  agyForm,
  agyFormResponse,
  agyInteractionQuestion,
  agyInteractionResponse,
  agyModels,
  agyOwnsToolCall,
  agyToolItem,
  agyVersionTooOld,
} from './antigravity-mapping.ts'
import { type CodexProcess, JsonLineRpc, type RpcHandlers } from './codex-rpc.ts'
import { buildSessionConfig, type SessionConfig } from './session-config.ts'
import type { AgentSkills } from './skills.ts'
import type { AgentSink, ApprovalAnswer, ToolImageData, TurnOutcome } from './types.ts'

type Fields = Record<string, unknown>
type Recorded = { notification?: string; request?: string; response?: string; params?: Fields; result?: Fields }

const fixture = JSON.parse(
  readFileSync(new URL('../test-fixtures/agents/antigravity-turn.json', import.meta.url), 'utf8'),
) as Recorded[]
const mcpFixture = JSON.parse(
  readFileSync(new URL('../test-fixtures/agents/antigravity-mcp-call.json', import.meta.url), 'utf8'),
) as { sessionId: string; messages: Recorded[]; outputs: Record<string, string> }
const recorded = (method: string) => fixture.find((entry) => entry.response === method)?.result as Fields
const SESSION_ID = (recorded('session/new') as { sessionId: string }).sessionId

class RpcFailure {
  readonly code: number
  readonly message: string

  constructor(code: number, message: string) {
    this.code = code
    this.message = message
  }
}

interface FakeAgy {
  sent: Fields[]
  args: string[][]
  env: Record<string, string | undefined>[]
  spawns: number
  notify: (method: string, params: unknown) => void
  request: (id: string, method: string, params: unknown) => Promise<Fields>
}

function fakeAgy(respond: (message: Fields) => unknown) {
  const agy: FakeAgy = { sent: [], args: [], env: [], spawns: 0, notify: () => {}, request: async () => ({}) }
  const spawn = (
    _executable: string,
    env: Record<string, string | undefined>,
    handlers: RpcHandlers,
    args: string[],
  ): CodexProcess => {
    agy.spawns++
    agy.args.push(args)
    agy.env.push(env)
    const rpc: JsonLineRpc = new JsonLineRpc(
      (line) => {
        const message = JSON.parse(line) as Fields
        agy.sent.push(message)
        if (message.method && message.id !== undefined) {
          void Promise.resolve(respond(message)).then((result) =>
            rpc.receive(
              JSON.stringify(
                result instanceof RpcFailure
                  ? { jsonrpc: '2.0', id: message.id, error: { code: result.code, message: result.message } }
                  : { jsonrpc: '2.0', id: message.id, result },
              ),
            ),
          )
        }
      },
      handlers,
      { jsonrpc: true },
    )
    agy.notify = (method, params) => rpc.receive(JSON.stringify({ jsonrpc: '2.0', method, params }))
    agy.request = async (id, method, params) => {
      rpc.receive(JSON.stringify({ jsonrpc: '2.0', id, method, params }))
      return until(() => agy.sent.find((message) => message.id === id && !message.method))
    }
    return { rpc, exited: new Promise(() => {}), kill: () => {} }
  }
  return { agy, spawn }
}

function deferred<T>() {
  let resolve: (value: T) => void = () => {}
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

function responder(prompts: { resolve: (value: Fields) => void }[] = []) {
  return (message: Fields) => {
    switch (message.method) {
      case 'initialize':
        return recorded('initialize')
      case 'session/new':
        return recorded('session/new')
      case 'session/resume':
        return recorded('session/new')
      case 'session/set_config_option':
        return recorded('session/set_config_option')
      case 'session/prompt': {
        const wait = deferred<Fields>()
        prompts.push(wait)
        return wait.promise
      }
      default:
        return {}
    }
  }
}

function recordingSink(
  answer: (request: ApprovalRequest) => ApprovalAnswer = () => ({ decision: 'accept', feedback: null }),
) {
  const items = new Map<string, ThreadItem>()
  const approvals: { itemId: string | null; request: ApprovalRequest }[] = []
  const outcomes: TurnOutcome[] = []
  const sessions: string[] = []
  const images: ToolImageData[] = []
  const sink: AgentSink = {
    item: (itemId, item) => items.set(itemId, item),
    approval: async (itemId, request) => {
      approvals.push({ itemId, request })
      return answer(request)
    },
    image: (image) => {
      images.push(image)
      return { hash: `h${images.length}`, mimeType: image.mimeType, caption: image.caption }
    },
    providerSession: (id) => sessions.push(id),
    turnEnded: (outcome) => outcomes.push(outcome),
  }
  return { sink, items, approvals, outcomes, sessions, images }
}

let bin: ReturnType<typeof tempDir>
let data: ReturnType<typeof tempDir>

function agyConfig(version = '1.5.25'): SessionConfig {
  writeText(join(bin.dir, 'agy'), `#!/bin/sh\necho "${version}"\n`)
  chmodSync(join(bin.dir, 'agy'), 0o755)
  return buildSessionConfig({
    provider: 'antigravity',
    command: 'agy',
    configDir: null,
    launchArgs: [],
    variables: [],
    base: { PATH: bin.dir },
    generation: 0,
  })
}

function skills(): AgentSkills {
  const pluginDir = join(data.dir, 'agent-skills', 'abc')
  writeText(join(pluginDir, 'skills', 'storyboard-design', 'SKILL.md'), '---\nname: storyboard-design\n---\n')
  return {
    pluginDir,
    skillsRoot: join(pluginDir, 'skills'),
    skills: [
      {
        name: 'storyboard-design',
        description: '做设计',
        file: join(pluginDir, 'skills', 'storyboard-design', 'SKILL.md'),
      },
    ],
  }
}

function replay(agy: FakeAgy, sessionId = SESSION_ID) {
  let id = 100
  const pending: Promise<Fields>[] = []
  for (const entry of fixture) {
    if (entry.notification) agy.notify(entry.notification, { ...entry.params, sessionId })
    if (entry.request) pending.push(agy.request(`r${id++}`, entry.request, { ...entry.params, sessionId }))
  }
  return pending
}

beforeEach(() => {
  bin = tempDir('dfs-agy-bin-')
  data = tempDir('dfs-agy-data-')
})

afterEach(() => {
  bin.remove()
  data.remove()
})

function openSession(
  options: {
    mode?: PermissionMode
    providerSessionId?: string | null
    answer?: (request: ApprovalRequest) => ApprovalAnswer
    prompts?: { resolve: (value: Fields) => void }[]
    console?: boolean
  } = {},
) {
  const prompts = options.prompts ?? []
  const { agy, spawn } = fakeAgy(responder(prompts))
  const config = agyConfig()
  const provider = new AntigravityProvider({ spawn, config: () => config, probeDir: join(data.dir, 'probe') })
  const recording = recordingSink(options.answer)
  const session = provider.open({
    threadId: 'thr',
    cwd: '/work/video',
    providerSessionId: options.providerSessionId ?? null,
    resume: Boolean(options.providerSessionId),
    model: 'gemini-4-carbon',
    permissionMode: options.mode ?? 'supervised',
    mcpServers: [
      { name: 'storyboard', url: 'http://127.0.0.1:9010/agent/mcp/storyboard', headers: { Authorization: 'Bearer t' } },
      ...(options.console
        ? [{ name: 'console', url: 'http://127.0.0.1:9010/agent/mcp/console', headers: { Authorization: 'Bearer t' } }]
        : []),
    ],
    instructions: '工作台说明',
    skills: skills(),
    sink: recording.sink,
  })
  return { agy, provider, session, prompts, ...recording }
}

const turnRequest = (mode: PermissionMode = 'supervised') => ({
  turnId: 'turn-1',
  text: '拆粗分镜',
  model: 'gemini-4-carbon',
  permissionMode: mode,
  traits: { effort: 'low', fast: false, ultracode: false },
})

describe('Antigravity 的模型和版本', () => {
  it('agy 列的模型按家族归并，后缀是推理强度', () => {
    const models = agyModels(
      'gemini-4-neon-high\tGemini 4 Neon (High)\ngemini-4-neon-low\tGemini 4 Neon (Low)\ngemini-pro-orchestrator-neon\tOrchestrator (Neon)\nclaude-opus-5-5-medium\tClaude Opus 5.5 (Medium)\n',
    )
    expect(models.map((model) => [model.id, model.name, model.efforts])).toEqual([
      ['gemini-4-neon', 'Gemini 4 Neon', ['low', 'high']],
      ['gemini-pro-orchestrator-neon', 'Orchestrator (Neon)', []],
      ['claude-opus-5-5', 'Claude Opus 5.5', ['medium']],
    ])
  })

  it('会话给的模型按 agy 的模型选项排，当前的是默认', () => {
    const catalog = agyCatalogModels(recorded('session/new'))
    expect(catalog.models[0]?.id).toBe('gemini-4-neon')
    expect(catalog.models.find((model) => model.id === 'gemini-4-carbon')?.efforts).toEqual(['low', 'medium', 'high'])
    expect(catalog.defaultModel).toBe('gemini-4-neon')
  })

  it('低于两家参考实现要求的版本时写明要升级', () => {
    expect(agyVersionTooOld('1.5.14')).toBe(true)
    expect(agyVersionTooOld(AGY_MIN_VERSION)).toBe(false)
    expect(agyVersionTooOld('1.6.0')).toBe(false)
    expect(agyAdvisory('1.5.2')).toMatchObject({ status: 'behind', command: 'agy update', canUpdate: false })
    expect(agyAdvisory('1.5.2').message).toBe(agyOutdatedHint('1.5.2'))
    expect(agyAdvisory('1.5.25').status).toBe('current')
  })
})

describe('Antigravity 的状态', () => {
  it('agy acp 启动时退出：和超时走同一条路，归"助手启动失败"，详情带 stderr 最后几行', async () => {
    const spawn = (): CodexProcess => {
      const rpc = new JsonLineRpc(() => {}, { notification: () => {}, request: async () => ({}) })
      let exit = (_: string) => {}
      const exited = new Promise<string>((resolve) => {
        exit = resolve
      })
      setTimeout(() => {
        rpc.close(new Error('exited'))
        exit('panic: no config')
      }, 5)
      return { rpc, exited, kill: () => {}, tail: () => 'panic: no config', onOutput: () => () => {}, end: () => {} }
    }
    const config = agyConfig()
    const provider = new AntigravityProvider({ spawn, config: () => config, probeDir: join(data.dir, 'probe') })
    const error = await provider.connect(config).catch((e) => e)
    expect(error.message).toBe('agy acp 未响应 initialize\npanic: no config')
    expect(error.failure).toMatchObject({ kind: 'startup', retryable: false })
  })

  it('启动官方的 agy acp，关掉自动更新，不调 authenticate；模型和套餐取自 agy', async () => {
    const { agy, spawn } = fakeAgy(responder())
    const config = agyConfig()
    const provider = new AntigravityProvider({ spawn, config: () => config, probeDir: join(data.dir, 'probe') })
    const status = await provider.status()
    expect(agy.args[0]).toEqual(AGY_LAUNCH_ARGS)
    expect(agy.env[0]).toMatchObject(AGY_ENV)
    expect(agy.sent.map((message) => message.method)).not.toContain('authenticate')
    expect(agy.sent.every((message) => message.jsonrpc === '2.0')).toBe(true)
    expect(status).toMatchObject({
      installed: true,
      version: '1.5.25',
      loggedIn: true,
      account: { email: null, plan: 'Google AI Pro' },
      defaultModel: 'gemini-4-neon',
      problem: null,
    })
    expect(agy.sent.find((message) => message.method === 'session/new')?.params).toEqual({
      cwd: join(data.dir, 'probe'),
      mcpServers: [],
    })
    expect(agy.sent.some((message) => message.method === 'session/close')).toBe(true)
    await provider.status({ refresh: false })
    expect(agy.sent.filter((message) => message.method === 'session/new')).toHaveLength(1)
  })

  it('模型清单最多缓存一天；agy 换了版本马上重探；重探都用新起的 agy 进程', async () => {
    const { agy, spawn } = fakeAgy(responder())
    let config = agyConfig()
    let now = 1_000_000
    const provider = new AntigravityProvider({
      spawn,
      config: () => config,
      probeDir: join(data.dir, 'probe'),
      now: () => now,
    })
    const probes = () => agy.sent.filter((message) => message.method === 'session/new').length
    await provider.status()
    expect([probes(), agy.spawns]).toEqual([1, 1])
    now += 2 * 60_000
    await provider.status()
    expect([probes(), agy.spawns]).toEqual([1, 1])
    now += AGY_CATALOG_TTL_MS
    await provider.status()
    expect([probes(), agy.spawns]).toEqual([2, 2])
    config = agyConfig('1.5.30')
    now += 2 * 60_000
    expect(await provider.status()).toMatchObject({ version: '1.5.30', loggedIn: true })
    expect([probes(), agy.spawns]).toEqual([3, 3])
    await provider.status({ refresh: true })
    expect([probes(), agy.spawns]).toEqual([4, 4])
  })

  it('没登录时写明在终端里运行 agy 登录', async () => {
    const { agy, spawn } = fakeAgy((message) =>
      message.method === 'session/new' ? new RpcFailure(-32000, 'Authentication required') : responder()(message),
    )
    const config = agyConfig()
    const provider = new AntigravityProvider({ spawn, config: () => config, probeDir: join(data.dir, 'probe') })
    const status = await provider.status()
    expect(status).toMatchObject({ installed: true, loggedIn: false, problem: AGY_LOGIN_HINT() })
    expect(agy.sent.map((message) => message.method)).not.toContain('authenticate')
  })

  it('版本太旧时不起 agy acp，写明升级', async () => {
    const { agy, spawn } = fakeAgy(responder())
    const config = agyConfig('1.5.3')
    const provider = new AntigravityProvider({ spawn, config: () => config })
    const status = await provider.status()
    expect(status.problem).toBe(agyOutdatedHint('1.5.3'))
    expect(agy.spawns).toBe(0)
  })

  it('找不到 agy 时写明怎么装', async () => {
    const { spawn } = fakeAgy(responder())
    const config = buildSessionConfig({
      provider: 'antigravity',
      command: 'agy',
      configDir: null,
      launchArgs: [],
      variables: [],
      base: { PATH: bin.dir },
      generation: 0,
    })
    const provider = new AntigravityProvider({ spawn, config: () => config })
    expect((await provider.status()).problem).toBe(AGY_INSTALL_HINT())
  })
})

describe('Antigravity 的会话', () => {
  it('新会话带工作台说明、插件的 MCP 和只给这个会话的 skill 目录；按选的模型、强度、权限设好再发', async () => {
    const { agy, session, sessions } = openSession()
    await session.startTurn(turnRequest())
    const created = agy.sent.find((message) => message.method === 'session/new')?.params as Fields
    expect(created).toEqual({
      cwd: '/work/video',
      mcpServers: [
        {
          type: 'http',
          name: 'storyboard',
          url: 'http://127.0.0.1:9010/agent/mcp/storyboard',
          headers: [{ name: 'Authorization', value: 'Bearer t' }],
        },
      ],
      additionalDirectories: [join(data.dir, 'agent-skills', 'abc')],
      _meta: { antigravity: { systemPrompt: { append: '工作台说明' } } },
    })
    const link = join(data.dir, 'agent-skills', 'abc', '.agents', 'skills')
    expect(lstatSync(link).isSymbolicLink()).toBe(true)
    expect(readlinkSync(link)).toBe(join('..', 'skills'))
    expect(sessions).toEqual([SESSION_ID])
    const options = agy.sent
      .filter((message) => message.method === 'session/set_config_option')
      .map((message) => [(message.params as Fields).configId, (message.params as Fields).value])
    expect(options).toEqual([
      ['model', 'gemini-4-carbon'],
      ['thought_level', 'low'],
    ])
    const prompt = agy.sent.find((message) => message.method === 'session/prompt')?.params as Fields
    expect(prompt.prompt).toEqual([{ type: 'text', text: '拆粗分镜' }])
  })

  it('权限模式对到 agy 的模式', async () => {
    const { agy, session } = openSession({ mode: 'auto-accept-edits' })
    await session.startTurn(turnRequest('auto-accept-edits'))
    expect(
      agy.sent.some(
        (message) =>
          message.method === 'session/set_config_option' &&
          (message.params as Fields).configId === 'mode' &&
          (message.params as Fields).value === 'accept-edits',
      ),
    ).toBe(true)
  })

  it('录下来的一轮：改文件、跑命令、插件工具、计划、问题、回复都进工作记录，插件工具不问', async () => {
    const answer = (request: ApprovalRequest): ApprovalAnswer =>
      request.kind === 'question'
        ? { decision: 'accept', feedback: null, answers: [{ picked: ['keep'], other: null, note: '留着' }] }
        : { decision: 'accept', feedback: null }
    const { agy, session, items, approvals, outcomes, prompts } = openSession({ answer })
    await session.startTurn(turnRequest())
    const replies = await Promise.all(replay(agy))
    const all = [...items.values()]
    const changes = all.filter((item) => item.type === 'file_change')
    expect(changes).toEqual([
      {
        type: 'file_change',
        changes: [{ path: '/work/video/notes.txt', kind: 'update', diff: '@@ -0,0 +1,2 @@\n+hello\n+' }],
        status: 'completed',
      },
      {
        type: 'file_change',
        changes: [{ path: '/work/video/README.md', kind: 'update', diff: '-line two\n+line 2' }],
        status: 'completed',
      },
    ])
    expect(all.find((item) => item.type === 'command')).toMatchObject({
      command: 'cat notes.txt',
      output: 'hello\n',
      exitCode: 0,
      status: 'completed',
    })
    expect(all.find((item) => item.type === 'tool')).toMatchObject({
      name: 'storyboard/shout',
      input: '{\n  "text": "hi"\n}',
      status: 'completed',
    })
    expect(items.get('plan:turn-1')).toMatchObject({ type: 'plan' })
    expect(all.some((item) => item.type === 'file_read')).toBe(true)
    const text = all
      .filter((item) => item.type === 'assistant')
      .map((item) => (item.type === 'assistant' ? item.text : ''))
    expect(text.length).toBeGreaterThan(1)
    expect(text.join('')).toContain('All steps are complete')
    expect(approvals.map((approval) => approval.request.kind)).toEqual(['command', 'question'])
    expect(approvals[0]?.request).toMatchObject({ kind: 'command', command: 'cat notes.txt' })
    expect(approvals[1]?.request).toEqual({
      kind: 'question',
      questions: [
        {
          header: '',
          question: 'Should I keep notes.txt?',
          options: [
            { label: 'keep', description: '' },
            { label: 'delete', description: '' },
          ],
          multiSelect: false,
        },
      ],
    })
    expect(replies.map((reply) => reply.result)).toEqual([
      { outcome: { outcome: 'selected', optionId: 'allow' } },
      { outcome: { outcome: 'selected', optionId: 'allow' } },
      { action: 'accept', content: { q1: '1', q1_other: '留着' } },
    ])
    expect(outcomes).toEqual([])
    prompts[0]?.resolve({ stopReason: 'end_turn' })
    await until(() => outcomes.length)
    expect(outcomes).toEqual([{ status: 'completed' }])
    expect([...items.values()].every((item) => !('streaming' in item) || item.streaming === false)).toBe(true)
  })

  it('全部放行时命令也不问', async () => {
    const { agy, session, approvals } = openSession({ mode: 'full-access' })
    await session.startTurn(turnRequest('full-access'))
    const replies = await Promise.all(replay(agy))
    expect(approvals.map((approval) => approval.request.kind)).toEqual(['question'])
    expect(replies[0]?.result).toEqual({ outcome: { outcome: 'selected', optionId: 'allow' } })
  })

  it('拒绝时带上负责人写的话，再发一条接着这一轮', async () => {
    const { agy, session, prompts } = openSession({
      answer: (request) =>
        request.kind === 'question'
          ? { decision: 'cancel', feedback: null }
          : { decision: 'decline', feedback: '别跑命令' },
    })
    await session.startTurn(turnRequest())
    const reply = await agy.request('x1', 'session/request_permission', {
      ...(fixture.find((entry) => entry.request === 'session/request_permission')?.params as Fields),
      sessionId: SESSION_ID,
    })
    expect(reply.result).toEqual({ outcome: { outcome: 'selected', optionId: 'deny' } })
    await until(() => prompts.length === 2)
    const sent = agy.sent.filter((message) => message.method === 'session/prompt')
    expect((sent[1]?.params as Fields | undefined)?.prompt).toEqual([
      { type: 'text', text: 'The user declined this tool call and said:\n别跑命令' },
    ])
  })

  it('插话再发一条 prompt；先前那条结束不算这一轮结束，之后的回复是新的一段', async () => {
    const { agy, session, outcomes, prompts, items } = openSession()
    await session.startTurn(turnRequest())
    const reply = (text: string) =>
      agy.notify('session/update', {
        sessionId: SESSION_ID,
        update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } },
      })
    expect(await session.steer({ steerId: 's1', text: '顺便看看第二镜', images: [] })).toBe('delivered')
    const sent = agy.sent.filter((message) => message.method === 'session/prompt')
    expect(sent).toHaveLength(2)
    expect((sent[1]?.params as Fields | undefined)?.prompt).toEqual([{ type: 'text', text: '顺便看看第二镜' }])
    await until(() => prompts.length === 2)
    reply('先回第一条')
    prompts[0]?.resolve({ stopReason: 'end_turn' })
    await new Promise((resolve) => setTimeout(resolve, 20))
    reply('再回插话')
    expect(outcomes).toEqual([])
    expect([...items.entries()].map(([id, item]) => [id, 'text' in item ? item.text : ''])).toEqual([
      ['turn-1:assistant:1', '先回第一条'],
      ['turn-1:assistant:2', '再回插话'],
    ])
    prompts[1]?.resolve({ stopReason: 'end_turn' })
    await until(() => outcomes.length)
    expect(outcomes).toEqual([{ status: 'completed' }])
    expect(await session.steer({ steerId: 's2', text: '晚了', images: [] })).toBe('missed')
  })

  it('停下发 session/cancel，这一轮按中断结束', async () => {
    const { agy, session, outcomes, prompts } = openSession()
    await session.startTurn(turnRequest())
    const stopping = session.stop()
    await until(() => agy.sent.find((message) => message.method === 'session/cancel'))
    expect(agy.sent.find((message) => message.method === 'session/cancel')).toMatchObject({
      params: { sessionId: SESSION_ID },
    })
    prompts[0]?.resolve({ stopReason: 'cancelled' })
    await stopping
    expect(outcomes).toEqual([{ status: 'interrupted', reason: null }])
  })

  it('重启后用 agy 的恢复会话接着聊，不重放历史，不再开新会话', async () => {
    const { agy, session, sessions } = openSession({ providerSessionId: 'saved-session' })
    await session.startTurn(turnRequest())
    const methods = agy.sent.map((message) => message.method)
    expect(methods).toContain('session/resume')
    expect(methods).not.toContain('session/new')
    expect(methods).not.toContain('session/load')
    expect(
      (agy.sent.find((message) => message.method === 'session/resume')?.params as Fields | undefined)?.sessionId,
    ).toBe('saved-session')
    expect(sessions).toEqual([])
  })

  it('没登录时这一轮直接说明要在终端里登录', async () => {
    const { agy, spawn } = fakeAgy((message) =>
      message.method === 'session/new' ? new RpcFailure(-32000, 'Authentication required') : responder()(message),
    )
    const config = agyConfig()
    const provider = new AntigravityProvider({ spawn, config: () => config })
    const recording = recordingSink()
    const session = provider.open({
      threadId: 'thr',
      cwd: '/work/video',
      providerSessionId: null,
      resume: false,
      model: 'gemini-4-carbon',
      permissionMode: 'supervised',
      mcpServers: [],
      sink: recording.sink,
    })
    await expect(session.startTurn(turnRequest())).rejects.toThrow(AGY_LOGIN_HINT())
    expect(agy.sent.map((message) => message.method)).not.toContain('authenticate')
  })

  it('工具返回里卸到 agy 自己目录的图片按这个会话的路径读进来', async () => {
    const brain = join(data.dir, 'brain', SESSION_ID)
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64',
    )
    writeText(join(brain, 'media_0.png'), png)
    writeText(join(data.dir, 'brain', 'other', 'media_0.png'), png)
    const { agy, session, items, images } = openSession()
    await session.startTurn(turnRequest())
    const output = `HI\n[Resource offloaded to file://${join(brain, 'media_0.png')}]\n[Resource offloaded to file://${join(data.dir, 'brain', 'other', 'media_0.png')}]`
    agy.notify('session/update', {
      sessionId: SESSION_ID,
      update: {
        sessionUpdate: 'tool_call_update',
        toolCallId: 'call_img',
        name: 'mcp_storyboard_shout',
        status: 'completed',
        kind: 'other',
        rawInput: { text: 'hi', toolSummary: 'x' },
        content: [{ type: 'content', content: { type: 'text', text: output } }],
      },
    })
    expect(images).toEqual([{ mimeType: 'image/png', data: png.toString('base64'), caption: null }])
    expect(items.get('call_img')).toMatchObject({ type: 'tool', output: 'HI', images: [{ hash: 'h1' }] })
  })

  it('思考和回复分段：中间隔着工具调用就是新的一段', async () => {
    const { agy, session, items } = openSession()
    await session.startTurn(turnRequest())
    const chunk = (kind: string, text: string) =>
      agy.notify('session/update', {
        sessionId: SESSION_ID,
        update: { sessionUpdate: kind, content: { type: 'text', text } },
      })
    chunk('agent_thought_chunk', '想一想')
    chunk('agent_message_chunk', '先读')
    chunk('agent_message_chunk', '文件')
    chunk('agent_message_chunk', '⚠ Model produced invalid output.')
    agy.notify('session/update', {
      sessionId: SESSION_ID,
      update: {
        sessionUpdate: 'tool_call',
        toolCallId: 'c1',
        name: 'read_file',
        kind: 'read',
        status: 'in_progress',
        rawInput: { Path: '/work/video/a.md' },
      },
    })
    chunk('agent_message_chunk', '读完了')
    expect([...items.entries()].map(([id, item]) => [id, item.type, 'text' in item ? item.text : ''])).toEqual([
      ['turn-1:reasoning:1', 'reasoning', '想一想'],
      ['turn-1:assistant:2', 'assistant', '先读文件'],
      ['c1', 'file_read', ''],
      ['turn-1:assistant:3', 'assistant', '读完了'],
    ])
  })
})

describe('Antigravity 的问题卡片', () => {
  it('表单的选择题、多选和补充的话', () => {
    const params = {
      mode: 'form',
      message: 'The agent has 2 questions.',
      requestedSchema: {
        type: 'object',
        properties: {
          q1: {
            type: 'string',
            title: '颜色？',
            oneOf: [
              { const: '1', title: '红' },
              { const: '2', title: '蓝' },
            ],
          },
          q1_other: { type: 'string', title: 'Other' },
          q2: {
            type: 'array',
            title: '水果？',
            items: {
              anyOf: [
                { const: '1', title: '苹果' },
                { const: '2', title: '梨' },
              ],
            },
          },
          q2_other: { type: 'string', title: 'Other' },
        },
      },
    }
    const form = agyForm(params)
    expect(form?.questions.map((question) => [question.question, question.multiSelect])).toEqual([
      ['颜色？', false],
      ['水果？', true],
    ])
    if (!form) throw new Error('没认出表单')
    expect(
      agyFormResponse(form, {
        decision: 'accept',
        feedback: null,
        answers: [
          { picked: [], other: '绿', note: null },
          { picked: ['苹果', '梨'], other: null, note: null },
        ],
      }),
    ).toEqual({ action: 'accept', content: { q1_other: '绿', q2: ['1', '2'] } })
    expect(agyFormResponse(form, { decision: 'cancel', feedback: null })).toEqual({ action: 'cancel' })
  })

  it('interaction_ 开头的批准请求是提问，按选项答', () => {
    const params = {
      toolCall: { toolCallId: 'interaction_1', title: '继续吗？' },
      options: [
        { optionId: 'a', name: '继续', kind: 'allow_once' },
        { optionId: 'b', name: '算了', kind: 'reject_once' },
      ],
    }
    expect(agyInteractionQuestion(params).options.map((option) => option.label)).toEqual(['继续', '算了'])
    expect(
      agyInteractionResponse(params, {
        decision: 'accept',
        feedback: null,
        answers: [{ picked: ['算了'], other: null, note: null }],
      }),
    ).toEqual({ outcome: { outcome: 'selected', optionId: 'b' } })
  })

  it('agy 自己的提问工具不单独进工作记录', () => {
    expect(agyToolItem({ name: 'ask_question', kind: 'other', status: 'completed' }, [])).toBeNull()
  })
})

describe('Antigravity 的 MCP 工具：agy 报成 call_mcp_tool、kind execute', () => {
  const CALL_ID = 'call_16034104854393820196'
  const servers = ['storyboard', 'console']

  function mcpMessages(tool?: { name: string; args: Fields; server?: string }) {
    let text = JSON.stringify(mcpFixture.messages)
      .replaceAll('/agy/', `${data.dir}/`)
      .replaceAll(mcpFixture.sessionId, SESSION_ID)
    if (tool) {
      text = text
        .replaceAll('orchestrator_capabilities', tool.name)
        .replaceAll('"Arguments":{}', `"Arguments":${JSON.stringify(tool.args)}`)
        .replaceAll('"ServerName":"console"', `"ServerName":"${tool.server ?? 'console'}"`)
    }
    return JSON.parse(text) as Recorded[]
  }

  function outputFile(text: string) {
    writeText(join(data.dir, 'brain', SESSION_ID, '.system_generated', 'steps', '2', 'output.txt'), text)
  }

  async function replayCall(mode: PermissionMode, messages: Recorded[]) {
    const opened = openSession({ mode, console: true })
    await opened.session.startTurn(turnRequest(mode))
    const replies: Fields[] = []
    for (const entry of messages) {
      if (entry.notification) opened.agy.notify(entry.notification, entry.params)
      if (entry.request) replies.push(await opened.agy.request('m1', entry.request, entry.params))
    }
    return { ...opened, replies }
  }

  it('录下来的一次调用：记成 console/<工具> 的工具条目，返回从 agy 卸到这个会话目录的文件里读；自己的工具不问', async () => {
    outputFile(mcpFixture.outputs['steps/2/output.txt'] as string)
    const { items, approvals, replies } = await replayCall('auto', mcpMessages())
    expect(approvals).toEqual([])
    expect(replies[0]?.result).toEqual({ outcome: { outcome: 'selected', optionId: 'allow' } })
    const item = items.get(CALL_ID)
    expect(item).toMatchObject({
      type: 'tool',
      name: 'console/orchestrator_capabilities',
      input: '{}',
      status: 'completed',
    })
    expect(item?.type === 'tool' && JSON.parse(item.output)).toMatchObject({ you: { threadId: 'thr_recorded' } })
  })

  it('派子任务：条目是 console/delegate_task，输入带 task，返回带子会话的 threadId，界面能认成子任务卡片', async () => {
    outputFile(mcpFixture.outputs.delegate_task as string)
    const args = { isolation: 'shared', task: '设计第 5–8 条' }
    const { items } = await replayCall('full-access', mcpMessages({ name: 'delegate_task', args }))
    const item = items.get(CALL_ID)
    expect(item).toMatchObject({ type: 'tool', name: 'console/delegate_task', status: 'completed' })
    if (item?.type !== 'tool') throw new Error('不是工具条目')
    expect(JSON.parse(item.input)).toEqual(args)
    expect(JSON.parse(item.output)).toMatchObject({
      threadId: 'thr_464e1589-92b7-469e-8938-83b4c0f8df2b',
      title: '设计镜头：第 5–8 条',
    })
  })

  it('返回文件里卸出去的图片（look_at_keyframes 这类）也读进来，文字里去掉卸出的标记', async () => {
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64',
    )
    const media = join(data.dir, 'brain', SESSION_ID, '.system_generated', 'steps', '2', 'media_0.png')
    writeText(media, png)
    outputFile(`镜头 13.1（p13_s1）\n[Resource offloaded to file://${media}]`)
    const { items, images } = await replayCall(
      'full-access',
      mcpMessages({ name: 'look_at_keyframes', args: { ids: ['p13'] }, server: 'storyboard' }),
    )
    expect(images).toEqual([{ mimeType: 'image/png', data: png.toString('base64'), caption: null }])
    expect(items.get(CALL_ID)).toMatchObject({
      type: 'tool',
      name: 'storyboard/look_at_keyframes',
      output: '镜头 13.1（p13_s1）',
      images: [{ hash: 'h1' }],
    })
  })

  it('在跑的时候还没有返回；别的会话目录里的文件不读', async () => {
    writeText(join(data.dir, 'brain', 'other', '.system_generated', 'steps', '2', 'output.txt'), '别人的')
    const messages = mcpMessages().map((entry) =>
      JSON.parse(JSON.stringify(entry).replaceAll(`/brain/${SESSION_ID}/`, '/brain/other/')),
    ) as Recorded[]
    const running = await replayCall('full-access', messages.slice(0, 1))
    expect(running.items.get(CALL_ID)).toMatchObject({ type: 'tool', output: '', status: 'running' })
    const done = await replayCall('full-access', messages)
    const item = done.items.get(CALL_ID)
    expect(item?.type === 'tool' && item.output).not.toContain('别人的')
  })

  it('普通命令还是命令；别处的 MCP 服务是工具条目但要问', () => {
    const command = {
      name: 'run_command',
      kind: 'execute',
      status: 'completed',
      title: 'Run command',
      rawInput: { CommandLine: 'ls -la', Cwd: '/work/video' },
      rawOutput: { output: 'a.txt', exit_code: 0 },
    }
    expect(agyToolItem(command, servers)).toMatchObject({ type: 'command', command: 'ls -la', exitCode: 0 })
    expect(agyOwnsToolCall(command, servers)).toBe(false)
    const foreign = {
      name: 'call_mcp_tool',
      kind: 'execute',
      status: 'pending',
      title: 'MCP Tool search',
      rawInput: { Arguments: { q: 'x' }, ServerName: 'github', ToolName: 'search' },
    }
    expect(agyToolItem(foreign, servers)).toMatchObject({
      type: 'tool',
      name: 'github/search',
      input: '{\n  "q": "x"\n}',
    })
    expect(agyOwnsToolCall(foreign, servers)).toBe(false)
  })

  it('旧版的名字 mcp_<插件>_<工具> 不看 kind；没给 ToolName 时从标题取工具名', () => {
    const named = { name: 'mcp_console_delegate_task', kind: 'execute', status: 'running', rawInput: { task: '粗剪' } }
    expect(agyToolItem(named, servers)).toMatchObject({ type: 'tool', name: 'console/delegate_task' })
    expect(agyOwnsToolCall(named, servers)).toBe(true)
    const titled = {
      name: 'call_mcp_tool',
      kind: 'execute',
      status: 'running',
      title: 'MCP Tool delegate_task',
      rawInput: { Arguments: { task: '粗剪' }, ServerName: 'console' },
    }
    expect(agyToolItem(titled, servers)).toMatchObject({ type: 'tool', name: 'console/delegate_task' })
    expect(agyOwnsToolCall(titled, servers)).toBe(true)
  })
})

describe('Antigravity 的一次性会话（起标题）', () => {
  it('走同一个带 --disable-telemetry 的 agy acp：不挂 MCP，换模型和推理强度，只收回复的文字，用完关掉并从 agy 的会话记录里删掉', async () => {
    const prompts: { resolve: (value: Fields) => void }[] = []
    const { agy, spawn } = fakeAgy(responder(prompts))
    const config = agyConfig()
    const forgotten: { executable: string | null; id: string }[] = []
    const provider = new AntigravityProvider({
      spawn,
      config: () => config,
      probeDir: join(data.dir, 'probe'),
      forget: async (used, id) => {
        forgotten.push({ executable: used.executable, id })
      },
    })
    const reply = provider.oneShot({
      model: 'gemini-4-hydrogen',
      effort: 'low',
      prompt: '起标题',
      cwd: join(data.dir, 'titles'),
      timeoutMs: 5000,
    })
    await until(() => prompts.length === 1 || undefined)
    expect(agy.args[0]).toEqual(AGY_LAUNCH_ARGS)
    expect(AGY_LAUNCH_ARGS).toContain('--disable-telemetry')
    expect(agy.sent.find((message) => message.method === 'session/new')?.params).toEqual({
      cwd: join(data.dir, 'titles'),
      mcpServers: [],
    })
    const options = agy.sent
      .filter((message) => message.method === 'session/set_config_option')
      .map((message) => message.params as Fields)
    expect(options).toEqual([
      { sessionId: SESSION_ID, configId: 'model', value: 'gemini-4-hydrogen' },
      { sessionId: SESSION_ID, configId: 'thought_level', value: 'low' },
    ])
    const update = (sessionUpdate: string, value: string) =>
      agy.notify('session/update', { sessionId: SESSION_ID, update: { sessionUpdate, content: { text: value } } })
    update('agent_thought_chunk', '想一想')
    update('agent_message_chunk', '{"title":"开场",')
    update('agent_message_chunk', '"needsRefinement":false}')
    const answer = await agy.request('perm-1', 'session/request_permission', {
      sessionId: SESSION_ID,
      toolCall: { toolCallId: 't1' },
      options: [],
    })
    expect(answer.result).toEqual({ outcome: { outcome: 'cancelled' } })
    prompts[0]?.resolve({ stopReason: 'end_turn' })
    expect(await reply).toBe('{"title":"开场","needsRefinement":false}')
    await until(() => agy.sent.find((message) => message.method === 'session/close'))
    expect(provider.connections[0]?.holds).toBe(0)
    await until(() => forgotten.length === 1 || undefined)
    expect(forgotten).toEqual([{ executable: config.executable, id: SESSION_ID }])
    expect(AGY_FORGET_ARGS(SESSION_ID)).toEqual(['conversations', 'clean', '--yes', SESSION_ID])
  })

  it('模型不在 agy 的清单里就报错，不发提示词', async () => {
    const { agy, spawn } = fakeAgy(responder())
    const config = agyConfig()
    const provider = new AntigravityProvider({ spawn, config: () => config, forget: async () => {} })
    const error = await provider
      .oneShot({ model: 'nope', effort: null, prompt: 'p', cwd: data.dir, timeoutMs: 5000 })
      .catch((e: Error) => e)
    expect((error as Error).message).toContain('nope')
    expect(agy.sent.some((message) => message.method === 'session/prompt')).toBe(false)
  })
})
