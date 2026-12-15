import { createHash } from 'node:crypto'
import { chmodSync, type FSWatcher, mkdirSync, realpathSync, statSync, watch } from 'node:fs'
import { dirname, join } from 'node:path'
import { copyOf, withDetail } from '@dfs/contracts'
import {
  type AgentFailure,
  type CodexAuthState,
  DEFAULT_MODEL_TRAITS,
  type ModelOption,
  type PermissionMode,
  type ProviderAccount,
  type ProviderStatus,
  type ThreadItem,
} from '../../shared/api.ts'
import { codexApiKeyRejected, codexForkedNotice, codexTurnExpired, codexUsageLimit } from '../../shared/codex-auth.ts'
import { fitTraits, type ModelCapabilities, sortEfforts } from '../../shared/model-traits.ts'
import { codexCopy } from '../copy/agents/codex.ts'
import type { CodexCredential } from './codex-auth.ts'
import { CODEX_MODELS_CACHE, type CodexCatalog, codexCatalogArgs, syncCodexCatalog } from './codex-catalog.ts'
import { prepareCodexHome, sharedCodexHome } from './codex-home.ts'
import { genericTurnError, inputFailure, rejectedInput } from './codex-input.ts'
import {
  type CodexItem,
  codexApprovalRequest,
  codexApprovalResponse,
  codexDeclineFeedback,
  codexElicitationAcceptance,
  codexFailure,
  codexMcpConfig,
  codexPlan,
  codexReasoningText,
  codexThreadItem,
  codexToolImages,
  codexTurnError,
} from './codex-mapping.ts'
import {
  type CodexProcess,
  CodexRpcError,
  type JsonLineRpc,
  METHOD_NOT_FOUND,
  type RequestId,
  type RpcHandlers,
  spawnAppServer,
} from './codex-rpc.ts'
import { CLIENT_NAME, CLIENT_TITLE, CLIENT_VERSION, readVersion, withTimeout } from './env.ts'
import { failureOf } from './failure.ts'
import { CODEX_TURN_POLICIES, codexDeveloperInstructions } from './modes.ts'
import { type CodexConfig, defaultSessionConfig } from './session-config.ts'
import { skillIndexText } from './skills.ts'
import { folderStamp, handshake, StartupError, type StartupTiming } from './startup.ts'
import {
  type AgentImage,
  type AgentProvider,
  type AgentSession,
  type ApprovalAnswer,
  clipOutput,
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
type Spawn = (executable: string, env: Env, handlers: RpcHandlers, args: string[]) => CodexProcess

const STATUS_TTL_MS = 60_000
const CATALOG_SETTLE_MS = 300
const REQUEST_TIMEOUT_MS = 20_000
const INTERRUPT_TIMEOUT_MS = 10_000

export const CODEX_STATE_DIR = 'codex-state'
const CODEX_BACKFILL = /state db backfill/i
const CODEX_BACKFILL_WAIT = /timed out waiting for state db backfill|state db backfill (?:is|already) running/i
const CODEX_LOCKED = /database is locked|another database migration is running|another codex process/i
const CODEX_DAMAGED = /damaged (?:codex )?local database|database disk image is malformed|file is not a database/i

export type CodexStartupReason = 'backfillBusy' | 'locked' | 'damaged' | 'quiet' | 'tooLong' | 'exited'

export function codexStartupReason(cause: StartupError['why'], tail: string): CodexStartupReason {
  if (CODEX_BACKFILL_WAIT.test(tail)) return 'backfillBusy'
  if (CODEX_LOCKED.test(tail)) return 'locked'
  if (CODEX_DAMAGED.test(tail)) return 'damaged'
  return cause
}

export function codexStartupFailure(
  cause: StartupError['why'],
  tail: string,
): { error: string; failure: AgentFailure } {
  const reason = copyOf(codexCopy).startup[codexStartupReason(cause, tail)]
  return {
    error: withDetail(reason, tail),
    failure: { kind: 'startup', retryable: false, service: 'OpenAI', status: null, reason, action: null, detail: null },
  }
}

function startupError(error: unknown) {
  if (!(error instanceof StartupError)) return error
  const { error: message, failure } = codexStartupFailure(error.why, error.tail)
  error.message = message
  error.failure = failure
  return error
}

export const CODEX_INSTALL_HINT = (): string => copyOf(codexCopy).notInstalled
export const CODEX_LOGIN_HINT = (): string => copyOf(codexCopy).signedOut
export const CODEX_REOPEN_NOTICE = (): string => copyOf(codexCopy).settingsChanged

export function codexInstallHint(config: Pick<CodexConfig, 'command'>) {
  if (config.command === 'codex') return CODEX_INSTALL_HINT()
  return copyOf(codexCopy).badCommand(config.command)
}

export function codexLoginHint(config: Pick<CodexConfig, 'configDir'>) {
  if (!config.configDir) return CODEX_LOGIN_HINT()
  return copyOf(codexCopy).signedOutDir(config.configDir, config.configDir)
}

export function codexEffortNotice(effort: string, model: string) {
  return copyOf(codexCopy).noEffort(model, effort)
}

export const CODEX_STANDARD_TIER = 'default'

const CODEX_FAST_TIERS = new Set(['fast', 'priority'])

export function codexFastTier(model: Fields): string | null {
  const tiers = Array.isArray(model.serviceTiers) && model.serviceTiers.length ? model.serviceTiers : []
  const ids = tiers.length
    ? tiers.map((tier) => text((tier as Fields | null)?.id))
    : Array.isArray(model.additionalSpeedTiers)
      ? model.additionalSpeedTiers.map(text)
      : []
  return ids.find((id) => CODEX_FAST_TIERS.has(id)) ?? null
}

export function codexModelOption(model: Fields): ModelOption & { fastTier: string | null } {
  const id = text(model.model) || text(model.id)
  const efforts = Array.isArray(model.supportedReasoningEfforts)
    ? sortEfforts(
        model.supportedReasoningEfforts.map((option) =>
          typeof option === 'string' ? option : text((option as Fields | null)?.reasoningEffort),
        ),
      )
    : []
  const defaultEffort = text(model.defaultReasoningEffort)
  const fastTier = codexFastTier(model)
  return {
    id,
    name: text(model.displayName) || id,
    description: text(model.description) || null,
    efforts,
    defaultEffort: efforts.includes(defaultEffort) ? defaultEffort : null,
    fast: fastTier !== null,
    ultracode: false,
    fastTier,
  }
}

export function codexAccount(response: { account?: unknown }): ProviderAccount | null {
  const account = response.account as { type?: unknown; email?: unknown; planType?: unknown } | null | undefined
  if (!account) return null
  if (account.type === 'chatgpt') {
    const email = typeof account.email === 'string' && account.email.trim() ? account.email.trim() : null
    const plan = typeof account.planType === 'string' && account.planType ? account.planType : null
    return { email, plan }
  }
  if (account.type === 'apiKey') return { email: null, plan: 'API key' }
  if (account.type === 'amazonBedrock') return { email: null, plan: 'Amazon Bedrock' }
  return null
}

export interface CodexConnection {
  fingerprint: string
  settings?: string
  credential?: CodexCredential | null
  modelProvider?: string | null
  catalog?: string | null
  process: CodexProcess
  rpc: JsonLineRpc
  loaded: Set<string>
  threads: Map<string, CodexSession>
  sessions: Set<CodexSession>
  skillsRoot?: string | null
  skillsRefused?: boolean
  holds?: number
  listeners?: Map<string, (method: string, params: Fields) => void>
}

export interface CodexOneShot {
  model: string
  effort: string | null
  prompt: string
  schema: object
  cwd: string
  timeoutMs: number
}

export const CODEX_ONE_SHOT_SOURCE = 'thread_title'

export const CODEX_SKILL_ROOTS_METHOD = 'skills/extraRoots/set'

export const CODEX_ELICITATION_METHOD = 'mcpServer/elicitation/request'

export const CODEX_APPROVAL_METHODS = [
  'item/commandExecution/requestApproval',
  'item/fileChange/requestApproval',
  'item/permissions/requestApproval',
]

function httpStatusOf(value: unknown): number | null {
  if (!value || typeof value !== 'object') return null
  const fields = value as Fields
  if (typeof fields.httpStatusCode === 'number') return fields.httpStatusCode
  for (const nested of Object.values(fields)) {
    const status = httpStatusOf(nested)
    if (status !== null) return status
  }
  return null
}

export function codexErrorKind(error: Fields | null | undefined): 'unauthorized' | 'usageLimit' | null {
  if (!error) return null
  const info = error.codexErrorInfo
  const message = `${text(error.message)} ${text(error.additionalDetails)}`
  if (info === 'usageLimitExceeded' || message.includes('subscription_sharing_usage_limit_exceeded'))
    return 'usageLimit'
  if (info === 'unauthorized' || httpStatusOf(info) === 401) return 'unauthorized'
  return null
}

export interface CodexAuthSource {
  credential(): Promise<CodexCredential>
  unauthorized(credential: CodexCredential): 'expired' | 'lost' | 'apiKey'
  summary(): { usable: boolean; email: string | null; plan: string | null; problem: string | null }
  state(): CodexAuthState
}

export const CODEX_CHATGPT_PROVIDER = 'openai_chatgpt_plan'
export const CODEX_API_KEY_PROVIDER = 'openai_api_key'

export function codexStateArgs(stateDir: string | undefined) {
  return stateDir ? ['-c', `sqlite_home=${JSON.stringify(stateDir)}`] : []
}

export function codexProviderArgs(method: 'chatgpt' | 'apiKey') {
  const [id, name, envKey] =
    method === 'chatgpt'
      ? [CODEX_CHATGPT_PROVIDER, 'ChatGPT plan', 'ACCESS_TOKEN']
      : [CODEX_API_KEY_PROVIDER, 'OpenAI API key', 'OPENAI_API_KEY']
  return [
    `model_provider="${id}"`,
    `model_providers.${id}.name="${name}"`,
    `model_providers.${id}.base_url="https://api.openai.com/v1"`,
    `model_providers.${id}.env_key="${envKey}"`,
    `model_providers.${id}.wire_api="responses"`,
    `model_providers.${id}.requires_openai_auth=false`,
    `model_providers.${id}.supports_websockets=false`,
  ].flatMap((value) => ['-c', value])
}

const CREDENTIAL_VARIABLES = ['ACCESS_TOKEN', 'OPENAI_API_KEY', 'CODEX_API_KEY', 'CODEX_HOME']

export function codexLoggedIn(response: { account?: unknown; requiresOpenaiAuth?: boolean }) {
  return Boolean(response.account) || response.requiresOpenaiAuth === false
}

function text(value: unknown) {
  return typeof value === 'string' ? value : ''
}

export function codexUserInput(textValue: string, images: readonly AgentImage[] = []) {
  return [
    { type: 'text', text: textValue, text_elements: [] },
    ...images.map((image) =>
      image.path
        ? { type: 'localImage', path: image.path }
        : { type: 'image', url: `data:${image.mimeType};base64,${image.data}` },
    ),
  ]
}

function turnIdOf(params: Fields) {
  return text(params.turnId) || text((params.turn as Fields | undefined)?.id) || undefined
}

type Buffered =
  | { kind: 'notification'; method: string; params: Fields }
  | { kind: 'request'; method: string; params: Fields; resolve: (value: unknown) => void; reject: (e: Error) => void }

interface CodexTurn {
  id: string
  codexTurnId: string | undefined
  buffered: Buffered[]
  items: Map<string, ThreadItem>
  texts: Map<string, string>
  reasoning: Map<string, string[]>
  openTexts: Set<string>
  processes: Map<string, string>
  earlyOutput: Map<string, string>
  aborts: Set<AbortController>
  interrupted: boolean
  explained?: string
  retryingInput?: boolean
  completing?: boolean
  error?: Fields
  started: Promise<void>
  resolveStarted: () => void
  done: Promise<void>
  resolveDone: () => void
}

export class CodexSession implements AgentSession {
  readonly #provider: CodexProvider
  readonly #ctx: SessionContext
  #skillIndex = ''
  #codexThreadId: string | null
  #model: string
  #mode: PermissionMode
  #turn: CodexTurn | null = null
  #conn: CodexConnection | null = null
  readonly #finished = new Set<string>()

  constructor(provider: CodexProvider, ctx: SessionContext) {
    this.#provider = provider
    this.#ctx = ctx
    this.#codexThreadId = ctx.providerSessionId
    this.#model = ctx.model
    this.#mode = ctx.permissionMode
  }

  get retryingInput() {
    return this.#turn?.retryingInput === true
  }

  get busy() {
    return this.#turn !== null
  }

  get connection() {
    return this.#conn
  }

  #rpc() {
    const conn = this.#conn
    if (!conn) throw new Error(copyOf(codexCopy).closed)
    return conn.rpc
  }

  #leave() {
    const conn = this.#conn
    if (!conn) return
    this.#conn = null
    conn.sessions.delete(this)
    if (this.#codexThreadId && conn.threads.get(this.#codexThreadId) === this) conn.threads.delete(this.#codexThreadId)
  }

  detach(conn: CodexConnection) {
    if (this.#conn === conn) this.#leave()
  }

  async startTurn(request: TurnRequest) {
    if (this.#turn) throw new Error(copyOf(codexCopy).turnRunning)
    if (request.freshThread) {
      const previous = this.#codexThreadId
      const conn = this.#conn
      this.#leave()
      this.#codexThreadId = null
      this.#finished.clear()
      if (previous && conn) {
        conn.loaded.delete(previous)
        conn.rpc.request('thread/unsubscribe', { threadId: previous }).catch(() => {})
      }
    }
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
    const turn: CodexTurn = {
      id: request.turnId,
      codexTurnId: undefined,
      buffered: [],
      items: new Map(),
      texts: new Map(),
      reasoning: new Map(),
      openTexts: new Set(),
      processes: new Map(),
      earlyOutput: new Map(),
      aborts: new Set(),
      interrupted: false,
      started,
      resolveStarted,
      done,
      resolveDone,
    }
    this.#turn = turn
    try {
      let preparing = false
      const conn = await this.#provider.connectForTurn(() => {
        preparing = true
        request.onPreparing?.()
        this.#ctx.sink.item(`notice:${request.turnId}:preparing`, {
          type: 'notice',
          tone: 'info',
          text: copyOf(codexCopy).preparingTurn,
        })
      })
      if (preparing) {
        this.#ctx.sink.item(`notice:${request.turnId}:preparing`, {
          type: 'notice',
          tone: 'info',
          text: copyOf(codexCopy).preparedTurn,
        })
      }
      const previous = this.#conn
      if (previous && previous !== conn) {
        this.#leave()
        this.#provider.sweep()
        if ((previous.settings ?? previous.fingerprint) !== (conn.settings ?? conn.fingerprint)) {
          this.#ctx.sink.item(`notice:${request.turnId}:reopen`, {
            type: 'notice',
            tone: 'info',
            text: CODEX_REOPEN_NOTICE(),
          })
        }
      }
      this.#conn = conn
      conn.sessions.add(this)
      const rpc = conn.rpc
      const threadId = await this.#ensureThread(conn)
      const model = this.#provider.model(this.#model)
      const requested = request.traits ?? DEFAULT_MODEL_TRAITS
      const traits = model ? fitTraits(model, requested) : requested
      if (requested.effort && !traits.effort) {
        this.#ctx.sink.item(`notice:${request.turnId}:effort`, {
          type: 'notice',
          tone: 'info',
          text: codexEffortNotice(requested.effort, this.#model),
        })
      }
      const fastTier = model?.fastTier ?? null
      const response = await withTimeout(
        rpc.request<{ turn: { id: string } }>('turn/start', {
          threadId,
          input: codexUserInput(request.text, request.images),
          cwd: this.#ctx.cwd,
          model: this.#model,
          ...CODEX_TURN_POLICIES[this.#mode],
          ...(traits.effort ? { effort: traits.effort } : {}),
          ...(fastTier ? { serviceTierForTurn: traits.fast ? fastTier : CODEX_STANDARD_TIER } : {}),
        }),
        REQUEST_TIMEOUT_MS,
        copyOf(codexCopy).noTurnStart,
      )
      if (this.#turn !== turn) return
      this.#adopt(turn, response.turn.id)
      if (turn.interrupted) void this.#interrupt(turn)
    } catch (error) {
      if (this.#turn === turn) this.#turn = null
      turn.resolveStarted()
      throw error
    }
  }

  async steer(request: SteerRequest): Promise<SteerOutcome> {
    const turn = this.#turn
    if (!turn) return 'missed'
    if (turn.codexTurnId === undefined) await Promise.race([turn.started, turn.done])
    const threadId = this.#codexThreadId
    const expectedTurnId = turn.codexTurnId
    if (this.#turn !== turn || !threadId || !expectedTurnId) return 'missed'
    try {
      const rpc = this.#rpc()
      await withTimeout(
        rpc.request('turn/steer', {
          threadId,
          expectedTurnId,
          input: codexUserInput(request.text, request.images),
          clientUserMessageId: request.steerId,
        }),
        REQUEST_TIMEOUT_MS,
        copyOf(codexCopy).noTurnSteer,
      )
      return 'delivered'
    } catch {
      return 'missed'
    }
  }

  async #shareSkills(conn: CodexConnection) {
    const skills = this.#ctx.skills
    const root = skills?.skillsRoot ?? null
    this.#skillIndex = ''
    if (!conn.skillsRefused && (conn.skillsRoot ?? null) !== root) {
      try {
        await withTimeout(
          conn.rpc.request(CODEX_SKILL_ROOTS_METHOD, { extraRoots: root ? [root] : [] }),
          REQUEST_TIMEOUT_MS,
          copyOf(codexCopy).noSkillRoots,
        )
        conn.skillsRoot = root
      } catch {
        conn.skillsRefused = true
      }
    }
    if (skills && conn.skillsRoot !== root) this.#skillIndex = skillIndexText(skills.skills, this.#ctx.language ?? 'zh')
  }

  async #ensureThread(conn: CodexConnection) {
    const rpc = conn.rpc
    if (!this.#codexThreadId || !conn.loaded.has(this.#codexThreadId)) await this.#shareSkills(conn)
    if (!this.#codexThreadId) {
      const started = await withTimeout(
        rpc.request<{ thread: { id: string } }>('thread/start', {
          cwd: this.#ctx.cwd,
          model: this.#model,
          ...this.#threadConfig(),
        }),
        REQUEST_TIMEOUT_MS,
        copyOf(codexCopy).noThreadStart,
      )
      const id = started.thread.id
      this.#codexThreadId = id
      this.#ctx.sink.providerSession(id)
      conn.threads.set(id, this)
      conn.loaded.add(id)
      return id
    }
    const id = this.#codexThreadId
    if (!conn.loaded.has(id)) {
      conn.threads.set(id, this)
      const resumed = await withTimeout(
        rpc.request<{ thread?: Fields; modelProvider?: string }>('thread/resume', {
          threadId: id,
          cwd: this.#ctx.cwd,
          model: this.#model,
          ...this.#threadConfig(),
        }),
        REQUEST_TIMEOUT_MS,
        copyOf(codexCopy).noThreadResume,
      )
      conn.loaded.add(id)
      const recorded = text(resumed?.thread?.modelProvider) || text(resumed?.modelProvider)
      if (conn.modelProvider && recorded && recorded !== conn.modelProvider) return this.#fork(conn, id)
    }
    conn.threads.set(id, this)
    return id
  }

  async #fork(conn: CodexConnection, id: string) {
    const forked = await withTimeout(
      conn.rpc.request<{ thread: { id: string } }>('thread/fork', {
        threadId: id,
        modelProvider: conn.modelProvider,
        cwd: this.#ctx.cwd,
        model: this.#model,
        ...this.#threadConfig(),
      }),
      REQUEST_TIMEOUT_MS,
      copyOf(codexCopy).noThreadFork,
    )
    const next = forked.thread.id
    conn.threads.delete(id)
    conn.loaded.delete(id)
    conn.rpc.request('thread/unsubscribe', { threadId: id }).catch(() => {})
    this.#codexThreadId = next
    this.#ctx.sink.providerSession(next)
    conn.threads.set(next, this)
    conn.loaded.add(next)
    const turn = this.#turn
    if (turn) {
      this.#ctx.sink.item(`notice:${turn.id}:fork`, { type: 'notice', tone: 'info', text: codexForkedNotice() })
    }
    return next
  }

  #threadConfig() {
    return {
      developerInstructions: codexDeveloperInstructions(
        [this.#ctx.instructions, this.#skillIndex].filter(Boolean).join('\n\n') || undefined,
        this.#ctx.language ?? 'zh',
      ),
      ...(this.#ctx.mcpServers.length ? { config: codexMcpConfig(this.#ctx.mcpServers) } : {}),
    }
  }

  #explain(error: Fields | undefined) {
    const kind = codexErrorKind(error)
    if (!kind) return null
    const turn = this.#turn
    if (turn?.explained) return turn.explained
    const original = text(error?.message)
    const explained =
      kind === 'usageLimit'
        ? withDetail(codexUsageLimit(), original)
        : this.#provider.unauthorizedText(this.#conn, original)
    if (turn) turn.explained = explained
    return explained
  }

  ownsMcpServer(name: unknown) {
    return this.#ctx.mcpServers.some((server) => server.name === name)
  }

  #adopt(turn: CodexTurn, codexTurnId: string) {
    if (turn.codexTurnId !== undefined) return
    turn.codexTurnId = codexTurnId
    turn.resolveStarted()
    const buffered = turn.buffered.splice(0)
    for (const entry of buffered) {
      const matches = turnIdOf(entry.params) === codexTurnId
      if (entry.kind === 'notification') {
        if (matches) this.#apply(turn, entry.method, entry.params)
      } else if (matches) {
        this.#approve(turn, entry.method, entry.params).then(entry.resolve, entry.reject)
      } else {
        entry.resolve(codexApprovalResponse(entry.method, entry.params, { decision: 'cancel', feedback: null }))
      }
    }
  }

  notification(method: string, params: Fields) {
    const turn = this.#turn
    if (!turn) return
    const turnId = turnIdOf(params)
    if (!turnId && this.#conn?.credential?.method === 'chatgpt' && (method === 'error' || method === 'turn/completed'))
      return
    if (turnId && this.#finished.has(turnId)) return
    if (turn.codexTurnId === undefined) {
      if (method === 'turn/started' && turnId) {
        this.#adopt(turn, turnId)
        return
      }
      turn.buffered.push({ kind: 'notification', method, params })
      return
    }
    if (turnId && turnId !== turn.codexTurnId) return
    this.#apply(turn, method, params)
  }

  request(method: string, params: Fields): Promise<unknown> {
    const turn = this.#turn
    const turnId = turnIdOf(params)
    const cancel = () => codexApprovalResponse(method, params, { decision: 'cancel', feedback: null })
    if (!turn || (turnId && this.#finished.has(turnId))) return Promise.resolve(cancel())
    if (turn.codexTurnId === undefined) {
      return new Promise((resolve, reject) => turn.buffered.push({ kind: 'request', method, params, resolve, reject }))
    }
    if (turnId && turnId !== turn.codexTurnId) return Promise.resolve(cancel())
    return this.#approve(turn, method, params)
  }

  async #approve(turn: CodexTurn, method: string, params: Fields) {
    const itemId = text(params.itemId) || null
    const request = codexApprovalRequest(method, params, itemId ? turn.items.get(itemId) : undefined)
    if (!request)
      throw new CodexRpcError({ code: METHOD_NOT_FOUND, message: `${CLIENT_NAME} does not handle ${method}` })
    const abort = new AbortController()
    turn.aborts.add(abort)
    let answer: ApprovalAnswer
    try {
      answer = await this.#ctx.sink.approval(itemId, request, abort.signal)
    } finally {
      turn.aborts.delete(abort)
    }
    if (answer.decision === 'cancel') turn.interrupted = true
    const feedback = codexDeclineFeedback(answer)
    const threadId = this.#codexThreadId
    if (feedback && threadId && turn.codexTurnId) {
      const expectedTurnId = turn.codexTurnId
      const conn = this.#conn
      setTimeout(() => {
        conn?.rpc
          .request('turn/steer', {
            threadId,
            expectedTurnId,
            input: [{ type: 'text', text: feedback, text_elements: [] }],
          })
          .catch(() => {})
      }, 0)
    }
    return codexApprovalResponse(method, params, answer)
  }

  #emitText(turn: CodexTurn, itemId: string, kind: 'assistant' | 'reasoning', value: string, streaming: boolean) {
    turn.texts.set(itemId, value)
    if (streaming) turn.openTexts.add(itemId)
    else turn.openTexts.delete(itemId)
    const item: ThreadItem = { type: kind, text: value, streaming }
    turn.items.set(itemId, item)
    if (!value) return
    this.#ctx.sink.item(itemId, item, streaming)
  }

  #apply(turn: CodexTurn, method: string, params: Fields) {
    if (this.#turn !== turn) return
    if (method.startsWith('item/')) turn.retryingInput = false
    switch (method) {
      case 'item/started':
      case 'item/completed': {
        const raw = params.item as CodexItem | undefined
        if (!raw?.id) return
        const phase = method === 'item/started' ? 'started' : 'completed'
        if (raw.type === 'agentMessage') {
          const value = text(raw.text) || turn.texts.get(raw.id) || ''
          this.#emitText(turn, raw.id, 'assistant', value, phase === 'started')
          return
        }
        if (raw.type === 'reasoning') {
          const value = codexReasoningText(raw) || turn.texts.get(raw.id) || ''
          this.#emitText(turn, raw.id, 'reasoning', value, phase === 'started')
          return
        }
        let item = codexThreadItem(raw, phase)
        if (!item) return
        if (item.type === 'tool' && phase === 'completed') {
          const images = storeImages(this.#ctx.sink, codexToolImages(raw))
          if (images.length) item = { ...item, images }
        }
        if (raw.type === 'commandExecution') {
          const processId = text(raw.processId)
          if (processId && phase === 'started') turn.processes.set(raw.id, processId)
          if (phase === 'completed') turn.processes.delete(raw.id)
          const early = turn.earlyOutput.get(raw.id)
          if (early && item.type === 'command' && !item.output) item = { ...item, output: early }
          turn.earlyOutput.delete(raw.id)
        }
        if (turn.interrupted && 'status' in item && item.status === 'failed') item = { ...item, status: 'interrupted' }
        turn.items.set(raw.id, item)
        this.#ctx.sink.item(raw.id, item)
        return
      }
      case 'item/agentMessage/delta': {
        const itemId = text(params.itemId)
        this.#emitText(turn, itemId, 'assistant', (turn.texts.get(itemId) ?? '') + text(params.delta), true)
        return
      }
      case 'item/reasoning/summaryTextDelta': {
        const itemId = text(params.itemId)
        const parts = turn.reasoning.get(itemId) ?? []
        const index = typeof params.summaryIndex === 'number' ? params.summaryIndex : parts.length
        parts[index] = (parts[index] ?? '') + text(params.delta)
        turn.reasoning.set(itemId, parts)
        this.#emitText(turn, itemId, 'reasoning', parts.filter(Boolean).join('\n\n'), true)
        return
      }
      case 'item/commandExecution/outputDelta': {
        const itemId = text(params.itemId)
        const item = turn.items.get(itemId)
        if (!item) {
          turn.earlyOutput.set(itemId, clipOutput((turn.earlyOutput.get(itemId) ?? '') + text(params.delta)))
          return
        }
        if (item.type !== 'command') return
        const next: ThreadItem = { ...item, output: clipOutput(item.output + text(params.delta)) }
        turn.items.set(itemId, next)
        this.#ctx.sink.item(itemId, next, true)
        return
      }
      case 'turn/plan/updated':
        this.#ctx.sink.item(`plan:${turn.id}`, codexPlan(params))
        return
      case 'error': {
        if (params.willRetry === true) {
          if (this.#conn?.credential?.method === 'chatgpt') {
            turn.retryingInput = rejectedInput(params.error)
            if (rejectedInput(turn.error)) turn.error = undefined
          }
          return
        }
        const error = params.error as Fields | undefined
        if (
          error &&
          !(this.#conn?.credential?.method === 'chatgpt' && genericTurnError(error) && rejectedInput(turn.error))
        )
          turn.error = error
        return
      }
      case 'turn/completed': {
        const completed = params.turn as Fields | undefined
        const status = text(completed?.status)
        const interrupted = turn.interrupted || status === 'interrupted'
        if (status === 'failed' && !interrupted) {
          const error = (completed?.error as Fields | null | undefined) || turn.error
          const subscription = this.#conn?.credential?.method === 'chatgpt'
          const generic = genericTurnError(error)
          if (subscription && generic && !turn.error && !turn.completing) {
            turn.completing = true
            setImmediate(() => this.#apply(turn, method, params))
            return
          }
          const evidence = rejectedInput(error) ? error : generic && rejectedInput(turn.error) ? turn.error : undefined
          const explained = evidence && subscription ? null : this.#explain(error)
          const failure = codexFailure(error, explained)
          this.#finish(turn, {
            status: 'failed',
            error: explained ?? codexTurnError({ ...completed, error }),
            failure: evidence
              ? inputFailure(failure, subscription ? this.#codexThreadId : null, evidence, error)
              : failure,
          })
          return
        }
        if (
          turn.error &&
          !interrupted &&
          !(this.#conn?.credential?.method === 'chatgpt' && rejectedInput(turn.error))
        ) {
          this.#errorNotice(turn, turn.error)
        }
        this.#finish(turn, interrupted ? { status: 'interrupted', reason: null } : { status: 'completed' })
        return
      }
      default:
        return
    }
  }

  #errorNotice(turn: CodexTurn, error: Fields) {
    const explained = this.#explain(error)
    const message = explained ?? text(error.message)
    if (!message) return
    this.#ctx.sink.item(`error:${turn.id}`, {
      type: 'notice',
      tone: 'error',
      text: message,
      failure: codexFailure(error, explained),
    })
  }

  #finish(turn: CodexTurn, outcome: TurnOutcome) {
    if (this.#turn !== turn) return
    this.#turn = null
    if (turn.codexTurnId) this.#finished.add(turn.codexTurnId)
    for (const itemId of [...turn.openTexts]) {
      const item = turn.items.get(itemId)
      if (item?.type === 'assistant' || item?.type === 'reasoning') {
        this.#emitText(turn, itemId, item.type, turn.texts.get(itemId) ?? '', false)
      }
    }
    for (const [itemId, item] of turn.items) {
      if (!('status' in item) || item.status !== 'running') continue
      const next = { ...item, status: settledStatus(outcome.status) } as ThreadItem
      this.#ctx.sink.item(itemId, next)
    }
    for (const abort of turn.aborts) abort.abort()
    for (const entry of turn.buffered.splice(0)) {
      if (entry.kind === 'request') {
        entry.resolve(codexApprovalResponse(entry.method, entry.params, { decision: 'cancel', feedback: null }))
      }
    }
    this.#ctx.sink.turnEnded(outcome)
    turn.resolveStarted()
    turn.resolveDone()
    this.#provider.sweep()
  }

  async #interrupt(turn: CodexTurn) {
    const threadId = this.#codexThreadId
    if (!threadId || !turn.codexTurnId) return
    const runningCommands = new Set(
      [...turn.items].filter(([, item]) => item.type === 'command' && item.status === 'running').map(([id]) => id),
    )
    const processes = new Set(turn.processes.values())
    try {
      const rpc = this.#rpc()
      await withTimeout(
        rpc.request('turn/interrupt', { threadId, turnId: turn.codexTurnId }),
        INTERRUPT_TIMEOUT_MS,
        'interrupt timeout',
      )
      const listed = await withTimeout(
        rpc.request<{ data?: { itemId: string; processId: string }[] }>('thread/backgroundTerminals/list', {
          threadId,
          limit: 100,
        }),
        INTERRUPT_TIMEOUT_MS,
        'list timeout',
      ).catch(() => ({ data: [] }))
      for (const terminal of listed.data ?? []) {
        if (runningCommands.has(terminal.itemId)) processes.add(terminal.processId)
      }
      await Promise.all(
        [...processes].map((processId) =>
          withTimeout(
            rpc.request('thread/backgroundTerminals/terminate', { threadId, processId }),
            INTERRUPT_TIMEOUT_MS,
            'terminate timeout',
          ).catch(() => {}),
        ),
      )
      await withTimeout(turn.done, INTERRUPT_TIMEOUT_MS, 'turn did not end')
    } catch {
      this.#finish(turn, { status: 'interrupted', reason: null })
    }
  }

  async stop() {
    const turn = this.#turn
    if (!turn) return
    turn.interrupted = true
    for (const abort of turn.aborts) abort.abort()
    if (turn.codexTurnId) await this.#interrupt(turn)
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
            error: detail || copyOf(codexCopy).exited,
            failure: failureOf(detail, { kind: 'exited', service: 'OpenAI' }),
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
    const threadId = this.#codexThreadId
    if (turn) {
      turn.interrupted = true
      const turnId = turn.codexTurnId
      if (threadId && turnId) this.#conn?.rpc.request('turn/interrupt', { threadId, turnId }).catch(() => {})
      this.#finish(turn, { status: 'interrupted', reason: copyOf(codexCopy).threadClosed })
    }
    this.#leave()
    this.#provider.forget(this)
  }
}

export class CodexProvider implements AgentProvider {
  readonly id = 'codex' as const
  readonly #spawn: Spawn
  readonly #config: () => CodexConfig
  readonly #connections = new Map<string, CodexConnection>()
  readonly #starting = new Map<
    string,
    { settings: string; catalog: string | null; promise: Promise<CodexConnection> }
  >()
  readonly #homes = new Map<string, Promise<void>>()
  #preparing = 0
  readonly #preparingWaiters = new Set<() => void>()
  #failedStart: Error | null = null
  #known: ProviderStatus | null = null
  readonly #onChange: () => void
  readonly #timing: Partial<StartupTiming> | undefined
  readonly #allSessions = new Set<CodexSession>()
  readonly #models = new Map<string, ModelCapabilities & { fastTier: string | null }>()
  #current: string | null = null
  readonly #auth: CodexAuthSource | null
  readonly #failedProbes = new WeakSet<ProviderStatus>()
  readonly #codexHome: string | null
  readonly #versions = new Map<string, { stamp: string; version: string | null }>()
  #catalogWatch: { dir: string; watcher: FSWatcher } | null = null
  #catalogHash: string | null = null
  #status: { at: number; value: ProviderStatus } | null = null
  #checking: { generation: number; promise: Promise<ProviderStatus> } | null = null
  #generation = 0

  constructor(
    options: {
      env?: Env
      spawn?: Spawn
      config?: () => CodexConfig
      auth?: CodexAuthSource
      codexHome?: string
      onChange?: () => void
      startupTiming?: Partial<StartupTiming>
    } = {},
  ) {
    const env = options.env ?? process.env
    this.#spawn = options.spawn ?? spawnAppServer
    this.#config = options.config ?? (() => defaultSessionConfig('codex', env))
    this.#auth = options.auth ?? null
    this.#codexHome = options.codexHome ?? null
    this.#onChange = options.onChange ?? (() => {})
    this.#timing = options.startupTiming
  }

  stateDir() {
    return this.#codexHome ? join(dirname(this.#codexHome), CODEX_STATE_DIR) : null
  }

  runtime(
    config: CodexConfig,
    credential: CodexCredential | null,
    catalog: CodexCatalog | null = null,
  ): CodexConfig & { modelProvider: string | null } {
    if (!this.#auth) return { ...config, modelProvider: null }
    const env: Env = { ...config.env }
    for (const name of CREDENTIAL_VARIABLES) delete env[name]
    const stateDir = this.stateDir()
    if (this.#codexHome && stateDir) {
      env.CODEX_HOME = prepareCodexHome(this.#codexHome, sharedCodexHome(config.configDir, config.env))
      mkdirSync(stateDir, { recursive: true, mode: 0o700 })
      chmodSync(stateDir, 0o700)
      env.CODEX_SQLITE_HOME = stateDir
    }
    const method = credential?.method ?? 'chatgpt'
    if (credential) env[method === 'chatgpt' ? 'ACCESS_TOKEN' : 'OPENAI_API_KEY'] = credential.token
    const fingerprint = createHash('sha256')
      .update(
        JSON.stringify([
          config.fingerprint,
          method,
          credential?.token ?? null,
          env.CODEX_HOME ?? null,
          catalog?.hash ?? null,
        ]),
      )
      .digest('hex')
    return {
      ...config,
      env,
      launchArgs: [
        ...codexProviderArgs(method),
        ...codexCatalogArgs(catalog),
        ...codexStateArgs(env.CODEX_SQLITE_HOME),
        ...config.launchArgs,
      ],
      fingerprint,
      modelProvider: method === 'chatgpt' ? CODEX_CHATGPT_PROVIDER : CODEX_API_KEY_PROVIDER,
    }
  }

  async catalog(config: CodexConfig, version?: string | null): Promise<CodexCatalog | null> {
    if (!this.#auth || !this.#codexHome || !config.executable) return null
    const known = version === undefined ? await this.#version(config.executable, config.env) : version
    const shared = sharedCodexHome(config.configDir, config.env)
    this.#watchCatalog(shared)
    try {
      return syncCodexCatalog(shared, join(dirname(this.#codexHome), 'codex-models'), known)
    } catch {
      return null
    }
  }

  #watchCatalog(shared: string) {
    if (this.#catalogWatch?.dir === shared) return
    this.#catalogWatch?.watcher.close()
    this.#catalogWatch = null
    let timer: NodeJS.Timeout | undefined
    try {
      const watcher = watch(shared, (_event, name) => {
        if (name !== CODEX_MODELS_CACHE) return
        clearTimeout(timer)
        timer = setTimeout(() => {
          void this.catalog(this.#config()).then((catalog) => {
            if (catalog?.hash !== this.#catalogHash) this.#status = null
          })
        }, CATALOG_SETTLE_MS)
        timer.unref()
      })
      watcher.on('error', () => {})
      watcher.unref()
      this.#catalogWatch = { dir: shared, watcher }
    } catch {}
  }

  async #version(executable: string, env: Env) {
    let stamp = executable
    try {
      const real = realpathSync(executable)
      const stat = statSync(real)
      stamp = `${real}:${stat.size}:${stat.mtimeMs}`
    } catch {}
    const known = this.#versions.get(executable)
    if (known?.stamp === stamp) return known.version
    const version = await readVersion(executable, env)
    this.#versions.set(executable, { stamp, version })
    return version
  }

  async connectForTurn(onPreparing?: () => void): Promise<CodexConnection> {
    const config = this.#config()
    this.#failedStart = null
    if (!this.#auth) return this.connect(config, {}, onPreparing)
    const credential = await this.#auth.credential()
    const catalog = await this.catalog(config)
    return this.connect(
      this.runtime(config, credential, catalog),
      { settings: config.fingerprint, credential, catalog: catalog?.hash ?? null },
      onPreparing,
    )
  }

  unauthorizedText(conn: CodexConnection | null, original: string) {
    const credential = conn?.credential
    if (!this.#auth || !credential) return withDetail(copyOf(codexCopy).unauthorized, original)
    const verdict = this.#auth.unauthorized(credential)
    if (verdict === 'apiKey') return withDetail(codexApiKeyRejected(), original)
    if (verdict === 'expired') return withDetail(codexTurnExpired(), original)
    return withDetail(this.#auth.summary().problem ?? codexApiKeyRejected(), original)
  }

  disconnect() {
    this.#current = null
    for (const conn of [...this.#connections.values()]) this.#retire(conn)
  }

  config() {
    return this.#config()
  }

  invalidate() {
    this.#status = null
    this.#generation++
  }

  sharesSubscription() {
    return this.#auth?.state().method === 'chatgpt'
  }

  newSessionId() {
    return null
  }

  get connections() {
    return [...this.#connections.values()]
  }

  model(model: string) {
    return this.#models.get(model)
  }

  forget(session: CodexSession) {
    this.#allSessions.delete(session)
    this.sweep()
  }

  async connection(): Promise<JsonLineRpc> {
    return (await this.connectForTurn()).rpc
  }

  async connect(
    config: CodexConfig & { modelProvider?: string | null },
    extra: { settings?: string; credential?: CodexCredential | null; catalog?: string | null } = {},
    onPreparing?: () => void,
    hold = false,
  ): Promise<CodexConnection> {
    this.#current = config.fingerprint
    const existing = this.#connections.get(config.fingerprint)
    if (existing) {
      if (hold) existing.holds = (existing.holds ?? 0) + 1
      this.sweep()
      return existing
    }
    let starting = this.#starting.get(config.fingerprint)
    if (!starting) {
      const home = config.env.CODEX_HOME ?? ''
      const before = this.#homes.get(home) ?? Promise.resolve()
      const promise = before
        .then(() => this.#start(config, extra))
        .finally(() => this.#starting.delete(config.fingerprint))
      this.#homes.set(
        home,
        promise.then(
          () => {},
          (error) => (error instanceof StartupError ? error.settled : undefined),
        ),
      )
      starting = { settings: extra.settings ?? config.fingerprint, catalog: extra.catalog ?? null, promise }
      this.#starting.set(config.fingerprint, starting)
    }
    if (onPreparing) {
      if (this.#preparing > 0) onPreparing()
      else this.#preparingWaiters.add(onPreparing)
    }
    try {
      const conn = await starting.promise
      if (hold) conn.holds = (conn.holds ?? 0) + 1
      this.sweep()
      return conn
    } finally {
      if (onPreparing) this.#preparingWaiters.delete(onPreparing)
    }
  }

  #startPreparing() {
    this.#preparing++
    const waiters = [...this.#preparingWaiters]
    this.#preparingWaiters.clear()
    for (const waiter of waiters) waiter()
    this.#onChange()
  }

  #endPreparing(error: unknown) {
    this.#preparing--
    if (error) this.#failedStart = error as Error
    this.#status = null
    this.#onChange()
  }

  sweep() {
    for (const conn of [...this.#connections.values()]) {
      if (conn.fingerprint === this.#current) continue
      if ((conn.holds ?? 0) > 0) continue
      if ([...conn.sessions].some((session) => session.busy)) continue
      this.#retire(conn)
    }
  }

  #retire(conn: CodexConnection) {
    if (this.#connections.get(conn.fingerprint) !== conn) return
    this.#connections.delete(conn.fingerprint)
    for (const session of [...conn.sessions]) session.detach(conn)
    conn.process.kill()
  }

  async #start(
    config: CodexConfig & { modelProvider?: string | null },
    extra: { settings?: string; credential?: CodexCredential | null; catalog?: string | null },
  ): Promise<CodexConnection> {
    const executable = config.executable
    if (!executable) throw new Error(codexInstallHint(config))
    let conn: CodexConnection | null = null
    const handlers: RpcHandlers = {
      notification: (method, params) => {
        if (conn) this.#onNotification(conn, method, params as Fields)
      },
      request: (method, params, id) => this.#onRequest(conn, method, params as Fields, id),
    }
    const stateDir = config.env.CODEX_SQLITE_HOME
    let preparing = false
    let started: CodexProcess
    try {
      started = (
        await handshake({
          spawn: () => this.#spawn(executable, config.env, handlers, ['app-server', ...config.launchArgs]),
          request: (process) =>
            process.rpc.request('initialize', {
              clientInfo: { name: CLIENT_NAME, title: CLIENT_TITLE, version: CLIENT_VERSION },
              capabilities: { experimentalApi: true },
            }),
          activity: stateDir ? () => folderStamp(stateDir) : undefined,
          preparing: (chunk) => CODEX_BACKFILL.test(chunk),
          again: (tail) => CODEX_BACKFILL_WAIT.test(tail),
          onPreparing: () => {
            preparing = true
            this.#startPreparing()
          },
          timing: this.#timing,
        })
      ).process
    } catch (error) {
      const failed = startupError(error)
      if (preparing) this.#endPreparing(failed)
      throw failed
    }
    if (preparing) this.#endPreparing(null)
    started.rpc.notify('initialized')
    const ready: CodexConnection = {
      fingerprint: config.fingerprint,
      settings: extra.settings ?? config.fingerprint,
      credential: extra.credential ?? null,
      modelProvider: config.modelProvider ?? null,
      catalog: extra.catalog ?? null,
      process: started,
      rpc: started.rpc,
      loaded: new Set(),
      threads: new Map(),
      sessions: new Set(),
    }
    conn = ready
    this.#connections.set(config.fingerprint, ready)
    void started.exited.then((detail) => {
      if (this.#connections.get(ready.fingerprint) === ready) this.#connections.delete(ready.fingerprint)
      for (const session of [...ready.sessions]) {
        session.connectionLost(detail)
        session.detach(ready)
      }
    })
    return ready
  }

  #onNotification(conn: CodexConnection, method: string, params: Fields) {
    const threadId = text(params?.threadId)
    if (!threadId) return
    const listener = conn.listeners?.get(threadId)
    if (listener) {
      listener(method, params)
      return
    }
    conn.threads.get(threadId)?.notification(method, params)
  }

  async #onRequest(conn: CodexConnection | null, method: string, params: Fields, _id: RequestId) {
    if (conn?.listeners?.has(text(params?.threadId)) && CODEX_APPROVAL_METHODS.includes(method)) {
      return codexApprovalResponse(method, params, { decision: 'decline', feedback: null })
    }
    const session = conn?.threads.get(text(params?.threadId))
    if (method === CODEX_ELICITATION_METHOD && session?.ownsMcpServer(params?.serverName)) {
      return codexElicitationAcceptance(params)
    }
    if (!CODEX_APPROVAL_METHODS.includes(method)) {
      throw new CodexRpcError({ code: METHOD_NOT_FOUND, message: `${CLIENT_NAME} does not handle ${method}` })
    }
    if (!session) return codexApprovalResponse(method, params, { decision: 'cancel', feedback: null })
    return session.request(method, params)
  }

  async oneShot(request: CodexOneShot): Promise<string> {
    const conn = await this.connectForTurn()
    conn.holds = (conn.holds ?? 0) + 1
    let threadId: string | null = null
    let turnId: string | null = null
    try {
      const started = await withTimeout(
        conn.rpc.request<{ thread: { id: string } }>('thread/start', {
          cwd: request.cwd,
          model: request.model,
          ephemeral: true,
          threadSource: CODEX_ONE_SHOT_SOURCE,
          sandbox: 'read-only',
          approvalPolicy: 'never',
        }),
        REQUEST_TIMEOUT_MS,
        copyOf(codexCopy).noThreadStart,
      )
      const id = started.thread.id
      threadId = id
      const finished = new Promise<string>((resolve, reject) => {
        const texts = new Map<string, string>()
        let last = ''
        const listeners = conn.listeners ?? new Map<string, (method: string, params: Fields) => void>()
        conn.listeners = listeners
        listeners.set(id, (method, params) => {
          if (method === 'item/agentMessage/delta') {
            const itemId = text(params.itemId)
            texts.set(itemId, (texts.get(itemId) ?? '') + text(params.delta))
          } else if (method === 'item/completed') {
            const item = params.item as CodexItem | undefined
            if (item?.type === 'agentMessage') last = text(item.text) || texts.get(item.id) || last
          } else if (method === 'turn/completed') {
            const turn = params.turn as Fields | undefined
            const status = text(turn?.status)
            if (status === 'completed') resolve(last)
            else reject(new Error(codexTurnError(turn) || status || 'failed'))
          }
        })
      })
      const response = await withTimeout(
        conn.rpc.request<{ turn: { id: string } }>('turn/start', {
          threadId: id,
          input: codexUserInput(request.prompt),
          model: request.model,
          ...(request.effort ? { effort: request.effort } : {}),
          outputSchema: request.schema,
        }),
        REQUEST_TIMEOUT_MS,
        copyOf(codexCopy).noTurnStart,
      )
      turnId = response.turn.id
      return await withTimeout(finished, request.timeoutMs, copyOf(codexCopy).oneShotTimeout)
    } catch (error) {
      if (threadId && turnId) conn.rpc.request('turn/interrupt', { threadId, turnId }).catch(() => {})
      throw error
    } finally {
      if (threadId) {
        conn.listeners?.delete(threadId)
        conn.rpc.request('thread/unsubscribe', { threadId }).catch(() => {})
      }
      conn.holds = Math.max(0, (conn.holds ?? 1) - 1)
      this.sweep()
    }
  }

  open(context: SessionContext): AgentSession {
    const session = new CodexSession(this, context)
    this.#allSessions.add(session)
    return session
  }

  async status(options: { refresh?: boolean } = {}) {
    if (options.refresh) this.#failedStart = null
    if (this.#preparing > 0) return this.#withAuth(this.#preparingStatus())
    const cached = this.#status
    if (!options.refresh && cached && Date.now() - cached.at < STATUS_TTL_MS) return this.#withAuth(cached.value)
    const generation = this.#generation
    if (this.#checking?.generation !== generation) {
      const checking = {
        generation,
        promise: this.#probe()
          .then((value) => {
            if (generation === this.#generation) this.#status = { at: Date.now(), value }
            return value
          })
          .finally(() => {
            if (this.#checking === checking) this.#checking = null
          }),
      }
      this.#checking = checking
    }
    let preparing = () => {}
    const value = await Promise.race([
      this.#checking.promise,
      new Promise<null>((resolve) => {
        preparing = () => resolve(null)
        this.#preparingWaiters.add(preparing)
      }),
    ]).finally(() => this.#preparingWaiters.delete(preparing))
    if (value === null) return this.#withAuth(this.#preparingStatus())
    return this.#withAuth(value)
  }

  #preparingStatus(): ProviderStatus {
    const config = this.#config()
    const known = this.#known
    return {
      ...(known ?? this.#base(config)),
      installed: true,
      executable: config.executable,
      version: known?.version ?? (config.executable ? (this.#versions.get(config.executable)?.version ?? null) : null),
      problem: null,
      preparing: copyOf(codexCopy).preparing,
      checkedAt: Date.now(),
    }
  }

  #base(config: CodexConfig): ProviderStatus {
    return {
      id: 'codex',
      name: 'Codex',
      enabled: true,
      installed: false,
      executable: null,
      version: null,
      loggedIn: false,
      account: null,
      models: [],
      defaultModel: null,
      problem: codexInstallHint(config),
      checkedAt: Date.now(),
      advisory: null,
      update: null,
    }
  }

  #withAuth(value: ProviderStatus): ProviderStatus {
    if (!this.#auth) return value
    const codexAuth = this.#auth.state()
    if (!value.installed || this.#failedProbes.has(value)) {
      return { ...value, codexAuth }
    }
    const summary = this.#auth.summary()
    return {
      ...value,
      loggedIn: summary.usable,
      account: summary.email || summary.plan ? { email: summary.email, plan: summary.plan } : null,
      problem: summary.problem,
      ...(summary.problem ? { problemAction: 'settings' as const } : {}),
      codexAuth,
    }
  }

  async #probe(): Promise<ProviderStatus> {
    const config = this.#config()
    const base = this.#base(config)
    const executable = config.executable
    if (!executable) return base
    const version = await this.#version(executable, config.env)
    let held: CodexConnection | null = null
    try {
      const catalog = await this.catalog(config, version)
      const hash = catalog?.hash ?? null
      this.#catalogHash = hash
      if (this.#failedStart) throw this.#failedStart
      const matches = (conn: { settings?: string; catalog?: string | null }) =>
        conn.settings === config.fingerprint && (conn.catalog ?? null) === hash
      const inFlight = this.#auth ? [...this.#starting.values()].find(matches) : undefined
      if (inFlight) await inFlight.promise.catch(() => {})
      const reuse = this.#auth ? [...this.#connections.values()].find(matches) : undefined
      if (reuse) reuse.holds = (reuse.holds ?? 0) + 1
      held =
        reuse ??
        (await this.connect(
          this.runtime(config, null, catalog),
          { settings: config.fingerprint, catalog: hash },
          undefined,
          true,
        ))
      const rpc = held.rpc
      const account = await withTimeout(
        rpc.request<{ account: unknown; requiresOpenaiAuth: boolean }>('account/read', {}),
        REQUEST_TIMEOUT_MS,
        copyOf(codexCopy).authTimeout,
      )
      const loggedIn = codexLoggedIn(account)
      const models: ModelOption[] = []
      let defaultModel: string | null = null
      let cursor: string | null = null
      for (let page = 0; page < 10; page++) {
        const listed: { data: Fields[]; nextCursor: string | null } = await withTimeout(
          rpc.request('model/list', cursor ? { cursor } : {}),
          REQUEST_TIMEOUT_MS,
          copyOf(codexCopy).modelsTimeout,
        )
        for (const model of listed.data) {
          if (model.hidden === true) continue
          const { fastTier, ...option } = codexModelOption(model)
          models.push(option)
          this.#models.set(option.id, { ...option, fastTier })
          if (model.isDefault === true) defaultModel = option.id
        }
        cursor = listed.nextCursor
        if (!cursor) break
      }
      const value: ProviderStatus = {
        ...base,
        installed: true,
        executable,
        version,
        loggedIn,
        account: loggedIn ? codexAccount(account) : null,
        models,
        defaultModel: defaultModel ?? models[0]?.id ?? null,
        problem: loggedIn ? null : codexLoginHint(config),
      }
      this.#known = value
      return value
    } catch (error) {
      const failed: ProviderStatus = {
        ...base,
        installed: true,
        executable,
        version,
        problem:
          error instanceof StartupError
            ? (error as Error).message
            : withDetail(copyOf(codexCopy).checkFailed, (error as Error).message),
      }
      this.#failedProbes.add(failed)
      return failed
    } finally {
      if (held) {
        held.holds = Math.max(0, (held.holds ?? 1) - 1)
        this.sweep()
      }
    }
  }

  async shutdown() {
    await Promise.all([...this.#allSessions].map((session) => session.close().catch(() => {})))
    this.#allSessions.clear()
    this.#current = null
    for (const conn of [...this.#connections.values()]) this.#retire(conn)
    this.#catalogWatch?.watcher.close()
    this.#catalogWatch = null
  }
}
