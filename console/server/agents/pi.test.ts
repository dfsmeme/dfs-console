import { chmodSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ApprovalRequest, PermissionMode, ThreadItem } from '../../shared/api.ts'
import { deferred } from '../deferred.ts'
import { tempDir, until, writeText } from '../testing.ts'
import {
  PI_INSTALL_HINT,
  PI_LOGIN_HINT,
  PI_LOST_SESSION_NOTICE,
  PI_REOPEN_NOTICE,
  PiProvider,
  type PiRun,
  type PiSpawn,
  piBlockedHint,
  piOutdatedHint,
} from './pi.ts'
import {
  PI_APPROVAL_TITLE,
  PI_PERMISSION_ENV,
  PI_TOOLS_ENV,
  piCatalog,
  piDialogQuestion,
  piDialogResponse,
  piLaunchArgs,
  piMcpTool,
  piProbeArgs,
  piResolveModel,
  piScrub,
  piToolItem,
} from './pi-mapping.ts'
import { PiChannel, type PiProcess, piLineSplitter } from './pi-rpc.ts'
import { buildSessionConfig, type SessionConfig } from './session-config.ts'
import type { AgentSkills } from './skills.ts'
import type { AgentSink, ApprovalAnswer, ToolImageData, TurnOutcome } from './types.ts'

type Fields = Record<string, unknown>
type Env = Record<string, string | undefined>

const MINI = {
  id: 'gpt-6.7-mini',
  name: 'GPT-6.7 mini',
  api: 'openai-responses',
  provider: 'openai',
  reasoning: true,
  thinkingLevelMap: { off: null, xhigh: 'xhigh' },
}
const ROUTED = {
  id: 'qwen/qwen-4-coder',
  name: 'Qwen 4 Coder',
  api: 'openai-completions',
  provider: 'openrouter',
  reasoning: false,
}
const SONNET = { id: 'claude-sonnet-5', name: 'Claude Sonnet 5', provider: 'anthropic', reasoning: true }
const GEMINI = { id: 'gemini-4-neon', name: 'Gemini 4 Neon', provider: 'google-antigravity', reasoning: true }
const COPILOT = { id: 'gpt-6.7', name: 'GPT-6.7', provider: 'github-copilot', reasoning: true }

class Failure {
  readonly message: string

  constructor(message: string) {
    this.message = message
  }
}

interface Spawned {
  executable: string
  args: string[]
  cwd: string
  env: Env
  channel: PiChannel
  stops: number
  exit: (detail: string) => void
}

interface FakePi {
  sent: Fields[]
  spawned: Spawned[]
  emit: (record: Fields) => void
}

function fakePi(respond: (command: Fields, pi: FakePi) => unknown) {
  const pi: FakePi = { sent: [], spawned: [], emit: () => {} }
  const spawn: PiSpawn = (executable, args, options) => {
    let exit: (detail: string) => void = () => {}
    const exited = new Promise<string>((resolve) => {
      exit = resolve
    })
    const channel: PiChannel = new PiChannel((line) => {
      const command = JSON.parse(line) as Fields
      pi.sent.push(command)
      if (command.type === 'extension_ui_response' || typeof command.id !== 'string') return
      void Promise.resolve(respond(command, pi)).then((result) =>
        channel.receive(
          JSON.stringify(
            result instanceof Failure
              ? { type: 'response', id: command.id, command: command.type, success: false, error: result.message }
              : { type: 'response', id: command.id, command: command.type, success: true, data: result },
          ),
        ),
      )
    }, options.handlers)
    const spawned: Spawned = {
      executable,
      args,
      cwd: options.cwd,
      env: options.env,
      channel,
      stops: 0,
      exit: (detail) => {
        channel.close(new Error(detail))
        exit(detail)
      },
    }
    pi.spawned.push(spawned)
    if (!args.includes('--no-session')) pi.emit = (record) => channel.receive(JSON.stringify(record))
    const process: PiProcess = {
      request: (command, timeoutMs) => channel.request(command, timeoutMs),
      send: (record) => channel.send(record),
      exited,
      stop: async () => {
        spawned.stops++
        spawned.exit('pi 已退出（SIGTERM）')
      },
    }
    return process
  }
  return { pi, spawn }
}

interface PiState {
  model: Fields
  thinkingLevel: string
  isStreaming: boolean
  pendingMessageCount: number
  sessionFile: string
}

type PendingPrompt = { command: Fields; resolve: (value: Fields | Failure) => void }

function responder(options: { models?: Fields[]; state?: Partial<PiState>; prompts?: PendingPrompt[] } = {}) {
  const models = options.models ?? [MINI, ROUTED]
  const state: PiState = {
    model: MINI,
    thinkingLevel: 'medium',
    isStreaming: false,
    pendingMessageCount: 0,
    sessionFile: '/home/owner/.pi/agent/sessions/--work-video--/s1.jsonl',
    ...options.state,
  }
  const respond = (command: Fields) => {
    switch (command.type) {
      case 'get_state':
        return state
      case 'get_available_models':
        return { models }
      case 'set_model': {
        const model = models.find((entry) => entry.provider === command.provider && entry.id === command.modelId)
        if (!model) return new Failure('Model not found')
        state.model = model
        state.thinkingLevel = 'medium'
        return model
      }
      case 'set_thinking_level':
        state.thinkingLevel = String(command.level)
        return undefined
      case 'prompt': {
        if (command.streamingBehavior === 'steer') return { disposition: 'queued' }
        if (options.prompts) {
          const wait = deferred<Fields | Failure>()
          options.prompts.push({ command, resolve: wait.resolve })
          return wait.promise
        }
        return { disposition: 'started' }
      }
      default:
        return undefined
    }
  }
  return { respond, state }
}

const authReady: PiRun = async (_executable, args) =>
  JSON.stringify({ status: 'ready', provider: args[3], authType: args[3] === 'anthropic' ? 'oauth' : 'api_key' })

function recordingSink(
  answer: (request: ApprovalRequest) => ApprovalAnswer | Promise<ApprovalAnswer> = () => ({
    decision: 'accept',
    feedback: null,
  }),
) {
  const items = new Map<string, ThreadItem>()
  const order: string[] = []
  const approvals: { itemId: string | null; request: ApprovalRequest; signal?: AbortSignal }[] = []
  const outcomes: TurnOutcome[] = []
  const sessions: string[] = []
  const images: ToolImageData[] = []
  const sink: AgentSink = {
    item: (itemId, item) => {
      if (!items.has(itemId)) order.push(itemId)
      items.set(itemId, item)
    },
    approval: async (itemId, request, signal) => {
      approvals.push({ itemId, request, signal })
      return answer(request)
    },
    image: (image) => {
      images.push(image)
      return { hash: `h${images.length}`, mimeType: image.mimeType, caption: image.caption }
    },
    providerSession: (id) => sessions.push(id),
    turnEnded: (outcome) => outcomes.push(outcome),
  }
  return { sink, items, order, approvals, outcomes, sessions, images }
}

let bin: ReturnType<typeof tempDir>
let data: ReturnType<typeof tempDir>

function piConfig(version = '1.8.0', launchArgs: string[] = []): SessionConfig {
  writeText(join(bin.dir, 'pi'), `#!/bin/sh\necho "${version}"\n`)
  chmodSync(join(bin.dir, 'pi'), 0o755)
  return buildSessionConfig({
    provider: 'pi',
    command: 'pi',
    configDir: null,
    launchArgs,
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

beforeEach(() => {
  bin = tempDir('dfs-pi-bin-')
  data = tempDir('dfs-pi-data-')
})

afterEach(() => {
  bin.remove()
  data.remove()
})

function openSession(
  options: {
    mode?: PermissionMode
    model?: string
    cwd?: string
    providerSessionId?: string | null
    answer?: (request: ApprovalRequest) => ApprovalAnswer | Promise<ApprovalAnswer>
    prompts?: PendingPrompt[]
    state?: Partial<PiState>
    config?: () => SessionConfig
  } = {},
) {
  const { respond, state } = responder({ prompts: options.prompts, state: options.state })
  const { pi, spawn } = fakePi(respond)
  const fixed = piConfig()
  const provider = new PiProvider({
    spawn,
    run: authReady,
    config: options.config ?? (() => fixed),
    dir: join(data.dir, 'pi'),
  })
  const recording = recordingSink(options.answer)
  const session = provider.open({
    threadId: 'thr',
    cwd: options.cwd ?? '/work/video',
    providerSessionId: options.providerSessionId ?? null,
    resume: Boolean(options.providerSessionId),
    model: options.model ?? 'openai/gpt-6.7-mini',
    permissionMode: options.mode ?? 'supervised',
    mcpServers: [
      { name: 'storyboard', url: 'http://127.0.0.1:9010/agent/mcp/storyboard', headers: { Authorization: 'Bearer t' } },
    ],
    instructions: '工作台说明',
    skills: skills(),
    sink: recording.sink,
  })
  return { pi, provider, session, state, ...recording }
}

const turnRequest = (overrides: Partial<{ mode: PermissionMode; model: string; effort: string | null }> = {}) => ({
  turnId: 'turn-1',
  text: '拆粗分镜',
  model: overrides.model ?? 'openai/gpt-6.7-mini',
  permissionMode: overrides.mode ?? ('supervised' as PermissionMode),
  traits: { effort: overrides.effort === undefined ? 'low' : overrides.effort, fast: false, ultracode: false },
})

const opened = (pi: FakePi) => pi.spawned.filter((spawned) => !spawned.args.includes('--no-session'))
const prompts = (pi: FakePi) => pi.sent.filter((command) => command.type === 'prompt')
const settle = (pi: FakePi, aborted = false) => pi.emit({ type: 'agent_settled', aborted })

describe('Pi 的 JSONL 通道', () => {
  it('只按 LF 分行，去掉行尾的 CR；JSON 字符串里的 U+2028 不算换行', () => {
    const lines: string[] = []
    const split = piLineSplitter((line) => lines.push(line))
    split('{"a":"x y"}\r\n{"b"')
    split(':1}\n\n')
    expect(lines).toEqual(['{"a":"x y"}', '{"b":1}'])
  })

  it('响应按 id 配对；失败的响应带上 pi 的错误；关闭后挂着的请求都失败', async () => {
    const written: string[] = []
    const events: Fields[] = []
    const channel = new PiChannel((line) => written.push(line), {
      event: (record) => events.push(record),
      ui: () => {},
    })
    const ok = channel.request<Fields>({ type: 'get_state' })
    const bad = channel.request({ type: 'set_model', provider: 'x', modelId: 'y' })
    const hanging = channel.request({ type: 'abort' })
    expect(written.map((line) => JSON.parse(line).id)).toEqual(['dfs-1', 'dfs-2', 'dfs-3'])
    channel.receive(JSON.stringify({ type: 'response', id: 'dfs-2', success: false, error: 'Model not found' }))
    channel.receive(JSON.stringify({ type: 'response', id: 'dfs-1', success: true, data: { isStreaming: false } }))
    channel.receive(JSON.stringify({ type: 'agent_start' }))
    channel.close(new Error('pi 已退出（1）'))
    await expect(ok).resolves.toEqual({ isStreaming: false })
    await expect(bad).rejects.toThrow('Model not found')
    await expect(hanging).rejects.toThrow('pi 已退出（1）')
    expect(events).toEqual([{ type: 'agent_start' }])
  })
})

describe('Pi 的模型和登录', () => {
  it('模型 ID 是 provider/id，两段里都可以有斜杠，按 pi 报的组合反查', () => {
    expect(piResolveModel('openrouter/qwen/qwen-4-coder', [MINI, ROUTED])).toEqual({
      provider: 'openrouter',
      modelId: 'qwen/qwen-4-coder',
    })
    expect(piResolveModel('openrouter/qwen', [MINI, ROUTED])).toBeNull()
  })

  it('Claude 订阅、Google 账号、Copilot 等不许第三方客户端的登录不列；Claude 用 API key 时照常列', () => {
    const subscription = piCatalog({ models: [MINI, SONNET, GEMINI, COPILOT] }, { model: MINI }, (provider) =>
      provider === 'anthropic' || provider === 'github-copilot' ? 'oauth' : 'api_key',
    )
    expect(subscription.models.map((model) => model.id)).toEqual(['default', 'openai/gpt-6.7-mini'])
    expect(subscription.blocked).toEqual(['anthropic', 'google-antigravity', 'github-copilot'])
    const keyed = piCatalog({ models: [MINI, SONNET] }, { model: MINI }, () => 'api_key')
    expect(keyed.models.map((model) => model.id)).toContain('anthropic/claude-sonnet-5')
    const unknown = piCatalog({ models: [SONNET] }, { model: SONNET }, () => null)
    expect(unknown.models).toEqual([])
  })

  it('pi 自己的默认模型是一项，推理强度按 thinkingLevelMap：null 的不给，xhigh/max 要写明才给', () => {
    const catalog = piCatalog({ models: [MINI, ROUTED] }, { model: MINI, thinkingLevel: 'high' }, () => 'api_key')
    expect(catalog.defaultModel).toBe('default')
    expect(catalog.models[0]).toMatchObject({
      id: 'default',
      name: '默认 · GPT-6.7 mini',
      efforts: ['minimal', 'low', 'medium', 'high', 'xhigh'],
      defaultEffort: 'high',
    })
    expect(catalog.models.find((model) => model.id === 'openrouter/qwen/qwen-4-coder')?.efforts).toEqual([])
    const blockedDefault = piCatalog({ models: [MINI, SONNET] }, { model: SONNET }, () => 'oauth')
    expect(blockedDefault.defaultModel).toBe('openai/gpt-6.7-mini')
  })

  it('设置里的启动参数去掉会和工作台冲突的；查模型的短进程不存会话、不联网', () => {
    expect(
      piLaunchArgs(['--mode', 'json', '--session=/x', '--no-session', '-c', '--provider', 'openai', '--offline']),
    ).toEqual(['--provider', 'openai', '--offline'])
    expect(piProbeArgs(['--provider', 'openai'])).toEqual([
      '--mode',
      'rpc',
      '--no-session',
      '--provider',
      'openai',
      '--offline',
    ])
  })

  it('状态：模型齐全时没有问题；登录检查只用 pi auth check，不带 --credentials', async () => {
    const { respond } = responder({ models: [MINI, ROUTED, SONNET] })
    const { pi, spawn } = fakePi(respond)
    const runs: string[][] = []
    const config = piConfig()
    const provider = new PiProvider({
      spawn,
      run: async (executable, args, env) => {
        runs.push(args)
        return authReady(executable, args, env)
      },
      config: () => config,
      dir: join(data.dir, 'pi'),
    })
    const status = await provider.status()
    expect(status).toMatchObject({
      installed: true,
      version: '1.8.0',
      loggedIn: true,
      problem: null,
      defaultModel: 'default',
      account: { email: null, plan: 'openai、openrouter' },
    })
    expect(status.models.map((model) => model.id)).toEqual([
      'default',
      'openai/gpt-6.7-mini',
      'openrouter/qwen/qwen-4-coder',
    ])
    expect(runs.sort()).toEqual([
      ['auth', 'check', '--provider', 'anthropic', '--json', '--no-refresh'],
      ['auth', 'check', '--provider', 'openai', '--json', '--no-refresh'],
      ['auth', 'check', '--provider', 'openrouter', '--json', '--no-refresh'],
    ])
    expect(pi.spawned[0]?.args).toEqual(['--mode', 'rpc', '--no-session', '--offline'])
    expect(pi.spawned[0]?.cwd).toBe(join(data.dir, 'pi', 'probe'))
    expect(pi.spawned[0]?.stops).toBe(1)
  })

  it('状态：没有模型时提示在终端里 /login；只剩不许用的登录时说明换登录', async () => {
    const none = fakePi(responder({ models: [] }).respond)
    const config = piConfig()
    const empty = new PiProvider({ spawn: none.spawn, run: authReady, config: () => config, dir: data.dir })
    expect(await empty.status()).toMatchObject({ loggedIn: false, problem: PI_LOGIN_HINT(), models: [] })
    const blocked = fakePi(responder({ models: [SONNET] }).respond)
    const onlyClaude = new PiProvider({ spawn: blocked.spawn, run: authReady, config: () => config, dir: data.dir })
    expect(await onlyClaude.status()).toMatchObject({ loggedIn: true, problem: piBlockedHint(['anthropic']) })
  })

  it('状态：没装说怎么装；版本低于 0.99.0 时提示更新，“更新”执行 pi update', async () => {
    const missing = new PiProvider({
      config: () =>
        buildSessionConfig({
          provider: 'pi',
          command: 'pi',
          configDir: null,
          launchArgs: [],
          variables: [],
          base: { PATH: bin.dir },
          generation: 0,
        }),
      dir: data.dir,
    })
    expect(await missing.status()).toMatchObject({ installed: false, problem: PI_INSTALL_HINT() })
    const config = piConfig('0.98.2')
    const old = new PiProvider({ spawn: fakePi(responder().respond).spawn, config: () => config, dir: data.dir })
    const status = await old.status()
    expect(status.problem).toBe(piOutdatedHint('0.98.2'))
    expect(old.advise(status)).toMatchObject({ status: 'behind', command: 'pi update', canUpdate: true })
    expect(old.updatePlan(status)).toMatchObject({
      command: { executable: config.executable, args: ['update'] },
      display: 'pi update',
      automatic: true,
    })
    const current = await new PiProvider({
      spawn: fakePi(responder().respond).spawn,
      run: authReady,
      config: () => piConfig('1.8.0'),
      dir: data.dir,
    }).status()
    expect(old.advise(current)).toMatchObject({ status: 'current', canUpdate: false })
    expect(old.updatePlan(current)).toBeNull()
  })
})

describe('Pi 的一轮', () => {
  it('开进程：rpc 模式、工作台的说明和 skill、工作台的扩展；插件工具和权限经环境变量交给扩展', async () => {
    const { pi, session, sessions } = openSession({ mode: 'auto' })
    await session.startTurn(turnRequest({ mode: 'auto' }))
    const spawned = opened(pi)[0] as Spawned
    expect(spawned.cwd).toBe('/work/video')
    expect(spawned.args.slice(0, 2)).toEqual(['--mode', 'rpc'])
    const instructions = spawned.args[spawned.args.indexOf('--append-system-prompt') + 1] as string
    expect(readFileSync(instructions, 'utf8')).toBe('工作台说明')
    expect(instructions.startsWith(join(data.dir, 'pi', 'instructions'))).toBe(true)
    expect(spawned.args[spawned.args.indexOf('--skill') + 1]).toBe(join(data.dir, 'agent-skills', 'abc', 'skills'))
    const extension = spawned.args[spawned.args.indexOf('--extension') + 1] as string
    expect(extension).toBe(join(data.dir, 'pi', 'dfs-console.js'))
    expect(readFileSync(extension, 'utf8')).toContain(PI_APPROVAL_TITLE)
    expect(spawned.args).not.toContain('--session')
    expect(JSON.parse(spawned.env[PI_TOOLS_ENV] as string)).toEqual({
      storyboard: { url: 'http://127.0.0.1:9010/agent/mcp/storyboard', headers: { Authorization: 'Bearer t' } },
    })
    expect(spawned.env[PI_PERMISSION_ENV]).toBe('supervised')
    expect(sessions).toEqual(['/home/owner/.pi/agent/sessions/--work-video--/s1.jsonl'])
  })

  it('换模型后重设推理强度；文字和思考按块流式显示；agent_settled 后确认空闲才算完', async () => {
    const { pi, session, items, order, outcomes, state } = openSession({ model: 'openrouter/qwen/qwen-4-coder' })
    state.model = ROUTED
    const routed = turnRequest({ model: 'openrouter/qwen/qwen-4-coder', effort: 'high' })
    await session.startTurn(routed)
    expect(pi.sent.filter((command) => command.type !== 'get_state').map((command) => command.type)).toEqual([
      'get_available_models',
      'prompt',
    ])
    await session.startTurn({ ...routed, turnId: 'turn-x' }).catch((error: Error) => {
      expect(error.message).toBe('上一轮尚未结束')
    })
    pi.emit({ type: 'agent_start' })
    pi.emit({
      type: 'message_update',
      assistantMessageEvent: { type: 'thinking_delta', contentIndex: 0, delta: '先看' },
    })
    pi.emit({
      type: 'message_update',
      assistantMessageEvent: { type: 'thinking_end', contentIndex: 0, content: '先看剧本' },
    })
    pi.emit({ type: 'message_update', assistantMessageEvent: { type: 'text_delta', contentIndex: 1, delta: '好的，' } })
    expect(items.get('turn-1:assistant:2')).toEqual({ type: 'assistant', text: '好的，', streaming: true })
    pi.emit({ type: 'message_update', assistantMessageEvent: { type: 'text_delta', contentIndex: 1, delta: '开始。' } })
    pi.emit({ type: 'message_end', message: { role: 'assistant', stopReason: 'stop' } })
    expect(order).toEqual(['notice:turn-1:effort', 'turn-1:reasoning:1', 'turn-1:assistant:2'])
    expect(items.get('turn-1:reasoning:1')).toEqual({ type: 'reasoning', text: '先看剧本', streaming: false })
    expect(items.get('turn-1:assistant:2')).toEqual({ type: 'assistant', text: '好的，开始。', streaming: false })
    state.isStreaming = true
    settle(pi)
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(outcomes).toEqual([])
    state.isStreaming = false
    settle(pi)
    await until(() => outcomes.length > 0)
    expect(outcomes).toEqual([{ status: 'completed' }])

    await session.startTurn({ ...turnRequest({ model: 'openai/gpt-6.7-mini', effort: 'high' }), turnId: 'turn-2' })
    const commands = pi.sent.map((command) => command.type)
    const setModel = commands.lastIndexOf('set_model')
    expect(commands.slice(setModel)).toEqual(['set_model', 'set_thinking_level', 'prompt'])
    expect(pi.sent.find((command) => command.type === 'set_model')).toMatchObject({
      provider: 'openai',
      modelId: 'gpt-6.7-mini',
    })
    expect(prompts(pi).at(-1)).toMatchObject({ message: '拆粗分镜' })
    expect(opened(pi)).toHaveLength(1)
  })

  it('选“默认”就用 pi 自己设置的默认模型；不认识的模型直接报错，不开始这一轮', async () => {
    const { pi, provider, session, state } = openSession({ model: 'default' })
    await provider.status()
    state.model = ROUTED
    await session.startTurn(turnRequest({ model: 'default', effort: null }))
    expect(pi.sent.find((command) => command.type === 'set_model')).toMatchObject({
      provider: 'openai',
      modelId: 'gpt-6.7-mini',
    })
    state.model = MINI
    settle(pi)
    await until(() => !session.busy)
    await expect(
      session.startTurn({ ...turnRequest({ model: 'anthropic/claude-sonnet-5' }), turnId: 'turn-2' }),
    ).rejects.toThrow('Pi 中没有可用的模型 anthropic/claude-sonnet-5')
    expect(session.busy).toBe(false)
  })

  it('命令、改文件、插件工具进工作记录；改文件的位置在执行前算好', async () => {
    const work = tempDir('dfs-pi-work-')
    try {
      writeText(join(work.dir, 'script.md'), '# 剧本\n第一镜\n第二镜\n')
      const { pi, session, items, images } = openSession({ cwd: work.dir })
      await session.startTurn(turnRequest())
      pi.emit({ type: 'tool_execution_start', toolCallId: 'c1', toolName: 'bash', args: { command: 'ls' } })
      expect(items.get('c1')).toEqual({ type: 'command', command: 'ls', output: '', exitCode: null, status: 'running' })
      pi.emit({
        type: 'tool_execution_end',
        toolCallId: 'c1',
        toolName: 'bash',
        isError: true,
        result: { content: [{ type: 'text', text: 'nope\n\nCommand exited with code 2' }] },
      })
      expect(items.get('c1')).toMatchObject({ output: 'nope', exitCode: 2, status: 'failed' })
      pi.emit({
        type: 'tool_execution_start',
        toolCallId: 'c2',
        toolName: 'edit',
        args: { path: 'script.md', edits: [{ oldText: '第二镜', newText: '第二镜（特写）' }] },
      })
      writeText(join(work.dir, 'script.md'), '第二镜（特写）\n')
      pi.emit({ type: 'tool_execution_end', toolCallId: 'c2', toolName: 'edit', isError: false, result: {} })
      expect(items.get('c2')).toEqual({
        type: 'file_change',
        changes: [{ path: 'script.md', kind: 'update', diff: '@@ -3,1 +3,1 @@\n-第二镜\n+第二镜（特写）' }],
        status: 'completed',
      })
      pi.emit({
        type: 'tool_execution_start',
        toolCallId: 'c3',
        toolName: 'mcp__storyboard__render_frame',
        args: { shot: 2 },
      })
      pi.emit({
        type: 'tool_execution_end',
        toolCallId: 'c3',
        toolName: 'mcp__storyboard__render_frame',
        isError: false,
        result: {
          content: [
            { type: 'text', text: '已出图' },
            { type: 'image', data: 'aGk=', mimeType: 'image/png' },
          ],
        },
      })
      expect(items.get('c3')).toMatchObject({
        type: 'tool',
        name: 'storyboard/render_frame',
        input: JSON.stringify({ shot: 2 }, null, 2),
        output: '已出图',
        status: 'completed',
        images: [{ hash: 'h1' }],
      })
      expect(images).toHaveLength(1)
      pi.emit({ type: 'tool_execution_start', toolCallId: 'c4', toolName: 'read', args: { path: 'script.md' } })
      expect(items.get('c4')).toEqual({ type: 'file_read', tool: 'read', target: 'script.md', status: 'running' })
      pi.emit({ type: 'agent_settled', aborted: false })
      await until(() => !session.busy)
      expect(items.get('c4')).toMatchObject({ status: 'completed' })
    } finally {
      work.remove()
    }
  })

  it('扩展拦下工具时弹审批卡；拒绝带的话转给 pi，工具记成已拒绝', async () => {
    const { pi, session, items, approvals } = openSession({
      answer: (request) =>
        request.kind === 'command' ? { decision: 'decline', feedback: '别删' } : { decision: 'accept', feedback: null },
    })
    await session.startTurn(turnRequest())
    pi.emit({ type: 'tool_execution_start', toolCallId: 'c1', toolName: 'bash', args: { command: 'rm -rf out' } })
    pi.emit({
      type: 'extension_ui_request',
      id: 'ui-1',
      method: 'input',
      title: PI_APPROVAL_TITLE,
      placeholder: JSON.stringify({
        toolCallId: 'c1',
        toolName: 'bash',
        input: { command: 'rm -rf out' },
        cwd: '/work/video',
      }),
    })
    await until(() => pi.sent.find((command) => command.type === 'extension_ui_response'))
    expect(approvals[0]).toMatchObject({
      itemId: 'c1',
      request: { kind: 'command', command: 'rm -rf out', cwd: '/work/video' },
    })
    expect(pi.sent.find((command) => command.type === 'extension_ui_response')).toEqual({
      type: 'extension_ui_response',
      id: 'ui-1',
      value: JSON.stringify({ decision: 'decline', feedback: '别删' }),
    })
    pi.emit({
      type: 'tool_execution_end',
      toolCallId: 'c1',
      toolName: 'bash',
      isError: true,
      result: { content: [{ type: 'text', text: 'The user declined this tool call and said:\n别删' }] },
    })
    expect(items.get('c1')).toMatchObject({ type: 'command', status: 'declined' })
    pi.emit({
      type: 'extension_ui_request',
      id: 'ui-2',
      method: 'input',
      title: PI_APPROVAL_TITLE,
      placeholder: JSON.stringify({
        toolCallId: 'c2',
        toolName: 'mcp__storyboard__save_shots',
        input: { shots: [] },
        cwd: '/work/video',
      }),
    })
    await until(() => pi.sent.filter((command) => command.type === 'extension_ui_response').length === 2)
    expect(approvals[1]?.request).toEqual({
      kind: 'tool',
      name: 'storyboard/save_shots',
      input: JSON.stringify({ shots: [] }, null, 2),
      reason: null,
    })
    expect(pi.sent.at(-1)).toMatchObject({ id: 'ui-2', value: JSON.stringify({ decision: 'accept' }) })
  })

  it('扩展的 select/confirm/input 变成提问卡；不在一轮里时直接取消', async () => {
    const { pi, session, approvals } = openSession({
      answer: () => ({
        decision: 'accept',
        feedback: null,
        answers: [{ picked: ['竖屏'], other: null, note: null }],
      }),
    })
    await session.startTurn(turnRequest())
    pi.emit({ type: 'extension_ui_request', id: 'ui-1', method: 'select', title: '选哪个', options: ['竖屏', '横屏'] })
    await until(() => pi.sent.find((command) => command.type === 'extension_ui_response'))
    expect(approvals[0]?.request).toEqual({
      kind: 'question',
      questions: [
        {
          header: '',
          question: '选哪个',
          options: [
            { label: '竖屏', description: '' },
            { label: '横屏', description: '' },
          ],
          multiSelect: false,
        },
      ],
    })
    expect(pi.sent.at(-1)).toEqual({ type: 'extension_ui_response', id: 'ui-1', value: '竖屏' })
    settle(pi)
    await until(() => !session.busy)
    pi.emit({ type: 'extension_ui_request', id: 'ui-2', method: 'confirm', title: '继续？' })
    expect(pi.sent.at(-1)).toEqual({ type: 'extension_ui_response', id: 'ui-2', cancelled: true })
  })

  it('提问卡的回答按方法转成 pi 要的形状', () => {
    const confirm = {
      type: 'extension_ui_request',
      id: 'u',
      method: 'confirm',
      title: '删除？',
      message: '会删 3 个文件',
    }
    expect(piDialogQuestion(confirm)?.question).toBe('删除？\n会删 3 个文件')
    expect(
      piDialogResponse(confirm, {
        decision: 'accept',
        feedback: null,
        answers: [{ picked: ['否'], other: null, note: null }],
      }),
    ).toEqual({ type: 'extension_ui_response', id: 'u', confirmed: false })
    const input = { type: 'extension_ui_request', id: 'v', method: 'input', title: '片名' }
    expect(
      piDialogResponse(input, {
        decision: 'accept',
        feedback: null,
        answers: [{ picked: [], other: '夜跑', note: null }],
      }),
    ).toEqual({ type: 'extension_ui_response', id: 'v', value: '夜跑' })
    expect(piDialogResponse(input, { decision: 'cancel', feedback: null })).toEqual({
      type: 'extension_ui_response',
      id: 'v',
      cancelled: true,
    })
  })

  it.each(['接收', '拒绝', '停止', '关闭'] as const)('prompt 回执只确认原轮且不阻塞开轮，%s', async (action) => {
    const waiting: PendingPrompt[] = []
    const { pi, session, outcomes } = openSession({ prompts: waiting })
    let accepted = 0
    await session.startTurn({ ...turnRequest(), onAccepted: () => accepted++ })
    expect(accepted).toBe(0)
    expect(waiting).toHaveLength(1)
    settle(pi)
    await new Promise<void>((resolve) => setImmediate(resolve))
    expect(outcomes).toHaveLength(0)
    expect(accepted).toBe(0)
    if (action === '关闭') await session.close()
    const stopping = action === '停止' ? session.stop() : null
    if (action === '拒绝') waiting[0].resolve(new Failure('rejected'))
    else waiting[0].resolve({ disposition: 'handled' })
    await stopping
    await until(() => outcomes.length === 1)
    await new Promise<void>((resolve) => setImmediate(resolve))
    expect(accepted).toBe(action === '接收' ? 1 : 0)
    expect(outcomes.map(({ status }) => status)).toEqual([
      action === '接收' ? 'completed' : action === '拒绝' ? 'failed' : 'interrupted',
    ])
  })

  it('运行中输入是插话（steer）；停止先清队列再 abort，等 pi 收尾后记为已中断', async () => {
    const waiting: PendingPrompt[] = []
    const { pi, session, outcomes, items } = openSession({ prompts: waiting })
    await session.startTurn(turnRequest())
    const steering = session.steer({ steerId: 's1', text: '镜头短一点', images: [] })
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(prompts(pi)).toHaveLength(1)
    waiting[0]?.resolve({ disposition: 'started' })
    expect(await steering).toBe('delivered')
    expect(prompts(pi)[1]).toMatchObject({ message: '镜头短一点', streamingBehavior: 'steer' })
    pi.emit({ type: 'tool_execution_start', toolCallId: 'c1', toolName: 'bash', args: { command: 'sleep 9' } })
    const stopping = session.stop()
    await until(() => pi.sent.find((command) => command.type === 'abort'))
    const types = pi.sent.map((command) => command.type)
    expect(types.indexOf('clear_queue')).toBeLessThan(types.indexOf('abort'))
    settle(pi, true)
    await stopping
    expect(outcomes).toEqual([{ status: 'interrupted', reason: null }])
    expect(items.get('c1')).toMatchObject({ status: 'interrupted' })
    expect(await session.steer({ steerId: 's2', text: '还在吗', images: [] })).toBe('missed')
  })

  it('审批卡上点停止：卡片收回，这一轮停下', async () => {
    const gate = deferred<ApprovalAnswer>()
    const { pi, session, outcomes, approvals } = openSession({ answer: () => gate.promise })
    await session.startTurn(turnRequest())
    pi.emit({
      type: 'extension_ui_request',
      id: 'ui-1',
      method: 'input',
      title: PI_APPROVAL_TITLE,
      placeholder: JSON.stringify({ toolCallId: 'c1', toolName: 'write', input: { path: 'a.md', content: 'x' } }),
    })
    await until(() => approvals.length > 0)
    const stopping = session.stop()
    expect(approvals[0]?.signal?.aborted).toBe(true)
    gate.resolve({ decision: 'cancel', feedback: null })
    await until(() => pi.sent.find((command) => command.type === 'abort'))
    settle(pi, true)
    await stopping
    expect(outcomes).toEqual([{ status: 'interrupted', reason: null }])
  })

  it('模型厂商报错时这一轮失败，按状态码归类，不带报错原文里的 key', async () => {
    const { pi, session, outcomes } = openSession()
    await session.startTurn(turnRequest())
    pi.emit({
      type: 'message_end',
      message: {
        role: 'assistant',
        provider: 'openai',
        stopReason: 'error',
        errorMessage:
          'OpenAI API error (401): {"code":"invalid_api_key","message":"Incorrect API key provided: sk-ab12*****************yz89.","type":"invalid_request_error"}',
      },
    })
    settle(pi)
    await until(() => outcomes.length > 0)
    expect(outcomes).toMatchObject([
      { status: 'failed', failure: { kind: 'auth', service: 'openai', status: 401, retryable: false } },
    ])
    expect(JSON.stringify(outcomes)).not.toContain('ab12')
  })

  it('pi 中途退出：这一轮失败并带上退出原因；下一轮用会话文件重新开', async () => {
    const { pi, session, outcomes } = openSession()
    await session.startTurn(turnRequest())
    opened(pi).at(-1)?.exit('pi 已退出（1）：boom')
    await until(() => outcomes.length > 0)
    expect(outcomes).toMatchObject([
      { status: 'failed', error: 'pi 已退出（1）：boom', failure: { kind: 'exited', retryable: true } },
    ])
  })

  it('改权限模式时带 --session 重开进程；换了设置时说明一下', async () => {
    let config = piConfig()
    const file = join(data.dir, 'sessions', 's1.jsonl')
    writeText(file, `${JSON.stringify({ type: 'session', id: 's1', cwd: '/work/video' })}\n`)
    const { pi, session, items } = openSession({ config: () => config, state: { sessionFile: file } })
    await session.startTurn(turnRequest())
    settle(pi)
    await until(() => !session.busy)
    await session.setPermissionMode('full-access')
    await session.startTurn({ ...turnRequest({ mode: 'full-access' }), turnId: 'turn-2' })
    expect(opened(pi)).toHaveLength(2)
    expect(opened(pi)[0]?.stops).toBe(1)
    expect(opened(pi)[1]?.env[PI_PERMISSION_ENV]).toBe('full-access')
    expect(opened(pi)[1]?.args.slice(-2)).toEqual(['--session', file])
    expect(items.get('notice:turn-2:reopen')).toBeUndefined()
    settle(pi)
    await until(() => !session.busy)
    config = piConfig('1.8.0', ['--provider', 'openai'])
    await session.startTurn({ ...turnRequest({ mode: 'full-access' }), turnId: 'turn-3' })
    expect(opened(pi)).toHaveLength(3)
    expect(items.get('notice:turn-3:reopen')).toMatchObject({ text: PI_REOPEN_NOTICE() })
  })
})

function sessionFile(cwd: string) {
  const file = join(data.dir, 'sessions', 's1.jsonl')
  writeText(file, `${JSON.stringify({ type: 'session', version: 3, id: 's1', cwd })}\n{"type":"message"}\n`)
  return file
}

describe('Pi 的续上', () => {
  it('会话文件记的目录就是项目目录时用 --session 续上', async () => {
    const work = tempDir('dfs-pi-work-')
    try {
      const file = sessionFile(work.dir)
      const { pi, session } = openSession({ cwd: work.dir, providerSessionId: file })
      await session.startTurn(turnRequest())
      const args = opened(pi)[0]?.args ?? []
      expect(args.slice(-2)).toEqual(['--session', file])
    } finally {
      work.remove()
    }
  })

  it('项目挪了位置时用 --fork 在新目录接着这段会话', async () => {
    const work = tempDir('dfs-pi-work-')
    try {
      const file = sessionFile('/old/place/video')
      const { pi, session } = openSession({ cwd: work.dir, providerSessionId: file })
      await session.startTurn(turnRequest())
      expect(opened(pi)[0]?.args.slice(-2)).toEqual(['--fork', file])
    } finally {
      work.remove()
    }
  })

  it('会话文件没了就开新的会话，并说明一句', async () => {
    const { pi, session, items } = openSession({ providerSessionId: join(data.dir, 'gone.jsonl') })
    await session.startTurn(turnRequest())
    expect(opened(pi)[0]?.args).not.toContain('--session')
    expect(opened(pi)[0]?.args).not.toContain('--fork')
    expect(items.get('notice:turn-1:session')).toMatchObject({ text: PI_LOST_SESSION_NOTICE() })
  })
})

describe('Pi 工具在工作记录里的样子', () => {
  it('报错里像 key 的字样抹掉（归类见 failure.test.ts）', () => {
    expect(piScrub('Authorization: Bearer abcd1234efgh5678ijkl failed; key sk-1***9')).toBe(
      'Authorization: Bearer … failed; key …',
    )
    expect(piScrub('extension_error in tool_call handler')).toBe('extension_error in tool_call handler')
  })

  it('插件工具按插件名显示，前缀里的非字母数字按 pi 的规则换成下划线', () => {
    expect(piMcpTool('mcp__asset_lib__search', ['asset-lib', 'asset'])).toEqual({ server: 'asset-lib', tool: 'search' })
    expect(piMcpTool('mcp__console__delegate_task', ['console', 'storyboard'])).toEqual({
      server: 'console',
      tool: 'delegate_task',
    })
    expect(piMcpTool('mcp__other__x', ['asset'])).toBeNull()
    expect(
      piToolItem({ name: 'grep', args: { pattern: '镜头', path: 'docs' }, changes: null }, 'completed', {}, false, []),
    ).toEqual({ type: 'file_read', tool: 'grep', target: '镜头 · docs', status: 'completed' })
  })
})

type Entry = { in: Fields } | { out: Fields }

const recorded = JSON.parse(readFileSync(new URL('../test-fixtures/agents/pi-turn.json', import.meta.url), 'utf8')) as {
  state: Fields
  models: Fields[]
  resumeArgs: string[]
  turns: Record<string, Entry[]>
}

function openRecorded(
  options: {
    mode?: PermissionMode
    cwd?: string
    providerSessionId?: string | null
    answer?: (request: ApprovalRequest) => ApprovalAnswer
  } = {},
) {
  const queue: { command: Fields; resolve: (value: unknown) => void }[] = []
  const state: Fields = { ...recorded.state }
  let scripted = false
  const { pi, spawn } = fakePi((command) => {
    if (command.type === 'prompt') scripted = true
    if (scripted) {
      const wait = deferred<unknown>()
      queue.push({ command, resolve: wait.resolve })
      return wait.promise
    }
    if (command.type === 'get_available_models') return { models: recorded.models }
    if (command.type === 'set_thinking_level') state.thinkingLevel = command.level
    return command.type === 'get_state' ? state : undefined
  })
  const fixed = piConfig()
  const provider = new PiProvider({ spawn, run: authReady, config: () => fixed, dir: join(data.dir, 'pi') })
  const recording = recordingSink(options.answer)
  const session = provider.open({
    threadId: 'thr',
    cwd: options.cwd ?? '/work/video',
    providerSessionId: options.providerSessionId ?? null,
    resume: Boolean(options.providerSessionId),
    model: 'local/script-1',
    permissionMode: options.mode ?? 'supervised',
    mcpServers: [
      { name: 'console', url: 'http://127.0.0.1:9010/agent/mcp/console', headers: { Authorization: 'Bearer c' } },
      { name: 'storyboard', url: 'http://127.0.0.1:9010/agent/mcp/storyboard', headers: { Authorization: 'Bearer t' } },
    ],
    instructions: '工作台说明',
    skills: skills(),
    sink: recording.sink,
  })
  const play = async (name: string, at: (command: Fields) => void = () => {}) => {
    const entries = recorded.turns[name] ?? []
    const first = entries[0]
    const text = first && 'in' in first ? String(first.in.message) : ''
    const started = session.startTurn({
      turnId: 'turn-1',
      text,
      model: 'local/script-1',
      permissionMode: options.mode ?? 'supervised',
      traits: { effort: 'low', fast: false, ultracode: false },
    })
    let cursor = 0
    for (const entry of entries) {
      if ('in' in entry) {
        at(entry.in)
        const type = entry.in.type
        await until(() => pi.sent.slice(cursor).some((command) => command.type === type))
        cursor = pi.sent.findIndex((command, index) => index >= cursor && command.type === type) + 1
        continue
      }
      const out = entry.out
      if (out.type !== 'response') {
        pi.emit(out)
        continue
      }
      await until(() => queue.some((waiting) => waiting.command.type === out.command))
      const [waiting] = queue.splice(
        queue.findIndex((item) => item.command.type === out.command),
        1,
      )
      waiting?.resolve(out.success ? out.data : new Failure(String(out.error)))
    }
    await started
    await until(() => recording.outcomes.length > 0)
    return text
  }
  return { pi, session, play, ...recording }
}

const itemsOf = (items: Map<string, ThreadItem>, order: string[]) =>
  order.map((id) => items.get(id)).filter((item): item is ThreadItem => item !== undefined)

describe('Pi 录下来的轮次（真 pi 1.8.0 接本机的脚本模型录的）', () => {
  it('拆粗分镜：思考、回复一段段出来，插件工具不问、进工作记录', async () => {
    const { play, items, order, approvals, outcomes } = openRecorded()
    await play('storyboard')
    const all = itemsOf(items, order)
    expect(all[0]).toEqual({ type: 'reasoning', text: '按文案一句句拆，先拆成三条', streaming: false })
    expect(all[1]).toEqual({ type: 'assistant', text: '我先把文案拆成三条粗分镜。', streaming: false })
    expect(all[2]).toMatchObject({ type: 'tool', name: 'storyboard/add_panels', status: 'completed' })
    expect(all.at(-1)).toMatchObject({ type: 'assistant', streaming: false })
    expect((all.at(-1) as { text: string }).text).toMatch(/^拆好了三条粗分镜/)
    expect(approvals).toEqual([])
    expect(outcomes).toEqual([{ status: 'completed' }])
  })

  it('做设计：读工作台给的 skill，再用插件工具读分镜', async () => {
    const { play, items, order, outcomes } = openRecorded()
    await play('design')
    const all = itemsOf(items, order)
    expect(all.find((item) => item.type === 'file_read')).toEqual({
      type: 'file_read',
      tool: 'read',
      target: expect.stringMatching(/\/agent-skills\/[0-9a-f]+\/skills\/storyboard-design\/SKILL\.md$/),
      status: 'completed',
    })
    expect(all.find((item) => item.type === 'tool')).toMatchObject({
      name: 'storyboard/get_panels',
      status: 'completed',
    })
    expect(outcomes).toEqual([{ status: 'completed' }])
  })

  it('改文件：每次询问时新建和修改都先弹批准卡，允许后记成改文件', async () => {
    const { pi, play, items, order, approvals, outcomes } = openRecorded()
    await play('edit')
    expect(approvals.map((entry) => entry.request)).toEqual([
      { kind: 'file_change', changes: [expect.objectContaining({ path: 'notes.md', kind: 'update' })], reason: null },
      { kind: 'file_change', changes: [expect.objectContaining({ path: 'AGENTS.md', kind: 'update' })], reason: null },
    ])
    expect(pi.sent.filter((command) => command.type === 'extension_ui_response')).toHaveLength(2)
    const changes = itemsOf(items, order).filter((item) => item.type === 'file_change')
    expect(changes.map((item) => [item.type === 'file_change' && item.changes[0]?.path, item.status])).toEqual([
      ['notes.md', 'completed'],
      ['AGENTS.md', 'completed'],
    ])
    expect(outcomes).toEqual([{ status: 'completed' }])
  })

  it('停下：命令跑到一半时先清队列再 abort，命令和这一轮记成已中断', async () => {
    const { pi, session, play, items, order, outcomes } = openRecorded()
    await play('stop', (command) => {
      if (command.type === 'clear_queue') void session.stop()
    })
    const sent = pi.sent.map((command) => command.type)
    expect(sent.slice(sent.indexOf('clear_queue'), sent.indexOf('clear_queue') + 2)).toEqual(['clear_queue', 'abort'])
    expect(itemsOf(items, order).find((item) => item.type === 'command')).toMatchObject({
      command: 'sleep 20; echo 跑完了',
      status: 'interrupted',
    })
    expect(outcomes).toEqual([{ status: 'interrupted', reason: null }])
  })

  it('插话：命令跑着时送进去，pi 在命令跑完后读到', async () => {
    const { pi, session, play, items, order, outcomes } = openRecorded()
    let steered: Promise<string> = Promise.resolve('')
    await play('steer', (command) => {
      if (command.streamingBehavior === 'steer') {
        steered = session.steer({ steerId: 'steer-1', text: String(command.message), images: [] })
      }
    })
    expect(await steered).toBe('delivered')
    expect(pi.sent.find((command) => command.streamingBehavior === 'steer')).toMatchObject({
      type: 'prompt',
      message: '插话：跑完直接告诉我结果，别的不用做',
    })
    expect(itemsOf(items, order).at(-1)).toMatchObject({
      type: 'assistant',
      text: '收到插话：跑完直接告诉我结果，别的不用做',
    })
    expect(outcomes).toEqual([{ status: 'completed' }])
  })

  it('重启后接着聊：带 --session 开进程，只发新的一句，pi 自己带着前面的会话', async () => {
    const work = tempDir('dfs-pi-work-')
    try {
      const file = sessionFile(work.dir)
      const { pi, play, items, order, outcomes } = openRecorded({ cwd: work.dir, providerSessionId: file })
      const text = await play('resume')
      expect(recorded.resumeArgs).toContain('--session')
      expect(opened(pi)[0]?.args.slice(-2)).toEqual(['--session', file])
      expect(prompts(pi).map((command) => command.message)).toEqual([text])
      expect(itemsOf(items, order).at(-1)).toMatchObject({ type: 'assistant' })
      expect(JSON.stringify(itemsOf(items, order).at(-1))).toContain('第一条消息是「拆粗分镜')
      expect(outcomes).toEqual([{ status: 'completed' }])
    } finally {
      work.remove()
    }
  })

  it('扩展的选择和确认变成问题卡片，回答按方法交回；notify 记成说明', async () => {
    const answers: Record<string, string> = { '开头用哪种画面？': '录屏' }
    const { pi, play, items, order, approvals, outcomes } = openRecorded({
      answer: (request) => ({
        decision: 'accept',
        feedback: null,
        answers:
          request.kind === 'question'
            ? request.questions.map((question) => ({
                picked: [answers[question.question] ?? '是'],
                other: null,
                note: null,
              }))
            : [],
      }),
    })
    await play('dialog')
    expect(approvals.map((entry) => entry.request.kind)).toEqual(['question', 'question'])
    expect(
      pi.sent
        .filter((command) => command.type === 'extension_ui_response')
        .map(({ value, confirmed }) => ({ value, confirmed })),
    ).toEqual([
      { value: '录屏', confirmed: undefined },
      { value: undefined, confirmed: true },
    ])
    expect(itemsOf(items, order)).toEqual([{ type: 'notice', tone: 'info', text: '选了：录屏，确认' }])
    expect(outcomes).toEqual([{ status: 'completed' }])
  })

  it('拒绝批准：负责人的话交给模型，命令记成已拒绝', async () => {
    const { play, items, order, outcomes } = openRecorded({
      answer: () => ({ decision: 'decline', feedback: '先别改这个文件' }),
    })
    await play('decline')
    expect(itemsOf(items, order).find((item) => item.type === 'command')).toMatchObject({ status: 'declined' })
    expect(outcomes).toEqual([{ status: 'completed' }])
  })

  it('派子任务：工作台的编排工具不问，记成 console/delegate_task；写回的一轮照常回复', async () => {
    const parent = openRecorded()
    await parent.play('delegate')
    const tool = itemsOf(parent.items, parent.order).find((item) => item.type === 'tool')
    expect(tool).toMatchObject({ name: 'console/delegate_task', status: 'completed' })
    expect(JSON.stringify(tool)).toContain('taskId')
    expect(parent.approvals).toEqual([])
    const back = openRecorded()
    await back.play('writeback')
    expect(JSON.stringify(itemsOf(back.items, back.order).at(-1))).toContain('收到子任务的结果')
    expect(back.outcomes).toEqual([{ status: 'completed' }])
  })
})
