import { existsSync, mkdirSync, readFileSync, statSync, symlinkSync } from 'node:fs'
import { dirname, extname, join, relative, sep } from 'node:path'
import { copyOf, withDetail } from '@dfs/contracts'
import { isWindows } from '@dfs/contracts/process'
import {
  AGY_DEFAULT_MODEL,
  type ModelOption,
  type PermissionMode,
  type ProviderStatus,
  type ProviderVersionAdvisory,
  type ThreadItem,
} from '../../shared/api.ts'
import { antigravityCopy } from '../copy/agents/antigravity.ts'
import {
  AGY_MIN_VERSION,
  AGY_SERVICE,
  AGY_SESSION_MODES,
  type AgyForm,
  type AgyToolUpdate,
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
  agyPermissionRequest,
  agyPermissionResponse,
  agyPlan,
  agyPrompt,
  agyRegisteredTool,
  agyTakesDirectories,
  agyTier,
  agyToolItem,
  agyToolOutputText,
  agyVariant,
  agyVersionTooOld,
  mergeAgyTool,
} from './antigravity-mapping.ts'
import { type AgyRuntime, agyRuntime } from './antigravity-runtime.ts'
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

const STATUS_TTL_MS = 60_000
export const AGY_CATALOG_TTL_MS = 24 * 60 * 60_000
const REQUEST_TIMEOUT_MS = 30_000
const CLOSE_MS = 3_000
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
  return isObject(value) ? value : {}
}

function isObject(value: unknown): value is Fields {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function sessionConfig(response: unknown) {
  return {
    options: agyConfigOptions(response) ?? [],
    currentModelId: text(fields(fields(response).models).currentModelId),
  }
}

export interface AgyConnection {
  fingerprint: string
  storage: string | null
  draining: boolean
  process: CodexProcess
  rpc: JsonLineRpc
  initialize: Fields
  configs: Map<string, ReturnType<typeof sessionConfig>>
  sessions: Map<string, AntigravitySession>
  members: Set<AntigravitySession>
  listeners: Map<string, (update: Fields) => void>
  holds: number
}

export interface AgyOneShot {
  beforeSend?: () => void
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
  effort: string | null
  prompts: number
  prompted: boolean
  segments: number
  segment: TextSegment | null
  raw: Map<string, AgyToolUpdate>
  items: Map<string, ThreadItem>
  aborts: Set<AbortController>
  interrupted: boolean
  started: Promise<void>
  resolveStarted: () => void
  done: Promise<void>
  resolveDone: () => void
}

function toolItemId(turn: AgyTurn, update: Fields) {
  const id = text(update.toolCallId)
  return id ? `${turn.id}:tool:${id}` : null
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

  #leave() {
    const conn = this.#conn
    if (!conn) return
    this.#conn = null
    conn.members.delete(this)
    const id = this.#sessionId
    if (id && conn.sessions.get(id) === this) {
      conn.sessions.delete(id)
      conn.configs.delete(id)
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
      effort: request.traits?.effort ?? null,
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
      const conn = await this.#provider.acquire()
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
      conn.holds--
      const { id: sessionId, initial } = await this.#ensureSession(conn)
      if (request.steerId && !initial) verifyPrompt(conn, sessionId, this.#model, turn.effort)
      await this.#apply(conn, sessionId, initial, turn.effort)
      if (this.#turn !== turn) return
      if (turn.interrupted) {
        this.#finish(turn, { status: 'interrupted', reason: null })
        return
      }
      const intro = this.#intro
      const prompt = intro ? `${intro}\n\n${request.text}` : request.text
      request.beforeSend?.()
      this.#prompt(turn, sessionId, agyPrompt(prompt, request.images))
      this.#intro = null
    } catch (error) {
      if (this.#turn === turn) this.#turn = null
      this.#provider.sweep()
      turn.resolveStarted()
      turn.resolveDone()
      if (agyNeedsLogin(error)) this.#provider.signedOut(this.#conn)
      throw agyNeedsLogin(error) ? new Error(AGY_LOGIN_HINT()) : error
    }
  }

  #prompt(turn: AgyTurn, sessionId: string, prompt: unknown[]) {
    const conn = this.#conn
    if (!conn) throw new Error(copyOf(antigravityCopy).closed)
    const actual = verifyPrompt(conn, sessionId, this.#model, turn.effort)
    if (this.#model === AGY_DEFAULT_MODEL && actual) {
      this.#ctx.sink.providerModel?.(sessionId, actual)
      this.#model = actual
    }
    const token = ++turn.prompts
    turn.prompted = true
    turn.resolveStarted()
    conn.rpc.request<{ stopReason?: string }>('session/prompt', { sessionId, prompt }).then(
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
        if (agyNeedsLogin(error)) this.#provider.signedOut(this.#conn)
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
      request.beforeSend?.()
      this.#closeSegment(turn)
      this.#prompt(turn, sessionId, agyPrompt(request.text, request.images))
      return 'delivered'
    } catch {
      return 'missed'
    }
  }

  #takesDirectories() {
    return Boolean(this.#conn && agyTakesDirectories(this.#conn.initialize))
  }

  #directories() {
    const skills = this.#ctx.skills
    if (!skills) return { dirs: [] as string[], index: '' }
    const dir = this.#takesDirectories() ? agySkillDirectory(skills) : null
    return dir
      ? { dirs: [dir], index: '' }
      : { dirs: [], index: skillIndexText(skills.skills, this.#ctx.language ?? 'zh') }
  }

  #setup(conn: AgyConnection) {
    const { dirs: skillDirs, index } = this.#directories()
    const dirs = [...skillDirs, ...(this.#takesDirectories() ? (this.#ctx.readDirs ?? []) : [])]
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
    if (existing) this.#provider.checkResume(existing)
    if (existing && conn.sessions.has(existing) && conn.configs.has(existing)) {
      conn.sessions.set(existing, this)
      return { id: existing, initial: null }
    }
    const { params, intro } = this.#setup(conn)
    const generation = this.#provider.generation
    if (!existing) {
      const created = await this.#provider.newSession(conn, params)
      const id = text(created.sessionId)
      if (!id) throw new Error(copyOf(antigravityCopy).noSessionId)
      this.#sessionId = id
      this.#intro = intro
      this.#ctx.sink.providerSession(id)
      conn.sessions.set(id, this)
      this.#provider.learn(conn, generation, created, false)
      return { id, initial: created }
    }
    conn.sessions.set(existing, this)
    const resumed = await withTimeout(
      rpc.request<Fields>('session/resume', { sessionId: existing, ...params }, (result) => {
        if (conn.sessions.get(existing) === this) conn.configs.set(existing, sessionConfig(result))
      }),
      REQUEST_TIMEOUT_MS,
      copyOf(antigravityCopy).noSessionResume,
    )
    this.#provider.learn(conn, generation, resumed, true)
    return { id: existing, initial: resumed }
  }

  async #apply(conn: AgyConnection, id: string, initial: Fields | null, effort: string | null) {
    const config = () => checkedConfig(conn, id)
    const set = (key: string, value: string) => setOption(conn, id, key, value, REQUEST_TIMEOUT_MS)
    await applySelection(this.#model, effort, initial, config, set)
    const modes = agyConfigValues(config().options, 'mode')
    const wanted = AGY_SESSION_MODES[this.#mode]
    const mode = modes.values.includes(wanted) ? wanted : 'default'
    if (modes.values.length && modes.current !== mode) await set('mode', mode)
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

  #mergeTool(turn: AgyTurn, id: string, update: Fields) {
    const merged = mergeAgyTool(turn.raw.get(id), update)
    turn.raw.set(id, merged)
    if (merged.conflict) this.#ctx.sink.toolConflict?.(id)
    return merged
  }

  #tool(turn: AgyTurn, update: Fields) {
    const id = toolItemId(turn, update)
    if (!id) return
    this.#closeSegment(turn)
    const { data: raw } = this.#mergeTool(turn, id, update)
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
    const itemId = toolItemId(turn, toolCall)
    const merged = itemId ? this.#mergeTool(turn, itemId, toolCall) : null
    if (this.#mode === 'full-access') return agyAllow(params)
    if (itemId && merged && !merged.conflict && this.#ctx.mcpToolAllowed) {
      const call = agyRegisteredTool(toolCall, this.#servers)
      if (call) {
        const allowed = await this.#ctx.mcpToolAllowed(call.server, call.tool).catch(() => false)
        if (this.#turn !== turn || turn.interrupted) return { outcome: { outcome: 'cancelled' } }
        if (allowed && !turn.raw.get(itemId)?.conflict) return agyAllow(params)
      }
    }
    const request = agyPermissionRequest(
      { ...params, toolCall: merged?.data ?? toolCall },
      this.#servers,
      locateEditIn(this.#ctx.cwd),
    )
    return this.#ask(turn, itemId, request, (answer) => {
      const feedback = agyDeclineFeedback(answer)
      const sessionId = this.#sessionId
      if (feedback && sessionId) {
        setTimeout(() => {
          if (this.#turn !== turn || turn.interrupted) return
          try {
            this.#prompt(turn, sessionId, agyPrompt(feedback))
          } catch (error) {
            this.#ctx.sink.item(`notice:${turn.id}:feedback:${itemId}`, {
              type: 'notice',
              tone: 'warning',
              text: agyErrorText(error),
            })
          }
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

function setOption(conn: AgyConnection, sessionId: string, configId: string, value: string, timeout: number) {
  checkedConfig(conn, sessionId)
  return withTimeout(
    conn.rpc.request<Fields>('session/set_config_option', { sessionId, configId, value }, (response) => {
      if (conn.configs.has(sessionId)) conn.configs.set(sessionId, sessionConfig(response))
    }),
    timeout,
    copyOf(antigravityCopy).noConfigOption(configId),
  )
}

function checkedConfig(conn: AgyConnection, id: string) {
  const config = conn.configs.get(id)
  if (!config) throw new Error(copyOf(antigravityCopy).closed)
  const selected = agyConfigValues(config.options, 'model')
  const thought = agyConfigValues(config.options, 'thought_level')
  if (selected.conflicting || thought.conflicting) throw new Error(copyOf(antigravityCopy).conflictingConfig)
  return { ...config, selected, thought }
}

function verifySelection(model: string, effort: string | null, config: ReturnType<typeof checkedConfig>) {
  const matches = (option: ReturnType<typeof agyConfigValues>, value: string) =>
    option.current === value && (!option.values.length || option.values.includes(value))
  if (model !== AGY_DEFAULT_MODEL && !matches(config.selected, model))
    throw new Error(copyOf(antigravityCopy).noModel(model))
  if (effort && !matches(config.thought, effort)) throw new Error(agyEffortNotice(effort, model))
}

function verifyPrompt(conn: AgyConnection, id: string, model: string, effort: string | null) {
  const config = checkedConfig(conn, id)
  verifySelection(model, effort, config)
  const { selected, thought, currentModelId } = config
  const variant = agyVariant(currentModelId)
  const actual = selected.current || variant.family
  const level = thought.current ?? variant.effort
  if (
    (actual && selected.values.length && !selected.values.includes(actual)) ||
    (level && thought.values.length && !thought.values.includes(level)) ||
    (currentModelId && currentModelId !== actual && variant.family !== actual) ||
    (variant.effort && thought.current && variant.effort !== thought.current)
  )
    throw new Error(copyOf(antigravityCopy).conflictingConfig)
  return actual
}

async function applySelection(
  model: string,
  effort: string | null,
  initial: Fields | null,
  config: () => ReturnType<typeof checkedConfig>,
  set: (key: string, value: string) => Promise<unknown>,
) {
  const received = agyConfigOptions(initial)
  const latest = config()
  if (received && received !== latest.options) {
    const wasSelected = agyConfigValues(received, 'model').current === model
    const wasEffort = agyConfigValues(received, 'thought_level').current === effort
    verifySelection(wasSelected ? model : AGY_DEFAULT_MODEL, wasEffort ? effort : null, latest)
  }
  const choice = latest.selected
  if (model !== AGY_DEFAULT_MODEL && choice.current !== model) {
    if (!choice.values.includes(model)) throw new Error(copyOf(antigravityCopy).noModel(model))
    await set('model', model)
    verifySelection(model, null, config())
  }
  const thought = config().thought
  if (effort && thought.current !== effort) {
    if (!thought.values.includes(effort)) throw new Error(agyEffortNotice(effort, model))
    await set('thought_level', effort)
  }
  verifySelection(model, effort, config())
}

interface Catalog {
  fingerprint: string
  models: ModelOption[]
  defaultModel: string | null
  loggedIn: boolean
  plan: string | null
  version: string | null
  at: number
}

export class AntigravityProvider implements AgentProvider {
  readonly id = 'antigravity' as const

  toolName(server: string, tool: string) {
    return `mcp_${server}_${tool}`
  }
  readonly #spawn: Spawn
  readonly #onChange: () => void
  readonly #timing: Partial<StartupTiming> | undefined
  readonly #config: () => SessionConfig
  readonly #referenced: (sessionId: string) => boolean
  readonly #ids = new Map<string, 'seen' | 'title'>()
  readonly #titles = new Set<string>()
  readonly #uncertain = new Set<string | null>()
  readonly #opening = new Map<Promise<Fields>, AgyConnection>()
  readonly #draining = new Set<Promise<void>>()
  readonly #closing = new Map<Promise<void>, AgyConnection>()
  readonly #now: () => number
  readonly #connections = new Map<string, AgyConnection>()
  readonly #starting = new Map<string, Promise<AgyConnection>>()
  readonly #allSessions = new Set<AntigravitySession>()
  #catalog: Catalog | null = null
  #current: string | null = null
  #status: { key: string; at: number; value: ProviderStatus } | null = null
  #checking: { key: string; generation: number; promise: Promise<ProviderStatus> } | null = null
  #generation = 0

  constructor(
    options: {
      env?: Env
      spawn?: Spawn
      config?: () => SessionConfig
      onChange?: () => void
      referenced?: (sessionId: string) => boolean
      now?: () => number
      startupTiming?: Partial<StartupTiming>
    } = {},
  ) {
    const env = options.env ?? process.env
    this.#spawn =
      options.spawn ??
      ((executable, spawnEnv, handlers, args) =>
        spawnJsonRpc(executable, spawnEnv, handlers, args, { name: 'agy acp', jsonrpc: true }))
    this.#onChange = options.onChange ?? (() => {})
    this.#config = options.config ?? (() => defaultSessionConfig('antigravity', env))
    this.#referenced = options.referenced ?? (() => false)
    this.#now = options.now ?? Date.now
    this.#timing = options.startupTiming
  }

  config() {
    const config = this.#config()
    return { ...config, env: { ...config.env, ...AGY_ENV } }
  }

  #runtime() {
    return agyRuntime(this.config())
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

  get generation() {
    return this.#generation
  }

  learn(conn: AgyConnection, generation: number, response: Fields, resume: boolean) {
    const { models, defaultModel } = agyCatalogModels(response, resume)
    if (generation === this.#generation && conn.fingerprint === this.#runtime().key) {
      this.#catalog = {
        fingerprint: conn.fingerprint,
        models,
        defaultModel,
        loggedIn: true,
        plan: agyTier(response),
        version: this.#status?.key === conn.fingerprint ? this.#status.value.version : null,
        at: this.#now(),
      }
      this.#onChange()
    }
  }

  signedOut(conn: AgyConnection | null) {
    if (!conn || conn.fingerprint !== this.#runtime().key) return
    this.#catalog = {
      fingerprint: conn.fingerprint,
      loggedIn: false,
      models: [],
      defaultModel: null,
      plan: null,
      version: this.#status?.key === conn.fingerprint ? this.#status.value.version : null,
      at: this.#now(),
    }
    this.#onChange()
  }

  forget(session: AntigravitySession) {
    this.#allSessions.delete(session)
    this.sweep()
  }

  async acquire(): Promise<AgyConnection> {
    const status = await this.status()
    if (!status.installed || (status.version && agyVersionTooOld(status.version)))
      throw new Error(status.problem ?? copyOf(antigravityCopy).checkFailed)
    const runtime = this.#runtime()
    const { key } = runtime
    this.#current = key
    let conn = this.#connections.get(key)
    if (!conn) {
      let starting = this.#starting.get(key)
      if (!starting) {
        starting = this.#start(runtime).finally(() => this.#starting.delete(key))
        this.#starting.set(key, starting)
      }
      conn = await starting
    }
    conn.holds++
    this.sweep()
    return conn
  }

  sweep() {
    for (const conn of [...this.#connections.values()]) {
      if ((conn.draining || conn.fingerprint !== this.#current) && this.#canRetire(conn)) this.#retire(conn)
    }
  }

  #canRetire(conn: AgyConnection) {
    return !this.#starting.has(conn.fingerprint) && !conn.holds && ![...conn.members].some((session) => session.busy)
  }

  #retire(conn: AgyConnection) {
    if (this.#connections.get(conn.fingerprint) !== conn) return
    this.#connections.delete(conn.fingerprint)
    for (const session of [...conn.members]) session.detach(conn)
    const pending = [...this.#opening, ...this.#closing].filter(([, owner]) => owner === conn).map(([work]) => work)
    const draining = this.#drain(conn, pending).finally(() => this.#draining.delete(draining))
    this.#draining.add(draining)
  }

  async #drain(conn: AgyConnection, pending: Promise<unknown>[]) {
    const closed = copyOf(antigravityCopy).closed
    if (pending.length) {
      await withTimeout(Promise.allSettled(pending), CLOSE_MS, closed).catch(() => conn.rpc.close(new Error(closed)))
    }
    conn.process.kill()
    if (conn.process.forceKill)
      await withTimeout(conn.process.exited, 500, closed).catch(() => conn.process.forceKill?.())
  }

  async #start({ config, key, storage }: AgyRuntime): Promise<AgyConnection> {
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
        spawn: () => {
          const process = this.#spawn(executable, config.env, handlers, [...AGY_LAUNCH_ARGS, ...config.launchArgs])
          if (agyRuntime(config).key === key) return process
          process.kill()
          throw new Error(copyOf(antigravityCopy).checkFailed)
        },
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
      fingerprint: key,
      storage,
      draining: false,
      process: started,
      rpc: started.rpc,
      initialize,
      configs: new Map(),
      sessions: new Map(),
      members: new Set(),
      listeners: new Map(),
      holds: 0,
    }
    conn = ready
    this.#connections.set(key, ready)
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
    const update = fields(params.update)
    if (update.sessionUpdate === 'config_option_update') {
      if (conn.configs.has(id)) conn.configs.set(id, sessionConfig(update))
      return
    }
    if (update.sessionUpdate !== 'available_commands_update') this.#activity(id)
    conn.listeners.get(id)?.(update)
    conn.sessions.get(id)?.update(update)
  }

  #observe(sessionId: string) {
    const id = sessionId.toLowerCase()
    if (id) this.#ids.set(id, 'seen')
  }

  #activity(sessionId: string) {
    const id = sessionId.toLowerCase()
    if (this.#ids.get(id) !== 'title') this.#observe(id)
  }

  checkResume(id: string) {
    if (!this.#referenced(id) && this.#titles.has(id.toLowerCase()))
      throw new Error(copyOf(antigravityCopy).sessionConflict)
  }

  newSession(conn: AgyConnection, params: Fields, title = false) {
    const copy = copyOf(antigravityCopy)
    if (title && this.#uncertain.has(conn.storage)) throw new Error(copy.sessionConflict)
    let expired = false
    let identified = false
    const opening = conn.rpc
      .request<Fields>('session/new', params, (created) => {
        const id = text(created?.sessionId)
        if (!id.trim() || id.trim() !== id) throw new Error(copy.noSessionId)
        identified = true
        const key = id.toLowerCase()
        const known = this.#ids.has(key)
        this.#observe(id)
        if (expired) return
        if (known || this.#referenced(id)) throw new Error(copy.sessionConflict)
        conn.configs.set(id, sessionConfig(created))
        if (title) {
          this.#titles.add(key)
          this.#ids.set(key, 'title')
        }
      })
      .catch((error) => {
        if (!identified && !(error instanceof CodexRpcError && agyNeedsLogin(error) && error.data == null))
          this.#uncertain.add(conn.storage)
        throw error
      })
      .finally(() => this.#opening.delete(opening))
    this.#opening.set(opening, conn)
    return withTimeout(opening, REQUEST_TIMEOUT_MS, copy.noSessionNew).finally(() => {
      expired = true
      if (this.#opening.has(opening)) {
        conn.draining = true
        this.sweep()
      }
    })
  }

  async #whenOwned<T>(
    conn: AgyConnection,
    id: string,
    action: (remaining: number) => T,
    deadline = Date.now() + CLOSE_MS,
  ) {
    const conflict = copyOf(antigravityCopy).sessionConflict
    while (this.#ids.get(id.toLowerCase()) === 'title') {
      const remaining = deadline - Date.now()
      if (remaining <= 0) break
      const pending = [...this.#opening].filter(([, owner]) => owner.storage === conn.storage).map(([work]) => work)
      if (!pending.length) {
        if (this.#uncertain.has(conn.storage) || this.#referenced(id)) break
        return action(remaining)
      }
      await withTimeout(Promise.allSettled(pending), remaining, conflict)
    }
    throw new Error(conflict)
  }

  #finishTitle(conn: AgyConnection, id: string) {
    const key = id.toLowerCase()
    if (this.#ids.get(key) !== 'title') return
    const capabilities = fields(fields(conn.initialize.agentCapabilities).sessionCapabilities)
    if (!isObject(capabilities.close)) {
      this.#observe(id)
      return
    }
    const request = this.#whenOwned(conn, id, () => conn.rpc.request<void>('session/close', { sessionId: id }))
    const closing = withTimeout(request, CLOSE_MS, copyOf(antigravityCopy).closed)
      .catch(() => {})
      .finally(() => {
        this.#observe(id)
        this.#closing.delete(closing)
      })
    this.#closing.set(closing, conn)
  }

  async oneShot(request: AgyOneShot): Promise<string> {
    request.beforeSend?.()
    const conn = await this.acquire()
    let sessionId: string | null = null
    let prompted = false
    try {
      const created = await this.newSession(conn, { cwd: request.cwd, mcpServers: [] }, true)
      const id = text(created.sessionId)
      sessionId = id
      const deadline = Date.now() + request.timeoutMs
      const run = <T>(action: (remaining: number) => T) => this.#whenOwned(conn, id, action, deadline)
      const config = () => checkedConfig(conn, id)
      const set = (key: string, value: string) => run((remaining) => setOption(conn, id, key, value, remaining))
      await applySelection(request.model, request.effort, created, config, set)
      let reply = ''
      const result = await run((remaining) => {
        verifyPrompt(conn, id, request.model, request.effort)
        conn.listeners.set(id, (update) => {
          if (text(update.sessionUpdate) !== 'agent_message_chunk') return
          const chunk = text(fields(update.content).text)
          if (chunk && !RETRY_NOTICE.test(chunk)) reply += chunk
        })
        request.beforeSend?.()
        prompted = true
        return withTimeout(
          conn.rpc.request<{ stopReason?: string }>('session/prompt', {
            sessionId: id,
            prompt: agyPrompt(request.prompt),
          }),
          remaining,
          copyOf(antigravityCopy).oneShotTimeout,
        )
      })
      if (result?.stopReason === 'cancelled') throw new Error(copyOf(antigravityCopy).oneShotTimeout)
      return reply
    } catch (error) {
      if (sessionId && prompted)
        await this.#whenOwned(conn, sessionId, () => conn.rpc.notify('session/cancel', { sessionId })).catch(() => {})
      if (agyNeedsLogin(error)) this.signedOut(conn)
      throw agyNeedsLogin(error) ? new Error(AGY_LOGIN_HINT()) : error
    } finally {
      if (sessionId) {
        const id = sessionId
        conn.listeners.delete(id)
        conn.configs.delete(id)
        this.#finishTitle(conn, id)
      }
      conn.holds--
      this.sweep()
    }
  }

  async #onRequest(conn: AgyConnection | null, method: string, params: Fields) {
    this.#activity(text(params?.sessionId))
    if (method !== AGY_PERMISSION_METHOD && method !== AGY_ELICITATION_METHOD) {
      throw new CodexRpcError({ code: METHOD_NOT_FOUND, message: `${CLIENT_NAME} does not handle ${method}` })
    }
    const session = conn?.sessions.get(text(params.sessionId))
    if (!session)
      return method === AGY_ELICITATION_METHOD ? { action: 'decline' } : { outcome: { outcome: 'cancelled' } }
    return session.request(method, params)
  }

  open(context: SessionContext): AgentSession {
    if (context.providerSessionId) this.#observe(context.providerSessionId)
    const session = new AntigravitySession(this, context)
    this.#allSessions.add(session)
    return session
  }

  advise(status: ProviderStatus) {
    return status.executable ? agyAdvisory(status.version) : null
  }

  async status(options: { refresh?: boolean } = {}): Promise<ProviderStatus> {
    const { key, config } = this.#runtime()
    if (options.refresh || (this.#status && this.#status.key !== key)) this.invalidate()
    const generation = this.#generation
    if (!this.#status || this.#now() - this.#status.at >= STATUS_TTL_MS) {
      if (this.#checking?.generation !== generation || this.#checking.key !== key) {
        const checking = {
          key,
          generation,
          promise: this.#installation(config).finally(() => {
            if (this.#checking === checking) this.#checking = null
          }),
        }
        this.#checking = checking
      }
      const value = await this.#checking.promise
      if (generation !== this.#generation || key !== this.#runtime().key) return value
      this.#status = { key, at: this.#now(), value }
    }
    const base = this.#status.value
    const known = this.#catalog
    if (!known || base.problem) return base
    if (known.fingerprint !== key || known.version !== base.version || this.#now() - known.at >= AGY_CATALOG_TTL_MS) {
      this.#catalog = null
      return base
    }
    return {
      ...base,
      loggedIn: known.loggedIn,
      account: known.loggedIn ? { email: null, plan: known.plan } : null,
      models: known.models,
      defaultModel: known.defaultModel,
      problem: known.loggedIn ? null : AGY_LOGIN_HINT(),
    }
  }

  async #installation(config: SessionConfig): Promise<ProviderStatus> {
    const { executable } = config
    const version = executable ? await readVersion(executable, config.env) : null
    return {
      id: 'antigravity',
      name: 'Antigravity',
      enabled: true,
      installed: Boolean(executable),
      executable,
      version,
      loggedIn: null,
      account: null,
      models: [],
      defaultModel: null,
      problem: !executable
        ? agyInstallHint(config)
        : version && agyVersionTooOld(version)
          ? agyOutdatedHint(version)
          : null,
      checkedAt: this.#now(),
      advisory: null,
      update: null,
    }
  }

  async shutdown() {
    await Promise.all([...this.#allSessions].map((session) => session.close().catch(() => {})))
    this.#allSessions.clear()
    this.#current = null
    for (const conn of [...this.#connections.values()]) this.#retire(conn)
    await Promise.all([...this.#closing.keys(), ...this.#draining])
  }
}

export function agyCatalogModels(
  response: Fields,
  resume = false,
): { models: ModelOption[]; defaultModel: string | null } {
  const models = fields(response.models)
  const available = Array.isArray(models.availableModels) ? (models.availableModels as Fields[]) : []
  const variants = agyModels(available.map((model) => `${text(model.modelId)}\t${text(model.name)}`).join('\n'))
  const options = agyConfigOptions(response) ?? []
  const { values: families, current: selected, conflicting } = agyConfigValues(options, 'model')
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
  const thought = agyConfigValues(options, 'thought_level')
  const active = listed.find((model) => model.id === selected)
  if (active && !active.efforts.length) active.efforts = thought.values.filter(Boolean)
  if (resume || conflicting) return { models: listed, defaultModel: null }
  const current = text(models.currentModelId)
  const matches = listed.filter(
    (model) =>
      (!selected || selected === model.id) &&
      (!current || current === model.id || model.efforts.some((effort) => current === `${model.id}-${effort}`)),
  )
  const initial = (selected || current) && matches.length === 1 ? matches[0] : null
  if (initial && !thought.conflicting) {
    const suffix = initial.efforts.find((effort) => current === `${initial.id}-${effort}`)
    const effort = thought.current ?? suffix
    if (
      effort &&
      (!suffix || suffix === effort) &&
      initial.efforts.includes(effort) &&
      (!thought.values.length || thought.values.includes(effort))
    )
      initial.defaultEffort = effort
  }
  return { models: listed, defaultModel: initial?.id ?? null }
}
