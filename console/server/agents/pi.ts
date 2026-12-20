import { createHash } from 'node:crypto'
import { closeSync, mkdirSync, openSync, readSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, normalize } from 'node:path'
import { copyOf, withDetail } from '@dfs/contracts'
import { NPM_PACKAGES } from '@dfs/contracts/desktop'
import { execFileCommand } from '@dfs/contracts/process'
import {
  type AgentFailure,
  DEFAULT_MODEL_TRAITS,
  type ItemStatus,
  type ModelOption,
  type ProviderStatus,
  type ProviderVersionAdvisory,
  type ThreadItem,
} from '../../shared/api.ts'
import { fitTraits } from '../../shared/model-traits.ts'
import { piCopy } from '../copy/agents/pi.ts'
import { type Deferred, deferred } from '../deferred.ts'
import { readVersion, withTimeout } from './env.ts'
import { failureOf, ProcessExitedError } from './failure.ts'
import { locateEditIn } from './locate-edit.ts'
import { desktopNpmPrefix, type UpdatePlan } from './maintenance.ts'
import { materializePiExtension, materializePiInstructions } from './pi-extension.ts'
import {
  PI_DEFAULT_MODEL,
  PI_DIALOGS,
  PI_MIN_VERSION,
  PI_PERMISSION_ENV,
  PI_PERMISSION_MODES,
  PI_TOOLS_ENV,
  type PiAuthType,
  type PiCatalog,
  type PiToolCall,
  piApprovalPayload,
  piApprovalRequest,
  piApprovalValue,
  piAuthType,
  piCatalog,
  piDialogQuestion,
  piDialogResponse,
  piErrorText,
  piFailure,
  piFileChanges,
  piLaunchArgs,
  piMcpTool,
  piModelId,
  piProbeArgs,
  piPrompt,
  piResolveModel,
  piScrub,
  piSessionArgs,
  piThinkingLevel,
  piToolItem,
  piToolsConfig,
  piVersionTooOld,
} from './pi-mapping.ts'
import { type PiHandlers, type PiProcess, spawnPi } from './pi-rpc.ts'
import { defaultSessionConfig, type SessionConfig } from './session-config.ts'
import {
  type AgentProvider,
  type AgentSession,
  contentImages,
  requestApproval,
  type SessionContext,
  type SteerOutcome,
  type SteerRequest,
  settledStatus,
  storeImages,
  type TurnOutcome,
  type TurnRequest,
} from './types.ts'

type Env = Record<string, string | undefined>
type Fields = Record<string, unknown>

export type PiSpawn = (
  executable: string,
  args: string[],
  options: { cwd: string; env: Env; handlers: PiHandlers },
) => PiProcess
export type PiRun = (executable: string, args: string[], env: Env) => Promise<string>

const STATUS_TTL_MS = 60_000
const STOP_TIMEOUT_MS = 10_000
const AUTH_CHECK_TIMEOUT_MS = 10_000
const SETTLE_TIMEOUT_MS = 10_000
const HEADER_BYTES = 64 * 1024

export const PI_COMMAND = 'pi'
export const PI_UPDATE_COMMAND = 'pi update'
export const PI_INSTALL_HINT = (): string => copyOf(piCopy).notInstalled
export const PI_LOGIN_HINT = (): string => copyOf(piCopy).noModels
export const PI_REOPEN_NOTICE = (): string => copyOf(piCopy).settingsChanged
export const PI_LOST_SESSION_NOTICE = (): string => copyOf(piCopy).sessionMissing

export function piInstallHint(config: Pick<SessionConfig, 'command'>) {
  if (config.command === PI_COMMAND) return PI_INSTALL_HINT()
  return copyOf(piCopy).badCommand(config.command)
}

export function piOutdatedHint(version: string) {
  return copyOf(piCopy).tooOld(version, PI_MIN_VERSION, PI_UPDATE_COMMAND)
}

export function piBlockedHint(blocked: readonly string[]) {
  return copyOf(piCopy).blockedLogin(blocked.join(copyOf(piCopy).listSeparator))
}

export function piEffortNotice(effort: string, model: string) {
  return copyOf(piCopy).noEffort(model, effort)
}

export function piAdvisory(version: string | null): ProviderVersionAdvisory {
  const old = piVersionTooOld(version)
  return {
    status: !version ? 'unknown' : old ? 'behind' : 'current',
    latestVersion: null,
    method: copyOf(piCopy).selfUpdate,
    command: PI_UPDATE_COMMAND,
    canUpdate: old,
    message: old && version ? piOutdatedHint(version) : null,
  }
}

export function piUpdatePlan(executable: string, env: Env): UpdatePlan {
  const prefix = desktopNpmPrefix(executable, 'pi')
  return {
    method: 'unknown',
    command: { executable, args: ['update'], env: prefix ? { ...env, npm_config_prefix: prefix } : env },
    display: PI_UPDATE_COMMAND,
    automatic: true,
    latest: { kind: 'npm', packageName: NPM_PACKAGES.pi, tag: 'latest' },
  }
}

export function readPiSessionCwd(file: string): string | null {
  let fd: number | null = null
  try {
    fd = openSync(file, 'r')
    const buffer = Buffer.alloc(HEADER_BYTES)
    const read = readSync(fd, buffer, 0, buffer.length, 0)
    const data = buffer.subarray(0, read).toString('utf8')
    const newline = data.indexOf('\n')
    const header = JSON.parse(newline < 0 ? data : data.slice(0, newline)) as Fields
    return header.type === 'session' && typeof header.cwd === 'string' ? header.cwd : null
  } catch {
    return null
  } finally {
    if (fd !== null) closeSync(fd)
  }
}

function sameDirectory(left: string, right: string) {
  const canonical = (value: string) => {
    try {
      return realpathSync(value)
    } catch {
      return normalize(value)
    }
  }
  return canonical(left) === canonical(right)
}

function text(value: unknown) {
  return typeof value === 'string' ? value : ''
}

function fields(value: unknown): Fields {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Fields) : {}
}

interface Segment {
  id: string
  kind: 'assistant' | 'reasoning'
  text: string
}

interface PiTurn {
  id: string
  onAccepted?: () => void
  accepted: Deferred
  prompted: boolean
  interrupted: boolean
  error: { error: string; failure: AgentFailure } | null
  segments: number
  open: Map<number, Segment>
  calls: Map<string, PiToolCall>
  items: Map<string, ThreadItem>
  declined: Set<string>
  aborts: Set<AbortController>
  done: Deferred
}

interface Running {
  key: string
  fingerprint: string
  process: PiProcess
  state: Fields
}

export class PiSession implements AgentSession {
  readonly #provider: PiProvider
  readonly #ctx: SessionContext
  readonly #servers: string[]
  #sessionFile: string | null
  #model: string
  #mode: SessionContext['permissionMode']
  #turn: PiTurn | null = null
  #running: Running | null = null
  #starting: Promise<Running> | null = null
  #closed = false

  constructor(provider: PiProvider, ctx: SessionContext) {
    this.#provider = provider
    this.#ctx = ctx
    this.#servers = ctx.mcpServers.map((server) => server.name)
    this.#sessionFile = ctx.providerSessionId
    this.#model = ctx.model
    this.#mode = ctx.permissionMode
  }

  get busy() {
    return this.#turn !== null
  }

  async startTurn(request: TurnRequest) {
    if (this.#turn) throw new Error(copyOf(piCopy).turnRunning)
    this.#model = request.model
    this.#mode = request.permissionMode
    const turn: PiTurn = {
      id: request.turnId,
      onAccepted: request.onAccepted,
      accepted: deferred(),
      prompted: false,
      interrupted: false,
      error: null,
      segments: 0,
      open: new Map(),
      calls: new Map(),
      items: new Map(),
      declined: new Set(),
      aborts: new Set(),
      done: deferred(),
    }
    this.#turn = turn
    try {
      const running = await this.#ensure(turn)
      await this.#apply(turn, running, request)
      if (this.#turn !== turn) return
      if (turn.interrupted) {
        this.#finish(turn, { status: 'interrupted', reason: null })
        return
      }
      request.beforeSend?.()
      this.#prompt(turn, running, request)
    } catch (error) {
      if (this.#turn === turn) this.#turn = null
      turn.accepted.resolve()
      turn.done.resolve()
      throw error
    }
  }

  #prompt(turn: PiTurn, running: Running, request: TurnRequest) {
    turn.prompted = true
    running.process.request<Fields>({ type: 'prompt', ...piPrompt(request.text, request.images ?? []) }, 0).then(
      (data) => {
        turn.accepted.resolve()
        if (this.#turn !== turn) return
        if (!turn.interrupted) turn.onAccepted?.()
        if (fields(data).disposition === 'handled')
          this.#finish(turn, turn.interrupted ? { status: 'interrupted', reason: null } : { status: 'completed' })
      },
      (error) => {
        turn.accepted.resolve()
        if (this.#turn !== turn) return
        if (turn.interrupted) {
          this.#finish(turn, { status: 'interrupted', reason: null })
          return
        }
        const exited = error instanceof ProcessExitedError
        const message = piErrorText(error) || copyOf(piCopy).turnFailed
        this.#finish(turn, {
          status: 'failed',
          error: message,
          ...(exited ? { failure: failureOf(message, { kind: 'exited' }) } : {}),
        })
      },
    )
  }

  async #ensure(turn: PiTurn): Promise<Running> {
    const config = this.#provider.config()
    const key = `${config.fingerprint}:${PI_PERMISSION_MODES[this.#mode]}`
    const current = this.#running
    if (current && current.key === key) return current
    if (current) {
      this.#running = null
      if (current.fingerprint !== config.fingerprint) {
        this.#ctx.sink.item(`notice:${turn.id}:reopen`, { type: 'notice', tone: 'info', text: PI_REOPEN_NOTICE() })
      }
      await current.process.stop()
    }
    if (!this.#starting) {
      this.#starting = this.#start(turn, config, key).finally(() => {
        this.#starting = null
      })
    }
    return this.#starting
  }

  #resumeArgs(turn: PiTurn) {
    const file = this.#sessionFile
    if (!file) return null
    const cwd = readPiSessionCwd(file)
    if (!cwd) {
      this.#ctx.sink.item(`notice:${turn.id}:session`, { type: 'notice', tone: 'info', text: PI_LOST_SESSION_NOTICE() })
      return null
    }
    return { file, fork: !sameDirectory(cwd, this.#ctx.cwd) }
  }

  async #start(turn: PiTurn, config: SessionConfig, key: string): Promise<Running> {
    const executable = config.executable
    if (!executable) throw new Error(piInstallHint(config))
    const version = await this.#provider.version(config)
    if (version && piVersionTooOld(version)) throw new Error(piOutdatedHint(version))
    const instructions = this.#ctx.instructions ? this.#provider.instructionsFile(this.#ctx.instructions) : null
    const args = piSessionArgs({
      launchArgs: piLaunchArgs(config.launchArgs),
      extension: this.#provider.extensionFile(),
      instructions,
      skills: this.#ctx.skills?.skills.length ? this.#ctx.skills.skillsRoot : null,
      session: this.#resumeArgs(turn),
    })
    const env: Env = {
      ...config.env,
      [PI_PERMISSION_ENV]: PI_PERMISSION_MODES[this.#mode],
      ...(this.#ctx.mcpServers.length ? { [PI_TOOLS_ENV]: piToolsConfig(this.#ctx.mcpServers) } : {}),
    }
    let running: Running | null = null
    const child = this.#provider.spawn(executable, args, {
      cwd: this.#ctx.cwd,
      env,
      handlers: {
        event: (record) => {
          if (running && this.#running === running) this.#event(record)
        },
        ui: (record) => {
          if (running && this.#running === running) void this.#ui(running, record)
          else child.send({ type: 'extension_ui_response', id: text(record.id), cancelled: true })
        },
      },
    })
    let state: Fields
    try {
      state = fields(await child.request<Fields>({ type: 'get_state' }))
    } catch (error) {
      await child.stop()
      throw new Error(withDetail(copyOf(piCopy).startFailed, piErrorText(error)))
    }
    running = { key, fingerprint: config.fingerprint, process: child, state }
    if (this.#closed) {
      await child.stop()
      throw new Error(copyOf(piCopy).threadClosed)
    }
    this.#running = running
    const sessionFile = text(state.sessionFile)
    if (sessionFile && sessionFile !== this.#sessionFile) {
      this.#sessionFile = sessionFile
      this.#ctx.sink.providerSession(sessionFile)
    }
    const started = running
    void child.exited.then((detail) => {
      if (this.#running !== started) return
      this.#running = null
      const current = this.#turn
      if (!current) return
      this.#finish(
        current,
        current.interrupted
          ? { status: 'interrupted', reason: null }
          : { status: 'failed', error: piScrub(detail), failure: failureOf(piScrub(detail), { kind: 'exited' }) },
      )
    })
    return running
  }

  async #apply(turn: PiTurn, running: Running, request: TurnRequest) {
    const catalog = await this.#provider.catalog()
    const currentId = piModelId(running.state.model)
    let target: { provider: string; modelId: string } | null = null
    let option: ModelOption | undefined
    if (this.#model === PI_DEFAULT_MODEL) {
      const fallback = catalog?.defaultSlug ?? null
      option = this.#provider.model(PI_DEFAULT_MODEL)
      if (fallback && fallback !== currentId) target = piResolveModel(fallback, catalog?.reported ?? [])
    } else {
      option = this.#provider.model(this.#model)
      if (this.#model !== currentId) {
        target = piResolveModel(this.#model, catalog?.reported ?? [])
        if (!target) throw new Error(copyOf(piCopy).noModel(this.#model))
      }
    }
    if (target) {
      const model = await running.process.request<Fields>({
        type: 'set_model',
        provider: target.provider,
        modelId: target.modelId,
      })
      running.state = { ...running.state, model, thinkingLevel: null }
    }
    const provider = text(fields(running.state.model).provider)
    if (provider && catalog?.blocked.includes(provider)) {
      throw new Error(copyOf(piCopy).blockedModel(provider))
    }
    const requested = request.traits ?? DEFAULT_MODEL_TRAITS
    const traits = fitTraits(option, requested)
    if (requested.effort && !traits.effort) {
      this.#ctx.sink.item(`notice:${turn.id}:effort`, {
        type: 'notice',
        tone: 'info',
        text: piEffortNotice(requested.effort, option?.name ?? this.#model),
      })
    }
    if (traits.effort) {
      const level = piThinkingLevel(traits.effort)
      if (running.state.thinkingLevel !== level) {
        await running.process.request({ type: 'set_thinking_level', level })
        running.state = { ...running.state, thinkingLevel: level }
      }
    }
  }

  async steer(request: SteerRequest): Promise<SteerOutcome> {
    const turn = this.#turn
    if (!turn) return 'missed'
    await turn.accepted.promise
    const running = this.#running
    if (this.#turn !== turn || !turn.prompted || !running || turn.interrupted) return 'missed'
    try {
      request.beforeSend?.()
      await running.process.request({
        type: 'prompt',
        ...piPrompt(request.text, request.images),
        streamingBehavior: 'steer',
      })
      return 'delivered'
    } catch {
      return 'unknown'
    }
  }

  #closeSegments(turn: PiTurn) {
    for (const segment of turn.open.values()) {
      if (segment.text) this.#ctx.sink.item(segment.id, { type: segment.kind, text: segment.text, streaming: false })
    }
    turn.open.clear()
  }

  #segment(turn: PiTurn, index: number, kind: Segment['kind']) {
    const existing = turn.open.get(index)
    if (existing && existing.kind === kind) return existing
    const segment: Segment = { id: `${turn.id}:${kind}:${++turn.segments}`, kind, text: '' }
    turn.open.set(index, segment)
    return segment
  }

  #message(turn: PiTurn, update: Fields) {
    const kind = text(update.type)
    const index = typeof update.contentIndex === 'number' ? update.contentIndex : 0
    if (kind === 'text_start' || kind === 'thinking_start') {
      this.#segment(turn, index, kind === 'text_start' ? 'assistant' : 'reasoning')
      return
    }
    if (kind === 'text_delta' || kind === 'thinking_delta') {
      const segment = this.#segment(turn, index, kind === 'text_delta' ? 'assistant' : 'reasoning')
      segment.text += text(update.delta)
      if (segment.text)
        this.#ctx.sink.item(segment.id, { type: segment.kind, text: segment.text, streaming: true }, true)
      return
    }
    if (kind === 'text_end' || kind === 'thinking_end') {
      const segment = this.#segment(turn, index, kind === 'text_end' ? 'assistant' : 'reasoning')
      const content = text(update.content)
      if (content) segment.text = content
      turn.open.delete(index)
      if (segment.text) this.#ctx.sink.item(segment.id, { type: segment.kind, text: segment.text, streaming: false })
    }
  }

  #emitTool(turn: PiTurn, id: string, item: ThreadItem) {
    const previous = turn.items.get(id)
    turn.items.set(id, item)
    if (previous && JSON.stringify(previous) === JSON.stringify(item)) return
    this.#ctx.sink.item(id, item)
  }

  #toolStart(turn: PiTurn, record: Fields) {
    const id = text(record.toolCallId)
    if (!id) return
    this.#closeSegments(turn)
    const name = text(record.toolName)
    const args = fields(record.args)
    const changes = name === 'edit' || name === 'write' ? piFileChanges(name, args, locateEditIn(this.#ctx.cwd)) : null
    const call: PiToolCall = { name, args, changes }
    turn.calls.set(id, call)
    this.#emitTool(turn, id, piToolItem(call, 'running', null, false, this.#servers))
  }

  #toolEnd(turn: PiTurn, record: Fields) {
    const id = text(record.toolCallId)
    if (!id) return
    const call = turn.calls.get(id) ?? { name: text(record.toolName), args: {}, changes: null }
    const isError = record.isError === true
    const status: ItemStatus = turn.declined.has(id)
      ? 'declined'
      : isError
        ? turn.interrupted
          ? 'interrupted'
          : 'failed'
        : 'completed'
    let item = piToolItem(call, status, record.result, isError, this.#servers)
    if (item.type === 'tool' && piMcpTool(call.name, this.#servers)) {
      const images = storeImages(this.#ctx.sink, contentImages(fields(record.result).content))
      if (images.length) item = { ...item, images }
    }
    this.#emitTool(turn, id, item)
  }

  #event(record: Fields) {
    const turn = this.#turn
    if (!turn) return
    switch (text(record.type)) {
      case 'message_update':
        this.#message(turn, fields(record.assistantMessageEvent))
        return
      case 'message_end': {
        const message = fields(record.message)
        if (message.role !== 'assistant') return
        this.#closeSegments(turn)
        const reason = text(message.stopReason)
        if (reason === 'error') turn.error = piFailure(text(message.errorMessage), text(message.provider))
        else if (reason && reason !== 'aborted') turn.error = null
        return
      }
      case 'tool_execution_start':
        this.#toolStart(turn, record)
        return
      case 'tool_execution_end':
        this.#toolEnd(turn, record)
        return
      case 'extension_error':
        this.#ctx.sink.item(`notice:${turn.id}:extension:${text(record.extensionPath)}:${text(record.event)}`, {
          type: 'notice',
          tone: 'warning',
          text: withDetail(
            copyOf(piCopy).extensionFailed,
            copyOf(piCopy).extensionError(text(record.extensionPath), piScrub(text(record.error))),
          ),
        })
        return
      case 'agent_settled':
        void this.#settle(turn, record.aborted === true)
        return
      default:
        return
    }
  }

  async #settle(turn: PiTurn, aborted: boolean) {
    if (turn.onAccepted && !aborted && !turn.interrupted && !turn.error) {
      if (!turn.prompted) return
      await turn.accepted.promise
      if (this.#turn !== turn) return
    }
    const running = this.#running
    let state: Fields | null = null
    try {
      state = running ? fields(await running.process.request<Fields>({ type: 'get_state' }, SETTLE_TIMEOUT_MS)) : null
    } catch {
      state = null
    }
    if (this.#turn !== turn) return
    if (running && state) {
      running.state = { ...running.state, model: state.model, thinkingLevel: state.thinkingLevel }
      if (
        state.isStreaming === true ||
        (typeof state.pendingMessageCount === 'number' && state.pendingMessageCount > 0)
      ) {
        return
      }
    }
    if (aborted || turn.interrupted) this.#finish(turn, { status: 'interrupted', reason: null })
    else if (turn.error) this.#finish(turn, { status: 'failed', ...turn.error })
    else this.#finish(turn, { status: 'completed' })
  }

  async #ask(turn: PiTurn, itemId: string | null, request: Parameters<SessionContext['sink']['approval']>[1]) {
    const answer = await requestApproval(this.#ctx.sink, turn.aborts, itemId, request)
    if (answer.decision === 'cancel' && this.#turn === turn && !turn.interrupted) void this.stop()
    return answer
  }

  async #ui(running: Running, record: Fields) {
    const method = text(record.method)
    const id = text(record.id)
    if (method === 'notify') {
      const turn = this.#turn
      const tone = record.notifyType === 'error' ? 'error' : record.notifyType === 'warning' ? 'warning' : 'info'
      if (turn && text(record.message)) {
        this.#ctx.sink.item(`notice:${turn.id}:notify:${id}`, { type: 'notice', tone, text: text(record.message) })
      }
      return
    }
    if (!PI_DIALOGS.has(method)) return
    const turn = this.#turn
    const cancel = () => running.process.send({ type: 'extension_ui_response', id, cancelled: true })
    if (!turn) {
      cancel()
      return
    }
    const approval = piApprovalPayload(record)
    if (approval) {
      const request = piApprovalRequest(approval, this.#servers, locateEditIn(this.#ctx.cwd))
      const answer = await this.#ask(turn, approval.toolCallId || null, request)
      if (answer.decision === 'decline' && approval.toolCallId) turn.declined.add(approval.toolCallId)
      running.process.send({ type: 'extension_ui_response', id, value: piApprovalValue(answer) })
      return
    }
    const question = piDialogQuestion(record)
    if (!question) {
      cancel()
      return
    }
    const answer = await this.#ask(turn, null, { kind: 'question', questions: [question] })
    running.process.send(piDialogResponse(record, answer))
  }

  #finish(turn: PiTurn, outcome: TurnOutcome) {
    if (this.#turn !== turn) return
    this.#turn = null
    this.#closeSegments(turn)
    for (const [itemId, item] of turn.items) {
      if (!('status' in item) || item.status !== 'running') continue
      this.#ctx.sink.item(itemId, { ...item, status: settledStatus(outcome.status) } as ThreadItem)
    }
    for (const abort of turn.aborts) abort.abort()
    this.#ctx.sink.turnEnded(outcome, turn.id)
    turn.accepted.resolve()
    turn.done.resolve()
  }

  async stop() {
    const turn = this.#turn
    if (!turn) return
    turn.interrupted = true
    for (const abort of turn.aborts) abort.abort()
    const running = this.#running
    if (!turn.prompted || !running) return
    try {
      await running.process.request({ type: 'clear_queue' }, STOP_TIMEOUT_MS).catch(() => {})
      await withTimeout(
        running.process.request({ type: 'abort' }, STOP_TIMEOUT_MS),
        STOP_TIMEOUT_MS,
        copyOf(piCopy).notStopped,
      )
      await withTimeout(turn.done.promise, STOP_TIMEOUT_MS, copyOf(piCopy).notStopped)
    } catch {
      this.#finish(turn, { status: 'interrupted', reason: null })
    }
  }

  async setPermissionMode(mode: SessionContext['permissionMode']) {
    this.#mode = mode
  }

  async setModel(model: string) {
    this.#model = model
  }

  async close() {
    this.#closed = true
    const turn = this.#turn
    if (turn) {
      turn.interrupted = true
      this.#finish(turn, { status: 'interrupted', reason: copyOf(piCopy).threadClosed })
    }
    const running = this.#running
    this.#running = null
    const starting = this.#starting
    if (running) await running.process.stop()
    if (starting) await starting.then((late) => late.process.stop()).catch(() => {})
    this.#provider.forget(this)
  }
}

interface Catalog extends PiCatalog {
  fingerprint: string
  defaultSlug: string | null
  loggedIn: boolean
}

export interface PiProviderOptions {
  env?: Env
  spawn?: PiSpawn
  run?: PiRun
  config?: () => SessionConfig
  dir?: string
}

export const runPi: PiRun = (executable, args, env) =>
  new Promise((resolve) => {
    execFileCommand(
      executable,
      args,
      { env, timeout: AUTH_CHECK_TIMEOUT_MS, maxBuffer: 1024 * 1024 },
      (_error, stdout) => resolve(stdout),
    )
  })

export class PiProvider implements AgentProvider {
  readonly id = 'pi' as const
  readonly #spawn: PiSpawn
  readonly #run: PiRun
  readonly #config: () => SessionConfig
  readonly #dir: string
  readonly #sessions = new Set<PiSession>()
  readonly #models = new Map<string, ModelOption>()
  readonly #versions = new Map<string, Promise<string | null>>()
  #catalog: Catalog | null = null
  #status: { at: number; value: ProviderStatus } | null = null
  #checking: { generation: number; promise: Promise<ProviderStatus> } | null = null
  #generation = 0
  #extension: string | null = null

  constructor(options: PiProviderOptions = {}) {
    const env = options.env ?? process.env
    this.#spawn = options.spawn ?? ((executable, args, spawnOptions) => spawnPi(executable, args, spawnOptions))
    this.#run = options.run ?? runPi
    this.#config = options.config ?? (() => defaultSessionConfig('pi', env))
    this.#dir = options.dir ?? join(tmpdir(), 'dfs-console-pi')
    rmSync(join(this.#dir, 'instructions'), { recursive: true, force: true })
  }

  config() {
    return this.#config()
  }

  invalidate() {
    this.#status = null
    this.#catalog = null
    this.#versions.clear()
    this.#generation++
  }

  newSessionId() {
    return null
  }

  model(id: string) {
    return this.#models.get(id)
  }

  spawn(executable: string, args: string[], options: Parameters<PiSpawn>[2]) {
    return this.#spawn(executable, args, options)
  }

  extensionFile() {
    this.#extension ??= materializePiExtension(this.#dir)
    return this.#extension
  }

  instructionsFile(instructions: string) {
    const hash = createHash('sha256').update(instructions).digest('hex').slice(0, 16)
    return materializePiInstructions(join(this.#dir, 'instructions'), `${hash}.md`, instructions)
  }

  version(config: SessionConfig) {
    const executable = config.executable
    if (!executable) return Promise.resolve(null)
    const key = `${config.fingerprint}`
    let known = this.#versions.get(key)
    if (!known) {
      known = readVersion(executable, config.env)
      this.#versions.set(key, known)
    }
    return known
  }

  async catalog(): Promise<Catalog | null> {
    const config = this.config()
    if (this.#catalog?.fingerprint === config.fingerprint) return this.#catalog
    await this.status()
    return this.#catalog?.fingerprint === config.fingerprint ? this.#catalog : null
  }

  forget(session: PiSession) {
    this.#sessions.delete(session)
  }

  open(context: SessionContext): PiSession {
    const session = new PiSession(this, context)
    this.#sessions.add(session)
    return session
  }

  advise(status: ProviderStatus) {
    return status.executable ? piAdvisory(status.version) : null
  }

  updatePlan(status: ProviderStatus) {
    if (!status.executable || !piVersionTooOld(status.version)) return null
    return piUpdatePlan(status.executable, this.config().env)
  }

  async status(options: { refresh?: boolean } = {}) {
    const cached = this.#status
    if (!options.refresh && cached && Date.now() - cached.at < STATUS_TTL_MS) return cached.value
    if (options.refresh) {
      this.#catalog = null
      this.#versions.clear()
    }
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
    if (generation === this.#generation) this.#status = { at: Date.now(), value }
    return value
  }

  async #authTypes(config: SessionConfig, providers: readonly string[]) {
    const executable = config.executable as string
    const entries = await Promise.all(
      providers.map(async (provider) => {
        const output = await this.#run(
          executable,
          ['auth', 'check', '--provider', provider, '--json', '--no-refresh'],
          config.env,
        ).catch(() => '')
        return [provider, piAuthType(output)] as const
      }),
    )
    return new Map<string, PiAuthType | null>(entries)
  }

  async #inventory(config: SessionConfig) {
    const probeDir = join(this.#dir, 'probe')
    mkdirSync(probeDir, { recursive: true })
    let probe: PiProcess | null = null
    probe = this.#spawn(config.executable as string, piProbeArgs(piLaunchArgs(config.launchArgs)), {
      cwd: probeDir,
      env: config.env,
      handlers: {
        event: () => {},
        ui: (record) => {
          if (PI_DIALOGS.has(text(record.method))) {
            probe?.send({ type: 'extension_ui_response', id: text(record.id), cancelled: true })
          }
        },
      },
    })
    try {
      const state = await probe.request<Fields>({ type: 'get_state' })
      const available = await probe.request<Fields>({ type: 'get_available_models' })
      return { state, available }
    } finally {
      await probe.stop()
    }
  }

  async #catalogFor(config: SessionConfig): Promise<Catalog> {
    const known = this.#catalog
    if (known && known.fingerprint === config.fingerprint && known.loggedIn) return known
    const { state, available } = await this.#inventory(config)
    const listed = Array.isArray(fields(available).models) ? (fields(available).models as unknown[]) : []
    const providers = [...new Set(listed.map((model) => text(fields(model).provider)).filter(Boolean))]
    const auth = await this.#authTypes(config, providers)
    const catalog = piCatalog(available, state, (provider) => auth.get(provider) ?? null)
    const defaultSlug = piModelId(fields(state).model)
    const result: Catalog = {
      ...catalog,
      fingerprint: config.fingerprint,
      defaultSlug:
        defaultSlug && catalog.reported.some((model) => piModelId(model) === defaultSlug) ? defaultSlug : null,
      loggedIn: listed.length > 0,
    }
    this.#catalog = result
    for (const model of result.models) this.#models.set(model.id, model)
    return result
  }

  async #probe(): Promise<ProviderStatus> {
    const config = this.config()
    const base: ProviderStatus = {
      id: 'pi',
      name: 'Pi',
      enabled: true,
      installed: false,
      executable: null,
      version: null,
      loggedIn: false,
      account: null,
      models: [],
      defaultModel: null,
      problem: piInstallHint(config),
      checkedAt: Date.now(),
      advisory: null,
      update: null,
    }
    const executable = config.executable
    if (!executable) return base
    const version = await this.version(config)
    const found = { ...base, installed: true, executable, version, problem: null }
    if (version && piVersionTooOld(version)) return { ...found, problem: piOutdatedHint(version) }
    try {
      const catalog = await this.#catalogFor(config)
      const usable = catalog.reported.length > 0
      return {
        ...found,
        loggedIn: catalog.loggedIn,
        account: catalog.loggedIn
          ? { email: null, plan: catalog.providers.join(copyOf(piCopy).listSeparator) || null }
          : null,
        models: catalog.models,
        defaultModel: catalog.defaultModel,
        problem: usable ? null : catalog.blocked.length ? piBlockedHint(catalog.blocked) : PI_LOGIN_HINT(),
      }
    } catch (error) {
      return { ...found, problem: withDetail(copyOf(piCopy).checkFailed, piErrorText(error)) }
    }
  }

  async shutdown() {
    await Promise.all([...this.#sessions].map((session) => session.close().catch(() => {})))
    this.#sessions.clear()
  }
}
