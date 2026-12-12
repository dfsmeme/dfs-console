import { existsSync, mkdirSync, readFileSync, statSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, extname, join, relative, sep } from 'node:path'
import { copyOf, withDetail } from '@dfs/contracts'
import { execFileCommand, isWindows } from '@dfs/contracts/process'
import {
  DEFAULT_MODEL_TRAITS,
  type ModelOption,
  type PermissionMode,
  type ProviderStatus,
  type ProviderVersionAdvisory,
  type ThreadItem,
} from '../../shared/api.ts'
import { fitTraits } from '../../shared/model-traits.ts'
import { antigravityCopy } from '../copy/agents/antigravity.ts'
import {
  AGY_MIN_VERSION,
  AGY_SERVICE,
  AGY_SESSION_MODES,
  type AgyForm,
  agyAllow,
  agyAppendsSystemPrompt,
  agyConfigOptions,
  agyConfigValues,
  agyDeclineFeedback,
  agyErrorText,
  agyFailure,
  agyForm,
  agyFormResponse,
  agyInteractionQuestion,
  agyInteractionResponse,
  agyIsQuestionPermission,
  agyMcpServers,
  agyModels,
  agyNeedsLogin,
  agyOffloadedFiles,
  agyOwnsToolCall,
  agyPermissionRequest,
  agyPermissionResponse,
  agyPlan,
  agyPrompt,
  agyTakesDirectories,
  agyTier,
  agyToolItem,
  agyToolOutputText,
  agyVersionTooOld,
} from './antigravity-mapping.ts'
import {
  type CodexProcess,
  CodexRpcError,
  type JsonLineRpc,
  METHOD_NOT_FOUND,
  type RpcHandlers,
  spawnJsonRpc,
} from './codex-rpc.ts'
import { CLIENT_NAME, CLIENT_TITLE, CLIENT_VERSION, readVersion, withTimeout } from './env.ts'
import { failureOf } from './failure.ts'
import { locateEditIn } from './locate-edit.ts'
import { defaultSessionConfig, type SessionConfig } from './session-config.ts'
import { type AgentSkills, skillIndexText } from './skills.ts'
import { handshake, StartupError, type StartupTiming } from './startup.ts'
import {
  type AgentProvider,
  type AgentSession,
  type ApprovalAnswer,
  type SessionContext,
  type SteerOutcome,
  type SteerRequest,
  settledStatus,
  storeImages,
  type ToolImageData,
  type TurnOutcome,
  type TurnRequest,
} from './types.ts'

type Env = Record<string, string | undefined>
type Fields = Record<string, unknown>
type Spawn = (executable: string, env: Env, handlers: RpcHandlers, args: string[]) => CodexProcess
type Forget = (config: SessionConfig, sessionId: string) => Promise<void>

export const AGY_FORGET_ARGS = (sessionId: string) => ['conversations', 'clean', '--yes', sessionId]

const forgetConversation: Forget = (config, sessionId) =>
  new Promise((resolve) => {
    if (!config.executable) return resolve()
    execFileCommand(config.executable, AGY_FORGET_ARGS(sessionId), { env: config.env, timeout: 30_000 }, () =>
      resolve(),
    )
  })

const STATUS_TTL_MS = 60_000
export const AGY_CATALOG_TTL_MS = 24 * 60 * 60_000
const REQUEST_TIMEOUT_MS = 30_000
const CANCEL_TIMEOUT_MS = 10_000
const RETRY_NOTICE = /^\s*⚠ Model produced invalid output\.\s*$/
const IMAGE_TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
}
const IMAGE_LIMIT = 10 * 1024 * 1024
const OUTPUT_FILE_LIMIT = 1024 * 1024

export const AGY_COMMAND = 'agy'
export const AGY_ENV = { AGY_CLI_DISABLE_AUTO_UPDATE: 'true' }
export const AGY_LAUNCH_ARGS = ['acp', '--disable-telemetry']
export const AGY_PERMISSION_METHOD = 'session/request_permission'
export const AGY_ELICITATION_METHOD = 'elicitation/create'
export const AGY_UPDATE_COMMAND = 'agy update'

export const AGY_INSTALL_HINT = (): string => copyOf(antigravityCopy).notInstalled
export const AGY_LOGIN_HINT = (): string => copyOf(antigravityCopy).signedOut
export const AGY_REOPEN_NOTICE = (): string => copyOf(antigravityCopy).settingsChanged

export function agyInstallHint(config: Pick<SessionConfig, 'command'>) {
  if (config.command === AGY_COMMAND) return AGY_INSTALL_HINT()
  return copyOf(antigravityCopy).badCommand(config.command)
}

export function agyOutdatedHint(version: string) {
  return copyOf(antigravityCopy).tooOld(version, AGY_MIN_VERSION, AGY_UPDATE_COMMAND)
}

export function agyEffortNotice(effort: string, model: string) {
  return copyOf(antigravityCopy).noEffort(model, effort)
}

export function agyAdvisory(version: string | null): ProviderVersionAdvisory {
  const old = agyVersionTooOld(version)
  return {
    status: !version ? 'unknown' : old ? 'behind' : 'current',
    latestVersion: null,
    method: copyOf(antigravityCopy).selfUpdate,
    command: AGY_UPDATE_COMMAND,
    canUpdate: false,
    message: old && version ? agyOutdatedHint(version) : null,
  }
}

export function agySkillDirectory(skills: AgentSkills) {
  const link = join(skills.pluginDir, '.agents', 'skills')
  try {
    if (!existsSync(link)) {
      mkdirSync(dirname(link), { recursive: true })
      if (isWindows()) symlinkSync(skills.skillsRoot, link, 'junction')
      else symlinkSync(relative(dirname(link), skills.skillsRoot), link)
    }
    return statSync(link).isDirectory() ? skills.pluginDir : null
  } catch {
    return existsSync(link) ? skills.pluginDir : null
  }
}

function text(value: unknown) {
  return typeof value === 'string' ? value : ''
}

function fields(value: unknown): Fields {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Fields) : {}
}

export interface AgyConnection {
  fingerprint: string
  process: CodexProcess
  rpc: JsonLineRpc
  initialize: Fields
  loaded: Set<string>
  sessions: Map<string, AntigravitySession>
  members: Set<AntigravitySession>
  listeners: Map<string, (update: Fields) => void>
  holds: number
}

export interface AgyOneShot {
  model: string
  effort: string | null
  prompt: string
  cwd: string
  timeoutMs: number
}

interface TextSegment {
  id: string
  kind: 'assistant' | 'reasoning'
  text: string
}

interface AgyTurn {
  id: string
  prompts: number
  prompted: boolean
  segments: number
  segment: TextSegment | null
  raw: Map<string, Fields>
  items: Map<string, ThreadItem>
  aborts: Set<AbortController>
  interrupted: boolean
  started: Promise<void>
  resolveStarted: () => void
  done: Promise<void>
  resolveDone: () => void
}

export class AntigravitySession implements AgentSession {
  readonly #provider: AntigravityProvider
  readonly #ctx: SessionContext
  readonly #servers: string[]
  #sessionId: string | null
  #model: string
  #mode: PermissionMode
  #turn: AgyTurn | null = null
  #conn: AgyConnection | null = null
  #config: Fields[] = []
  #intro: string | null = null

  constructor(provider: AntigravityProvider, ctx: SessionContext) {
    this.#provider = provider
    this.#ctx = ctx
    this.#servers = ctx.mcpServers.map((server) => server.name)
    this.#sessionId = ctx.providerSessionId
    this.#model = ctx.model
    this.#mode = ctx.permissionMode
  }

  get busy() {
    return this.#turn !== null
  }

  #rpc() {
    const conn = this.#conn
    if (!conn) throw new Error(copyOf(antigravityCopy).closed)
    return conn.rpc
  }

  #leave() {
    const conn = this.#conn
    if (!conn) return
    this.#conn = null
    conn.members.delete(this)
    const id = this.#sessionId
    if (id && conn.sessions.get(id) === this) {
      conn.sessions.delete(id)
      conn.loaded.delete(id)
      conn.rpc.request('session/close', { sessionId: id }).catch(() => {})
    }
  }

  detach(conn: AgyConnection) {
    if (this.#conn !== conn) return
    this.#conn = null
    conn.members.delete(this)
  }

  async startTurn(request: TurnRequest) {
    if (this.#turn) throw new Error(copyOf(antigravityCopy).turnRunning)
    this.#model = request.model
    this.#mode = request.permissionMode
    let resolveDone = () => {}
    const done = new Promise<void>((resolve) => {
      resolveDone = resolve
    })
    let resolveStarted = () => {}
    const started = new Promise<void>((resolve) => {
      resolveStarted = resolve
    })
    const turn: AgyTurn = {
      id: request.turnId,
      prompts: 0,
      prompted: false,
      segments: 0,
      segment: null,
      raw: new Map(),
      items: new Map(),
      aborts: new Set(),
      interrupted: false,
      started,
      resolveStarted,
      done,
      resolveDone,
    }
    this.#turn = turn
    try {
      const conn = await this.#provider.connect(this.#provider.config())
      if (this.#conn && this.#conn !== conn) {
        this.#leave()
        this.#provider.sweep()
        this.#ctx.sink.item(`notice:${request.turnId}:reopen`, {
          type: 'notice',
          tone: 'info',
          text: AGY_REOPEN_NOTICE(),
        })
      }
      this.#conn = conn
      conn.members.add(this)
      const sessionId = await this.#ensureSession(conn)
      await this.#apply(turn, request)
      if (this.#turn !== turn) return
      if (turn.interrupted) {
        this.#finish(turn, { status: 'interrupted', reason: null })
        return
      }
      const intro = this.#intro
      this.#intro = null
      const prompt = intro ? `${intro}\n\n${request.text}` : request.text
      this.#prompt(turn, sessionId, agyPrompt(prompt, request.images))
    } catch (error) {
      if (this.#turn === turn) this.#turn = null
      turn.resolveStarted()
      turn.resolveDone()
      throw agyNeedsLogin(error) ? new Error(AGY_LOGIN_HINT()) : error
    }
  }

  #prompt(turn: AgyTurn, sessionId: string, prompt: unknown[]) {
    const token = ++turn.prompts
    turn.prompted = true
    turn.resolveStarted()
    this.#rpc()
      .request<{ stopReason?: string }>('session/prompt', { sessionId, prompt })
      .then(
        (result) => {
          if (turn.prompts !== token) {
            if (this.#turn === turn) this.#closeSegment(turn)
            return
          }
          const cancelled = turn.interrupted || result?.stopReason === 'cancelled'
          this.#finish(turn, cancelled ? { status: 'interrupted', reason: null } : { status: 'completed' })
        },
        (error) => {
          if (turn.prompts !== token) return
          if (turn.interrupted) {
            this.#finish(turn, { status: 'interrupted', reason: null })
            return
          }
          const message = agyNeedsLogin(error) ? AGY_LOGIN_HINT() : agyErrorText(error)
          this.#finish(turn, {
            status: 'failed',
            error: message || copyOf(antigravityCopy).turnFailed,
            failure: agyFailure(error, AGY_LOGIN_HINT()),
          })
        },
      )
  }

  async steer(request: SteerRequest): Promise<SteerOutcome> {
    const turn = this.#turn
    if (!turn) return 'missed'
    if (!turn.prompted) await Promise.race([turn.started, turn.done])
    const sessionId = this.#sessionId
    if (this.#turn !== turn || !turn.prompted || !sessionId || turn.interrupted) return 'missed'
    try {
      this.#closeSegment(turn)
      this.#prompt(turn, sessionId, agyPrompt(request.text, request.images))
      return 'delivered'
    } catch {
      return 'missed'
    }
  }

  #directories() {
    const skills = this.#ctx.skills
    if (!skills) return { dirs: [] as string[], index: '' }
    const dir = this.#conn && agyTakesDirectories(this.#conn.initialize) ? agySkillDirectory(skills) : null
    return dir
      ? { dirs: [dir], index: '' }
      : { dirs: [], index: skillIndexText(skills.skills, this.#ctx.language ?? 'zh') }
  }

  #setup(conn: AgyConnection) {
    const { dirs, index } = this.#directories()
    const instructions = [this.#ctx.instructions, index].filter(Boolean).join('\n\n')
    const appends = agyAppendsSystemPrompt(conn.initialize)
    return {
      params: {
        cwd: this.#ctx.cwd,
        mcpServers: agyMcpServers(this.#ctx.mcpServers),
        ...(dirs.length ? { additionalDirectories: dirs } : {}),
        ...(instructions && appends ? { _meta: { antigravity: { systemPrompt: { append: instructions } } } } : {}),
      },
      intro: instructions && !appends ? `<workbench_instructions>\n${instructions}\n</workbench_instructions>` : null,
    }
  }

  async #ensureSession(conn: AgyConnection) {
    const rpc = conn.rpc
    const existing = this.#sessionId
    if (existing && conn.loaded.has(existing)) {
      conn.sessions.set(existing, this)
      return existing
    }
    const { params, intro } = this.#setup(conn)
    if (!existing) {
      const created = await withTimeout(
        rpc.request<Fields>('session/new', params),
        REQUEST_TIMEOUT_MS,
        copyOf(antigravityCopy).noSessionNew,
      )
      const id = text(created.sessionId)
      if (!id) throw new Error(copyOf(antigravityCopy).noSessionId)
      this.#sessionId = id
      this.#config = agyConfigOptions(created) ?? []
      this.#intro = intro
      this.#provider.noteTier(agyTier(created))
      this.#ctx.sink.providerSession(id)
      conn.sessions.set(id, this)
      conn.loaded.add(id)
      return id
    }
    conn.sessions.set(existing, this)
    const resumed = await withTimeout(
      rpc.request<Fields>('session/resume', { sessionId: existing, ...params }),
      REQUEST_TIMEOUT_MS,
      copyOf(antigravityCopy).noSessionResume,
    )
    this.#config = agyConfigOptions(resumed) ?? this.#config
    conn.loaded.add(existing)
    return existing
  }

  async #setOption(configId: string, value: string) {
    const sessionId = this.#sessionId
    if (!sessionId) return
    const response = await withTimeout(
      this.#rpc().request('session/set_config_option', { sessionId, configId, value }),
      REQUEST_TIMEOUT_MS,
      copyOf(antigravityCopy).noConfigOption(configId),
    )
    this.#config = agyConfigOptions(response) ?? this.#config
  }

  async #apply(turn: AgyTurn, request: TurnRequest) {
    const model = agyConfigValues(this.#config, 'model')
    if (this.#model && model.current !== this.#model) {
      if (model.values.length && !model.values.includes(this.#model)) {
        throw new Error(copyOf(antigravityCopy).noModel(this.#model))
      }
      await this.#setOption('model', this.#model)
    }
    const requested = request.traits ?? DEFAULT_MODEL_TRAITS
    const traits = fitTraits(this.#provider.model(this.#model), requested)
    if (requested.effort && !traits.effort) {
      this.#ctx.sink.item(`notice:${turn.id}:effort`, {
        type: 'notice',
        tone: 'info',
        text: agyEffortNotice(requested.effort, this.#model),
      })
    }
    const thought = agyConfigValues(this.#config, 'thought_level')
    if (traits.effort && thought.values.includes(traits.effort) && thought.current !== traits.effort) {
      await this.#setOption('thought_level', traits.effort)
    }
    const modes = agyConfigValues(this.#config, 'mode')
    const wanted = AGY_SESSION_MODES[this.#mode]
    const mode = modes.values.includes(wanted) ? wanted : 'default'
    if (modes.values.length && modes.current !== mode) await this.#setOption('mode', mode)
  }

  #closeSegment(turn: AgyTurn) {
    const segment = turn.segment
    if (!segment) return
    turn.segment = null
    if (segment.text) this.#ctx.sink.item(segment.id, { type: segment.kind, text: segment.text, streaming: false })
  }

  #chunk(turn: AgyTurn, kind: 'assistant' | 'reasoning', value: string) {
    if (!value || (kind === 'assistant' && RETRY_NOTICE.test(value))) return
    if (turn.segment?.kind !== kind) {
      this.#closeSegment(turn)
      turn.segment = { id: `${turn.id}:${kind}:${++turn.segments}`, kind, text: '' }
    }
    const segment = turn.segment as TextSegment
    segment.text += value
    this.#ctx.sink.item(segment.id, { type: kind, text: segment.text, streaming: true }, true)
  }

  #ownsFile(path: string) {
    const sessionId = this.#sessionId
    return Boolean(sessionId) && path.split(sep).includes(sessionId as string)
  }

  #readOutput = (path: string) => {
    if (!this.#ownsFile(path) || extname(path).toLowerCase() !== '.txt') return null
    try {
      if (statSync(path).size > OUTPUT_FILE_LIMIT) return null
      return readFileSync(path, 'utf8')
    } catch {
      return null
    }
  }

  #images(output: string): ToolImageData[] {
    const images: ToolImageData[] = []
    for (const path of new Set(agyOffloadedFiles(output))) {
      const mimeType = IMAGE_TYPES[extname(path).toLowerCase()]
      if (!mimeType || !this.#ownsFile(path)) continue
      try {
        if (statSync(path).size > IMAGE_LIMIT) continue
        images.push({ mimeType, data: readFileSync(path).toString('base64'), caption: null })
      } catch {}
    }
    return images
  }

  #tool(turn: AgyTurn, update: Fields) {
    const id = text(update.toolCallId)
    if (!id) return
    this.#closeSegment(turn)
    const raw = { ...(turn.raw.get(id) ?? {}), ...update }
    turn.raw.set(id, raw)
    let item = agyToolItem(raw, this.#servers, locateEditIn(this.#ctx.cwd), this.#readOutput)
    if (!item) return
    const itemId = item.type === 'plan' ? `plan:${turn.id}` : id
    if (item.type === 'tool' && item.status !== 'running') {
      const content = [
        Array.isArray(raw.content) ? JSON.stringify(raw.content) : text(raw.rawOutput),
        agyToolOutputText(raw, this.#readOutput),
      ].join('\n')
      const images = storeImages(this.#ctx.sink, this.#images(content))
      if (images.length) item = { ...item, images }
    }
    if (turn.interrupted && 'status' in item && item.status === 'failed') item = { ...item, status: 'interrupted' }
    const previous = turn.items.get(itemId)
    turn.items.set(itemId, item)
    if (previous && JSON.stringify(previous) === JSON.stringify(item)) return
    this.#ctx.sink.item(itemId, item)
  }

  update(update: Fields) {
    const kind = text(update.sessionUpdate)
    if (kind === 'config_option_update') {
      this.#config = agyConfigOptions(update) ?? this.#config
      return
    }
    const turn = this.#turn
    if (!turn) return
    switch (kind) {
      case 'agent_message_chunk':
        this.#chunk(turn, 'assistant', text(fields(update.content).text))
        return
      case 'agent_thought_chunk':
        this.#chunk(turn, 'reasoning', text(fields(update.content).text))
        return
      case 'tool_call':
      case 'tool_call_update':
        this.#tool(turn, update)
        return
      case 'plan':
        this.#ctx.sink.item(`plan:${turn.id}`, agyPlan(update))
        return
      default:
        return
    }
  }

  async #ask<T>(
    turn: AgyTurn,
    itemId: string | null,
    request: Parameters<SessionContext['sink']['approval']>[1],
    respond: (answer: ApprovalAnswer) => T,
  ) {
    const abort = new AbortController()
    turn.aborts.add(abort)
    let answer: ApprovalAnswer
    try {
      answer = await this.#ctx.sink.approval(itemId, request, abort.signal)
    } finally {
      turn.aborts.delete(abort)
    }
    if (answer.decision === 'cancel' && this.#turn === turn) void this.stop()
    return respond(answer)
  }

  async request(method: string, params: Fields): Promise<unknown> {
    const turn = this.#turn
    if (method === AGY_ELICITATION_METHOD) {
      const form: AgyForm | null = agyForm(params)
      if (!turn || !form) return { action: 'decline' }
      return this.#ask(turn, null, { kind: 'question', questions: form.questions }, (answer) =>
        agyFormResponse(form, answer),
      )
    }
    if (!turn) return { outcome: { outcome: 'cancelled' } }
    if (agyIsQuestionPermission(params)) {
      return this.#ask(turn, null, { kind: 'question', questions: [agyInteractionQuestion(params)] }, (answer) =>
        agyInteractionResponse(params, answer),
      )
    }
    const toolCall = fields(params.toolCall)
    if (this.#mode === 'full-access' || agyOwnsToolCall(toolCall, this.#servers)) return agyAllow(params)
    const itemId = text(toolCall.toolCallId) || null
    const request = agyPermissionRequest(params, this.#servers, locateEditIn(this.#ctx.cwd))
    return this.#ask(turn, itemId, request, (answer) => {
      const feedback = agyDeclineFeedback(answer)
      const sessionId = this.#sessionId
      if (feedback && sessionId) {
        setTimeout(() => {
          if (this.#turn === turn && !turn.interrupted) this.#prompt(turn, sessionId, agyPrompt(feedback))
        }, 0)
      }
      return agyPermissionResponse(params, answer)
    })
  }

  #finish(turn: AgyTurn, outcome: TurnOutcome) {
    if (this.#turn !== turn) return
    this.#turn = null
    this.#closeSegment(turn)
    for (const [itemId, item] of turn.items) {
      if (!('status' in item) || item.status !== 'running') continue
      this.#ctx.sink.item(itemId, { ...item, status: settledStatus(outcome.status) } as ThreadItem)
    }
    for (const abort of turn.aborts) abort.abort()
    this.#ctx.sink.turnEnded(outcome)
    turn.resolveStarted()
    turn.resolveDone()
    this.#provider.sweep()
  }

  async stop() {
    const turn = this.#turn
    if (!turn) return
    turn.interrupted = true
    for (const abort of turn.aborts) abort.abort()
    const sessionId = this.#sessionId
    if (!turn.prompted || !sessionId || !this.#conn) return
    this.#conn.rpc.notify('session/cancel', { sessionId })
    try {
      await withTimeout(turn.done, CANCEL_TIMEOUT_MS, copyOf(antigravityCopy).notStopped)
    } catch {
      this.#finish(turn, { status: 'interrupted', reason: null })
    }
  }

  connectionLost(detail: string) {
    const turn = this.#turn
    if (!turn) return
    this.#finish(
      turn,
      turn.interrupted
        ? { status: 'interrupted', reason: null }
        : {
            status: 'failed',
            error: detail || copyOf(antigravityCopy).exited,
            failure: failureOf(detail, { kind: 'exited', service: AGY_SERVICE }),
          },
    )
  }

  async setPermissionMode(mode: PermissionMode) {
    this.#mode = mode
  }

  async setModel(model: string) {
    this.#model = model
  }

  async close() {
    const turn = this.#turn
    if (turn) {
      turn.interrupted = true
      if (turn.prompted && this.#sessionId) this.#conn?.rpc.notify('session/cancel', { sessionId: this.#sessionId })
      this.#finish(turn, { status: 'interrupted', reason: copyOf(antigravityCopy).threadClosed })
    }
    this.#leave()
    this.#provider.forget(this)
  }
}

interface Catalog {
  fingerprint: string
  models: ModelOption[]
  defaultModel: string | null
  loggedIn: boolean
  problem: string | null
  version: string | null
  at: number
}

export class AntigravityProvider implements AgentProvider {
  readonly id = 'antigravity' as const
  readonly #spawn: Spawn
  readonly #forget: Forget
  readonly #timing: Partial<StartupTiming> | undefined
  readonly #config: () => SessionConfig
  readonly #probeDir: string
  readonly #now: () => number
  readonly #connections = new Map<string, AgyConnection>()
  readonly #starting = new Map<string, Promise<AgyConnection>>()
  readonly #allSessions = new Set<AntigravitySession>()
  readonly #models = new Map<string, ModelOption>()
  #catalog: Catalog | null = null
  #tier: string | null = null
  #current: string | null = null
  #status: { at: number; value: ProviderStatus } | null = null
  #checking: { generation: number; promise: Promise<ProviderStatus> } | null = null
  #generation = 0

  constructor(
    options: {
      env?: Env
      spawn?: Spawn
      forget?: Forget
      config?: () => SessionConfig
      probeDir?: string
      now?: () => number
      startupTiming?: Partial<StartupTiming>
    } = {},
  ) {
    const env = options.env ?? process.env
    this.#spawn =
      options.spawn ??
      ((executable, spawnEnv, handlers, args) =>
        spawnJsonRpc(executable, spawnEnv, handlers, args, { name: 'agy acp', jsonrpc: true }))
    this.#forget = options.forget ?? forgetConversation
    this.#config = options.config ?? (() => defaultSessionConfig('antigravity', env))
    this.#probeDir = options.probeDir ?? tmpdir()
    this.#now = options.now ?? Date.now
    this.#timing = options.startupTiming
  }

  config() {
    const config = this.#config()
    return { ...config, env: { ...config.env, ...AGY_ENV } }
  }

  invalidate() {
    this.#status = null
    this.#catalog = null
    this.#generation++
  }

  newSessionId() {
    return null
  }

  get connections() {
    return [...this.#connections.values()]
  }

  model(id: string) {
    return this.#models.get(id)
  }

  noteTier(tier: string | null) {
    if (tier) this.#tier = tier
  }

  forget(session: AntigravitySession) {
    this.#allSessions.delete(session)
    this.sweep()
  }

  async connect(config: SessionConfig): Promise<AgyConnection> {
    this.#current = config.fingerprint
    const existing = this.#connections.get(config.fingerprint)
    if (existing) {
      this.sweep()
      return existing
    }
    let starting = this.#starting.get(config.fingerprint)
    if (!starting) {
      starting = this.#start(config).finally(() => this.#starting.delete(config.fingerprint))
      this.#starting.set(config.fingerprint, starting)
    }
    const conn = await starting
    this.sweep()
    return conn
  }

  sweep() {
    for (const conn of [...this.#connections.values()]) {
      if (conn.fingerprint === this.#current) continue
      if (conn.holds || [...conn.members].some((session) => session.busy)) continue
      this.#retire(conn)
    }
  }

  #retire(conn: AgyConnection) {
    if (this.#connections.get(conn.fingerprint) !== conn) return
    this.#connections.delete(conn.fingerprint)
    for (const session of [...conn.members]) session.detach(conn)
    conn.process.kill()
  }

  async #start(config: SessionConfig): Promise<AgyConnection> {
    const executable = config.executable
    if (!executable) throw new Error(agyInstallHint(config))
    let conn: AgyConnection | null = null
    const handlers: RpcHandlers = {
      notification: (method, params) => {
        if (conn && method === 'session/update') this.#onUpdate(conn, params as Fields)
      },
      request: (method, params) => this.#onRequest(conn, method, params as Fields),
    }
    let started: CodexProcess
    let initialize: Fields
    try {
      const ready = await handshake({
        spawn: () => this.#spawn(executable, config.env, handlers, [...AGY_LAUNCH_ARGS, ...config.launchArgs]),
        request: (process) =>
          process.rpc.request<Fields>('initialize', {
            protocolVersion: 1,
            clientInfo: { name: CLIENT_NAME, title: CLIENT_TITLE, version: CLIENT_VERSION },
            clientCapabilities: {
              fs: { readTextFile: false, writeTextFile: false },
              terminal: false,
              elicitation: { form: {} },
            },
          }),
        timing: this.#timing,
      })
      started = ready.process
      initialize = ready.result
    } catch (error) {
      if (!(error instanceof StartupError)) throw error
      error.message = withDetail(copyOf(antigravityCopy).noInitialize, error.tail)
      error.failure = failureOf(error.message, { kind: 'startup', service: AGY_SERVICE })
      throw error
    }
    const ready: AgyConnection = {
      fingerprint: config.fingerprint,
      process: started,
      rpc: started.rpc,
      initialize,
      loaded: new Set(),
      sessions: new Map(),
      members: new Set(),
      listeners: new Map(),
      holds: 0,
    }
    conn = ready
    this.#connections.set(config.fingerprint, ready)
    void started.exited.then((detail) => {
      if (this.#connections.get(ready.fingerprint) === ready) this.#connections.delete(ready.fingerprint)
      for (const session of [...ready.members]) {
        session.connectionLost(detail)
        session.detach(ready)
      }
    })
    return ready
  }

  #onUpdate(conn: AgyConnection, params: Fields) {
    const id = text(params.sessionId)
    conn.listeners.get(id)?.(fields(params.update))
    conn.sessions.get(id)?.update(fields(params.update))
  }

  async oneShot(request: AgyOneShot): Promise<string> {
    const config = this.config()
    const conn = await this.connect(config)
    conn.holds++
    let sessionId: string | null = null
    try {
      const created = await withTimeout(
        conn.rpc.request<Fields>('session/new', { cwd: request.cwd, mcpServers: [] }),
        REQUEST_TIMEOUT_MS,
        copyOf(antigravityCopy).noSessionNew,
      )
      const id = text(created.sessionId)
      if (!id) throw new Error(copyOf(antigravityCopy).noSessionId)
      sessionId = id
      let config = agyConfigOptions(created) ?? []
      const set = async (configId: string, value: string) => {
        const response = await withTimeout(
          conn.rpc.request('session/set_config_option', { sessionId: id, configId, value }),
          REQUEST_TIMEOUT_MS,
          copyOf(antigravityCopy).noConfigOption(configId),
        )
        config = agyConfigOptions(response) ?? config
      }
      const model = agyConfigValues(config, 'model')
      if (model.current !== request.model) {
        if (model.values.length && !model.values.includes(request.model)) {
          throw new Error(copyOf(antigravityCopy).noModel(request.model))
        }
        await set('model', request.model)
      }
      const thought = agyConfigValues(config, 'thought_level')
      if (request.effort && thought.values.includes(request.effort) && thought.current !== request.effort) {
        await set('thought_level', request.effort)
      }
      let reply = ''
      conn.listeners.set(id, (update) => {
        if (text(update.sessionUpdate) !== 'agent_message_chunk') return
        const chunk = text(fields(update.content).text)
        if (chunk && !RETRY_NOTICE.test(chunk)) reply += chunk
      })
      const result = await withTimeout(
        conn.rpc.request<{ stopReason?: string }>('session/prompt', {
          sessionId: id,
          prompt: agyPrompt(request.prompt),
        }),
        request.timeoutMs,
        copyOf(antigravityCopy).oneShotTimeout,
      )
      if (result?.stopReason === 'cancelled') throw new Error(copyOf(antigravityCopy).oneShotTimeout)
      return reply
    } catch (error) {
      if (sessionId) conn.rpc.notify('session/cancel', { sessionId })
      throw agyNeedsLogin(error) ? new Error(AGY_LOGIN_HINT()) : error
    } finally {
      if (sessionId) {
        const id = sessionId
        conn.listeners.delete(id)
        void conn.rpc
          .request('session/close', { sessionId: id })
          .catch(() => {})
          .then(() => this.#forget(config, id))
      }
      conn.holds = Math.max(0, conn.holds - 1)
      this.sweep()
    }
  }

  async #onRequest(conn: AgyConnection | null, method: string, params: Fields) {
    if (method !== AGY_PERMISSION_METHOD && method !== AGY_ELICITATION_METHOD) {
      throw new CodexRpcError({ code: METHOD_NOT_FOUND, message: `${CLIENT_NAME} does not handle ${method}` })
    }
    const session = conn?.sessions.get(text(params.sessionId))
    if (!session)
      return method === AGY_ELICITATION_METHOD ? { action: 'decline' } : { outcome: { outcome: 'cancelled' } }
    return session.request(method, params)
  }

  open(context: SessionContext): AgentSession {
    const session = new AntigravitySession(this, context)
    this.#allSessions.add(session)
    return session
  }

  advise(status: ProviderStatus) {
    return status.executable ? agyAdvisory(status.version) : null
  }

  async status(options: { refresh?: boolean } = {}) {
    const cached = this.#status
    if (!options.refresh && cached && this.#now() - cached.at < STATUS_TTL_MS) return cached.value
    if (options.refresh) this.#catalog = null
    const generation = this.#generation
    if (this.#checking?.generation !== generation) {
      const checking = {
        generation,
        promise: this.#probe().finally(() => {
          if (this.#checking === checking) this.#checking = null
        }),
      }
      this.#checking = checking
    }
    const value = await this.#checking.promise
    if (generation === this.#generation) this.#status = { at: this.#now(), value }
    return value
  }

  async #catalogFor(config: SessionConfig, version: string | null): Promise<Catalog> {
    const known = this.#catalog
    if (
      known &&
      known.fingerprint === config.fingerprint &&
      known.loggedIn &&
      known.version === version &&
      this.#now() - known.at < AGY_CATALOG_TTL_MS
    )
      return known
    const idle = this.#connections.get(config.fingerprint)
    if (idle && !idle.holds && ![...idle.members].some((session) => session.busy)) this.#retire(idle)
    const conn = await this.connect(config)
    mkdirSync(this.#probeDir, { recursive: true })
    let catalog: Catalog
    try {
      const created = await withTimeout(
        conn.rpc.request<Fields>('session/new', { cwd: this.#probeDir, mcpServers: [] }),
        REQUEST_TIMEOUT_MS,
        copyOf(antigravityCopy).authTimeout,
      )
      const id = text(created.sessionId)
      if (id) conn.rpc.request('session/close', { sessionId: id }).catch(() => {})
      this.noteTier(agyTier(created))
      catalog = {
        fingerprint: config.fingerprint,
        ...agyCatalogModels(created),
        loggedIn: true,
        problem: null,
        version,
        at: this.#now(),
      }
    } catch (error) {
      if (!agyNeedsLogin(error)) throw error
      catalog = {
        fingerprint: config.fingerprint,
        models: [],
        defaultModel: null,
        loggedIn: false,
        problem: AGY_LOGIN_HINT(),
        version,
        at: this.#now(),
      }
    }
    this.#catalog = catalog
    for (const model of catalog.models) this.#models.set(model.id, model)
    return catalog
  }

  async #probe(): Promise<ProviderStatus> {
    const config = this.config()
    const base: ProviderStatus = {
      id: 'antigravity',
      name: 'Antigravity',
      enabled: true,
      installed: false,
      executable: null,
      version: null,
      loggedIn: false,
      account: null,
      models: [],
      defaultModel: null,
      problem: agyInstallHint(config),
      checkedAt: Date.now(),
      advisory: null,
      update: null,
    }
    const executable = config.executable
    if (!executable) return base
    const version = await readVersion(executable, config.env)
    const found = { ...base, installed: true, executable, version }
    if (version && agyVersionTooOld(version)) return { ...found, problem: agyOutdatedHint(version) }
    try {
      const catalog = await this.#catalogFor(config, version)
      return {
        ...found,
        loggedIn: catalog.loggedIn,
        account: catalog.loggedIn ? { email: null, plan: this.#tier } : null,
        models: catalog.models,
        defaultModel: catalog.defaultModel,
        problem: catalog.problem,
      }
    } catch (error) {
      return { ...found, problem: withDetail(copyOf(antigravityCopy).checkFailed, agyErrorText(error)) }
    }
  }

  async shutdown() {
    await Promise.all([...this.#allSessions].map((session) => session.close().catch(() => {})))
    this.#allSessions.clear()
    this.#current = null
    for (const conn of [...this.#connections.values()]) this.#retire(conn)
  }
}

export function agyCatalogModels(response: Fields): { models: ModelOption[]; defaultModel: string | null } {
  const models = fields(response.models)
  const available = Array.isArray(models.availableModels) ? (models.availableModels as Fields[]) : []
  const variants = agyModels(available.map((model) => `${text(model.modelId)}\t${text(model.name)}`).join('\n'))
  const families = agyConfigValues(agyConfigOptions(response) ?? [], 'model').values
  const listed = families.length
    ? families.map(
        (family) =>
          variants.find((model) => model.id === family) ?? {
            id: family,
            name: family,
            description: null,
            efforts: [],
            defaultEffort: null,
            fast: false,
            ultracode: false,
          },
      )
    : variants
  const current = text(models.currentModelId)
  const fallback = listed.find((model) => current === model.id || current.startsWith(`${model.id}-`)) ?? listed[0]
  return { models: listed, defaultModel: fallback?.id ?? null }
}
