import { randomUUID } from 'node:crypto'
import {
  type AccountInfo,
  type PermissionMode as ClaudePermissionMode,
  type EffortLevel,
  type Options,
  type Query,
  query,
  type SDKMessage,
  type SDKResultMessage,
  type SDKUserMessage,
  type SpawnedProcess,
  type SpawnOptions,
} from '@anthropic-ai/claude-agent-sdk'
import { bothOf, copyOf, type LocalizedText, localized, withDetail } from '@dfs/contracts'
import { isWindows, killChildTree, spawnCommand } from '@dfs/contracts/process'
import {
  type AgentFailure,
  DEFAULT_MODEL_TRAITS,
  type FailureKind,
  type ModelOption,
  type ModelTraits,
  type PermissionMode,
  type ProviderAccount,
  type ProviderStatus,
} from '../../shared/api.ts'
import { CLAUDE_AUTH_LABELS, type ClaudeAuthMode } from '../../shared/claude-auth.ts'
import { CLAUDE_SUBSCRIPTION } from '../../shared/edition.ts'
import { fitTraits, type ModelCapabilities } from '../../shared/model-traits.ts'
import { claudeCopy } from '../copy/agents/claude.ts'
import { personalCopy } from '../copy/personal.ts'
import { type Deferred, deferred } from '../deferred.ts'
import type { AgentMcpServer } from '../plugins/agent-tools.ts'
import { ClaudeTurnMapper, claudeApprovalRequest, claudePermissionResult, isMcpToolOf } from './claude-mapping.ts'
import { claudeModelOption } from './claude-models.ts'
import { parseCliArgs } from './cli-args.ts'
import { CLIENT_NAME, CLIENT_VERSION, readVersion, withTimeout } from './env.ts'
import { failureOf } from './failure.ts'
import { locateEditIn } from './locate-edit.ts'
import { CLAUDE_MODE_FALLBACKS, CLAUDE_MODE_NAMES, CLAUDE_PERMISSION_MODES } from './modes.ts'
import { type ClaudeAuth, type ClaudeConfig, DEFAULT_CLAUDE_AUTH, defaultSessionConfig } from './session-config.ts'
import type {
  AgentImage,
  AgentProvider,
  AgentSession,
  SessionContext,
  SteerOutcome,
  SteerRequest,
  TurnOutcome,
  TurnRequest,
} from './types.ts'

type Env = Record<string, string | undefined>
type QueryFn = typeof query

const STATUS_TTL_MS = 60_000
const INTERRUPT_TIMEOUT_MS = 10_000
const PROBE_TIMEOUT_MS = 25_000
const ADOPT_BUFFER_LIMIT = 5000

export const CLAUDE_INSTALL_COMMAND = 'npm install -g @anthropic-ai/claude-code'
export const CLAUDE_REOPEN_NOTICE = (): string => copyOf(claudeCopy).settingsChanged
export const claudeReleaseAuthHint = (): string => copyOf(claudeCopy).releaseNeedsKey

export function claudeInstallHint(config: Pick<ClaudeConfig, 'command' | 'auth'>) {
  if (config.command !== 'claude') {
    return copyOf(claudeCopy).badCommand(config.command)
  }
  if (CLAUDE_SUBSCRIPTION && config.auth.mode === 'login') {
    return copyOf(personalCopy).notInstalledLogin(CLAUDE_INSTALL_COMMAND)
  }
  return copyOf(claudeCopy).notInstalled(CLAUDE_INSTALL_COMMAND)
}

export function claudeLoginHint(config: Pick<ClaudeConfig, 'configDir' | 'auth'>) {
  if (CLAUDE_SUBSCRIPTION && config.auth.mode === 'login') {
    if (!config.configDir) return copyOf(personalCopy).signedOut
    return copyOf(personalCopy).signedOutDir(config.configDir, config.configDir)
  }
  return copyOf(claudeCopy).authUnusable(localized(CLAUDE_AUTH_LABELS[config.auth.mode]))
}

export function claudeAuthProblem(auth: ClaudeAuth) {
  if (auth.mode === 'login' || !auth.missing.length) return null
  if (!CLAUDE_SUBSCRIPTION && auth.mode === 'apiKey') return claudeReleaseAuthHint()
  return copyOf(claudeCopy).authMissing(
    localized(localized(CLAUDE_AUTH_LABELS[auth.mode])),
    auth.missing.join(copyOf(claudeCopy).listSeparator),
  )
}

function claudeHasKey(account: AccountInfo) {
  return (
    (account.apiProvider ?? 'firstParty') === 'firstParty' &&
    Boolean(account.apiKeySource) &&
    account.apiKeySource !== 'none'
  )
}

function claudeAuthSource(account: AccountInfo) {
  const provider = account.apiProvider ?? 'firstParty'
  if (provider !== 'firstParty') return localized(THIRD_PARTY_API_NAMES[provider] ?? provider)
  return claudeHasKey(account) ? copyOf(claudeCopy).apiKey(account.apiKeySource) : copyOf(claudeCopy).noApiKey
}

export function claudeAuthMismatch(auth: ClaudeAuth, account: AccountInfo | undefined) {
  const thirdParty = (account?.apiProvider ?? 'firstParty') !== 'firstParty'
  if (!CLAUDE_SUBSCRIPTION && account && !thirdParty && !claudeHasKey(account)) return claudeReleaseAuthHint()
  const reported = account ? claudeAuthSource(account) : copyOf(claudeCopy).noAccountInfo
  return copyOf(claudeCopy).authMismatch(localized(CLAUDE_AUTH_LABELS[auth.mode]), reported)
}

const CLAUDE_OWNED_FLAGS = new Set([
  'permission-mode',
  'dangerously-skip-permissions',
  'allow-dangerously-skip-permissions',
  'settings',
  'model',
  'resume',
  'continue',
  'session-id',
  'mcp-config',
  'strict-mcp-config',
  'output-format',
  'input-format',
  'print',
  'add-dir',
])

export function withReadDirs(
  options: Pick<Options, 'extraArgs' | 'additionalDirectories'>,
  readDirs: readonly string[],
): Pick<Options, 'extraArgs' | 'additionalDirectories'> {
  if (!readDirs.length) return options
  return { ...options, additionalDirectories: [...(options.additionalDirectories ?? []), ...readDirs] }
}

export function claudeLaunchOptions(
  launchArgs: readonly string[],
): Pick<Options, 'extraArgs' | 'additionalDirectories'> {
  const parsed = parseCliArgs(launchArgs)
  const extraArgs = Object.fromEntries(Object.entries(parsed.flags).filter(([name]) => !CLAUDE_OWNED_FLAGS.has(name)))
  const directories = parsed.repeated['add-dir'] ?? []
  return {
    ...(Object.keys(extraArgs).length ? { extraArgs } : {}),
    ...(directories.length ? { additionalDirectories: directories } : {}),
  }
}

const THIRD_PARTY_API_NAMES: Record<string, LocalizedText> = {
  bedrock: 'Amazon Bedrock',
  vertex: 'Google Vertex AI',
  foundry: 'Microsoft Foundry',
  anthropicAws: 'Anthropic on AWS',
  anthropicGoogleCloud: 'Anthropic on Google Cloud',
  mantle: 'Mantle',
  gateway: bothOf(claudeCopy, 'gateway'),
}

export function claudeAccount(account: AccountInfo | undefined): ProviderAccount | null {
  if (!account) return null
  const thirdParty = account.apiProvider && account.apiProvider !== 'firstParty'
  if (thirdParty) {
    return {
      email: null,
      plan: localized(THIRD_PARTY_API_NAMES[account.apiProvider as string] ?? String(account.apiProvider)),
    }
  }
  if (account.apiKeySource && account.apiKeySource !== 'none') return { email: null, plan: 'API key' }
  if (CLAUDE_SUBSCRIPTION) {
    const plan = account.subscriptionType || null
    const email = account.email?.trim() || null
    return email || plan ? { email, plan } : null
  }
  return null
}

export const CLAUDE_MCP_TOOL_TIMEOUT_MS = 15 * 60 * 1000

export function claudeMcpOptions(servers: readonly AgentMcpServer[]): Pick<Options, 'mcpServers' | 'allowedTools'> {
  if (!servers.length) return {}
  return {
    mcpServers: Object.fromEntries(
      servers.map((server) => [
        server.name,
        {
          type: 'http' as const,
          url: server.url,
          headers: server.headers,
          timeout: CLAUDE_MCP_TOOL_TIMEOUT_MS,
          alwaysLoad: true,
        },
      ]),
    ),
    allowedTools: servers.map((server) => `mcp__${server.name}__*`),
  }
}

export function claudeQueryMessages(opened: Query): AsyncIterable<SDKMessage> {
  return { [Symbol.asyncIterator]: () => opened }
}

const CLAUDE_EFFORT_LEVELS: readonly string[] = ['low', 'medium', 'high', 'xhigh', 'max']

export function claudeEffort(effort: string | null): EffortLevel | null {
  return effort && CLAUDE_EFFORT_LEVELS.includes(effort) ? (effort as EffortLevel) : null
}

export function claudeTraitOptions(traits: ModelTraits): Pick<Options, 'effort'> & { settings: Record<string, true> } {
  const effort = claudeEffort(traits.effort)
  return {
    ...(effort ? { effort } : {}),
    settings: {
      ...(traits.fast ? { fastMode: true } : {}),
      ...(traits.ultracode ? { ultracode: true } : {}),
    },
  }
}

export function claudeTraitFlags(traits: ModelTraits) {
  return {
    effortLevel: claudeEffort(traits.effort),
    fastMode: traits.fast ? true : null,
    ultracode: traits.ultracode ? true : null,
  }
}

function sameTraits(a: ModelTraits | null, b: ModelTraits) {
  return a !== null && a.effort === b.effort && a.fast === b.fast && a.ultracode === b.ultracode
}

export function claudeUsesConfiguredAuth(account: AccountInfo, mode: Exclude<ClaudeAuthMode, 'login'>) {
  if (mode === 'apiKey') {
    return (account.apiProvider ?? 'firstParty') === 'firstParty' && account.apiKeySource === 'ANTHROPIC_API_KEY'
  }
  return account.apiProvider === mode
}

export function claudeAuthenticated(account: AccountInfo | undefined, mode: ClaudeAuthMode = DEFAULT_CLAUDE_AUTH.mode) {
  if (!account) return false
  if (mode !== 'login') return claudeUsesConfiguredAuth(account, mode)
  if (!CLAUDE_SUBSCRIPTION) return false
  if (account.apiProvider !== undefined && account.apiProvider !== 'firstParty') return true
  if (account.tokenSource !== undefined && account.tokenSource !== 'none') return true
  const hasApiKey = account.apiKeySource !== undefined && account.apiKeySource !== 'none'
  return Boolean(hasApiKey || account.email || account.subscriptionType)
}

export function claudeEchoedUuids(message: SDKMessage): string[] {
  const fields = message as { user_message_uuids?: unknown; user_message_uuid?: unknown }
  if (Array.isArray(fields.user_message_uuids)) {
    return fields.user_message_uuids.filter((uuid): uuid is string => typeof uuid === 'string')
  }
  return typeof fields.user_message_uuid === 'string' ? [fields.user_message_uuid] : []
}

export function claudeCommandLifecycle(message: unknown): { uuid: string; state: string } | null {
  const fields = message as { type?: unknown; command_uuid?: unknown; state?: unknown } | null
  if (fields?.type !== 'command_lifecycle') return null
  if (typeof fields.command_uuid !== 'string' || typeof fields.state !== 'string') return null
  return { uuid: fields.command_uuid, state: fields.state }
}

export function claudeResultBelongsToTurn(message: SDKResultMessage, promptUuid: string) {
  const uuids = claudeEchoedUuids(message)
  return uuids.length === 0 || uuids.includes(promptUuid)
}

export function claudeUserContent(
  text: string,
  images: readonly AgentImage[] = [],
): SDKUserMessage['message']['content'] {
  if (!images.length) return text
  return [
    { type: 'text', text },
    ...images.map((image) => ({
      type: 'image' as const,
      source: {
        type: 'base64' as const,
        media_type: image.mimeType as 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif',
        data: image.data,
      },
    })),
  ]
}

const CLAUDE_KINDS: Record<string, FailureKind> = {
  authentication_failed: 'auth',
  oauth_org_not_allowed: 'auth',
  account_on_hold: 'auth',
  verification_required: 'auth',
  cloud_credential_error: 'auth',
  billing_error: 'usage',
  rate_limit: 'rateLimit',
  overloaded: 'server',
  server_error: 'server',
  invalid_request: 'badRequest',
  model_not_found: 'badRequest',
}

export function claudeFailure(raw: string, status: number | null, assistantError: string | null = null): AgentFailure {
  return failureOf(raw, {
    kind: (assistantError && CLAUDE_KINDS[assistantError]) || null,
    service: 'Anthropic',
    status,
  })
}

export function claudeTurnOutcome(
  message: SDKResultMessage,
  interrupted: boolean,
  assistantError: string | null = null,
): TurnOutcome {
  if (interrupted) return { status: 'interrupted', reason: null }
  if (message.subtype === 'success' && !message.is_error) return { status: 'completed' }
  const errors = message.subtype === 'success' ? [message.result] : message.errors
  const error = errors.filter(Boolean).join('\n') || copyOf(claudeCopy).turnFailed(message.subtype)
  const status = 'api_error_status' in message ? (message.api_error_status ?? null) : null
  return { status: 'failed', error, failure: claudeFailure(error, status, assistantError) }
}

class PromptQueue implements AsyncIterable<SDKUserMessage> {
  readonly #items: SDKUserMessage[] = []
  readonly #waiters: ((result: IteratorResult<SDKUserMessage>) => void)[] = []
  #closed = false

  push(item: SDKUserMessage) {
    const waiter = this.#waiters.shift()
    if (waiter) waiter({ value: item, done: false })
    else this.#items.push(item)
  }

  close() {
    this.#closed = true
    for (const waiter of this.#waiters.splice(0)) waiter({ value: undefined, done: true })
  }

  [Symbol.asyncIterator](): AsyncIterator<SDKUserMessage> {
    return {
      next: () => {
        const item = this.#items.shift()
        if (item) return Promise.resolve({ value: item, done: false })
        if (this.#closed) return Promise.resolve({ value: undefined, done: true })
        return new Promise((resolve) => this.#waiters.push(resolve))
      },
      return: () => {
        this.close()
        return Promise.resolve({ value: undefined, done: true })
      },
    }
  }
}

async function* idlePrompt(signal: AbortSignal): AsyncGenerator<SDKUserMessage> {
  await new Promise<void>((resolve) => {
    if (signal.aborted) resolve()
    else signal.addEventListener('abort', () => resolve(), { once: true })
  })
}

interface PendingSteer {
  steerId: string
  uuid: string
  resolve: (outcome: SteerOutcome) => void
}

interface ActiveTurn {
  expectSuggestion: boolean
  id: string
  promptUuid: string
  mapper: ClaudeTurnMapper
  interrupted: boolean
  assistantError: string | null
  steers: Map<string, PendingSteer>
  done: Promise<void>
  resolveDone: () => void
}

interface QueuedSteer {
  steerId: string
  uuid: string
  buffered: SDKMessage[]
}

class ClaudeSession implements AgentSession {
  readonly #provider: ClaudeProvider
  readonly #ctx: SessionContext
  #query: Query | null = null
  #prompts: PromptQueue | null = null
  #turn: ActiveTurn | null = null
  #queuedSteer: QueuedSteer | null = null
  #resume: boolean
  #suggestions = false
  #suggestion: { turnId: string; sessionId: string; result: Deferred<string | null>; received: boolean } | null = null
  #model: string
  #mode: PermissionMode
  #traits: ModelTraits = DEFAULT_MODEL_TRAITS
  #appliedModel: string | null = null
  #appliedTraits: ModelTraits | null = null
  #appliedMode: ClaudePermissionMode | null = null
  #requestedMode: ClaudePermissionMode | null = null
  #openedFingerprint: string | null = null
  #appliedAutoCompact: number | null = null
  #stderr: string[] = []

  constructor(provider: ClaudeProvider, ctx: SessionContext) {
    this.#provider = provider
    this.#ctx = ctx
    this.#resume = ctx.resume
    this.#model = ctx.model
    this.#mode = ctx.permissionMode
  }

  #notice(text: string, tone: 'info' | 'warning' | 'error' = 'warning') {
    this.#ctx.sink.item(`notice:${randomUUID()}`, { type: 'notice', tone, text })
  }

  async startTurn(request: TurnRequest) {
    if (this.#turn) throw new Error(copyOf(claudeCopy).turnRunning)
    const config = this.#provider.config()
    if (!config.executable) throw new Error(claudeInstallHint(config))
    const authProblem = claudeAuthProblem(config.auth)
    if (authProblem) throw new Error(authProblem)
    this.#model = request.model
    this.#mode = request.permissionMode
    const capabilities = this.#provider.capabilities(request.model)
    const requested = request.traits ?? DEFAULT_MODEL_TRAITS
    this.#traits = capabilities ? fitTraits(capabilities, requested) : requested
    let resolveDone = () => {}
    const done = new Promise<void>((resolve) => {
      resolveDone = resolve
    })
    const queued = this.#queuedSteer
    this.#queuedSteer = null
    const adopted = queued && this.#query && request.steerId === queued.steerId ? queued : null
    const suggestions = this.#resume && request.promptSuggestions === true
    if (
      !adopted &&
      this.#query &&
      (this.#suggestions !== suggestions || (this.#suggestions && !this.#suggestion?.received))
    )
      this.#detachQuery()
    this.#clearSuggestion()
    const turn: ActiveTurn = {
      expectSuggestion: suggestions && !adopted,
      id: request.turnId,
      promptUuid: adopted ? adopted.uuid : randomUUID(),
      mapper: new ClaudeTurnMapper(this.#ctx.sink, request.turnId),
      interrupted: false,
      assistantError: null,
      steers: new Map(),
      done,
      resolveDone,
    }
    this.#turn = turn
    try {
      if (!adopted && this.#query && this.#openedFingerprint !== config.fingerprint) {
        this.#detachQuery()
        this.#notice(CLAUDE_REOPEN_NOTICE(), 'info')
      }
      if (!this.#query || !this.#prompts) {
        const resumed = this.#resume
        this.#suggestions = suggestions
        this.#open(config)
        if (!CLAUDE_SUBSCRIPTION) await this.#confirmAuth(config, resumed)
      } else await this.#applySettings(config)
      if (!adopted) request.beforeSend?.()
    } catch (error) {
      this.#turn = null
      throw error
    }
    if (adopted) {
      for (const message of adopted.buffered) this.#handle(message)
      return
    }
    this.#prompts?.push({
      type: 'user',
      message: { role: 'user', content: claudeUserContent(request.text, request.images) },
      parent_tool_use_id: null,
      uuid: turn.promptUuid as SDKUserMessage['uuid'],
    })
  }

  async steer(request: SteerRequest): Promise<SteerOutcome> {
    const turn = this.#turn
    const prompts = this.#prompts
    if (!turn || !prompts || this.#queuedSteer) return 'missed'
    request.beforeSend?.()
    const uuid = randomUUID()
    return new Promise<SteerOutcome>((resolve) => {
      turn.steers.set(uuid, { steerId: request.steerId, uuid, resolve })
      prompts.push({
        type: 'user',
        message: { role: 'user', content: claudeUserContent(request.text, request.images) },
        parent_tool_use_id: null,
        uuid: uuid as SDKUserMessage['uuid'],
        priority: 'next',
      })
    })
  }

  #steersEchoed(turn: ActiveTurn, uuids: readonly string[]) {
    for (const uuid of uuids) {
      const steer = turn.steers.get(uuid)
      if (!steer) continue
      turn.steers.delete(uuid)
      steer.resolve('delivered')
    }
  }

  #detachQuery() {
    this.#clearSuggestion()
    const opened = this.#query
    this.#query = null
    this.#queuedSteer = null
    this.#prompts?.close()
    this.#prompts = null
    opened?.close()
  }

  #open(config: ClaudeConfig) {
    const executable = config.executable as string
    const sessionId = this.#ctx.providerSessionId ?? randomUUID()
    if (!this.#ctx.providerSessionId) this.#ctx.sink.providerSession(sessionId)
    const requested = CLAUDE_PERMISSION_MODES[this.#mode]
    const traits = claudeTraitOptions(this.#traits)
    const options: Options = {
      cwd: this.#ctx.cwd,
      model: this.#model,
      ...(traits.effort ? { effort: traits.effort } : {}),
      permissionMode: requested,
      allowDangerouslySkipPermissions: true,
      pathToClaudeCodeExecutable: executable,
      ...(isWindows() ? { spawnClaudeCodeProcess: spawnClaudeOnWindows } : {}),
      settingSources: ['user', 'project', 'local'],
      settings: {
        showThinkingSummaries: true,
        ...(config.autoCompactWindow ? { autoCompactWindow: config.autoCompactWindow } : {}),
        ...traits.settings,
      },
      promptSuggestions: this.#suggestions,
      includePartialMessages: true,
      systemPrompt: {
        type: 'preset',
        preset: 'claude_code',
        ...(this.#ctx.instructions ? { append: this.#ctx.instructions } : {}),
      },
      ...(this.#ctx.skills ? { plugins: [{ type: 'local' as const, path: this.#ctx.skills.pluginDir }] } : {}),
      ...withReadDirs(claudeLaunchOptions(config.launchArgs), this.#ctx.readDirs ?? []),
      ...claudeMcpOptions(this.#ctx.mcpServers),
      canUseTool: (toolName, input, options) => this.#canUseTool(toolName, input, options),
      env: { ...config.env, CLAUDE_AGENT_SDK_CLIENT_APP: `${CLIENT_NAME}/${CLIENT_VERSION}` },
      stderr: (data) => {
        this.#stderr.push(data)
        if (this.#stderr.length > 40) this.#stderr.splice(0, this.#stderr.length - 40)
      },
      ...(this.#resume ? { resume: sessionId } : { sessionId }),
    }
    const prompts = new PromptQueue()
    const opened = this.#provider.runQuery({ prompt: prompts, options })
    this.#query = opened
    this.#prompts = prompts
    this.#resume = true
    this.#openedFingerprint = config.fingerprint
    this.#appliedAutoCompact = config.autoCompactWindow
    this.#appliedModel = this.#model
    this.#appliedTraits = this.#traits
    this.#appliedMode = requested
    this.#requestedMode = requested
    void this.#pump(opened)
  }

  async #confirmAuth(config: ClaudeConfig, resumed: boolean) {
    const opened = this.#query
    if (!opened) return
    let account: AccountInfo | undefined
    try {
      account = (await withTimeout(opened.initializationResult(), PROBE_TIMEOUT_MS, copyOf(claudeCopy).authModeTimeout))
        .account
    } catch (error) {
      this.#detachQuery()
      this.#resume = resumed
      throw error
    }
    if (claudeAuthenticated(account, config.auth.mode)) return
    this.#detachQuery()
    this.#resume = resumed
    throw new Error(claudeAuthMismatch(config.auth, account))
  }

  async #pump(opened: Query) {
    let failure: unknown = null
    try {
      for await (const message of claudeQueryMessages(opened)) {
        if (this.#query !== opened) break
        this.#handle(message)
      }
    } catch (error) {
      failure = error
    }
    if (this.#query === opened) this.#queryEnded(failure)
  }

  invalidatePrediction() {
    if (this.#turn) this.#turn.expectSuggestion = false
    this.#clearSuggestion()
  }

  #clearSuggestion() {
    const pending = this.#suggestion
    if (!pending) return
    this.#suggestion = null
    pending.result.resolve(null)
    this.#ctx.sink.predictionInvalidated?.(pending.turnId)
  }

  predictionCurrent(turnId: string) {
    if (this.#suggestion?.turnId !== turnId || !this.#query) return false
    try {
      return this.#openedFingerprint === this.#provider.config().fingerprint
    } catch {
      return false
    }
  }

  async predict(turnId: string) {
    const pending = this.#suggestion
    if (!pending || !this.predictionCurrent(turnId)) return null
    const text = await pending.result.promise
    return this.predictionCurrent(turnId) ? text : null
  }

  #handle(message: SDKMessage) {
    if (message.type === 'prompt_suggestion') {
      const pending = this.#suggestion
      if (!this.#turn && pending && pending.sessionId === message.session_id && !pending.received) {
        pending.received = true
        pending.result.resolve(message.suggestion)
      }
      return
    }
    const turn = this.#turn
    if (!turn && this.#queuedSteer) {
      if (this.#queuedSteer.buffered.length < ADOPT_BUFFER_LIMIT) this.#queuedSteer.buffered.push(message)
      return
    }
    const lifecycle = claudeCommandLifecycle(message)
    if (lifecycle) {
      if (turn && lifecycle.state === 'started') this.#steersEchoed(turn, [lifecycle.uuid])
      return
    }
    if (message.type === 'system' && message.subtype === 'init') {
      this.#checkInitMode(message.permissionMode)
      return
    }
    if (!turn) return
    if (turn.steers.size) this.#steersEchoed(turn, claudeEchoedUuids(message))
    if (message.type === 'result') {
      if (!claudeResultBelongsToTurn(message, turn.promptUuid)) return
      const outcome = claudeTurnOutcome(message, turn.interrupted, turn.assistantError)
      if (turn.expectSuggestion && outcome.status === 'completed' && !turn.steers.size && !turn.assistantError)
        this.#suggestion = { turnId: turn.id, sessionId: message.session_id, result: deferred(), received: false }
      this.#finishTurn(turn, outcome)
      return
    }
    if (message.type === 'assistant' && !message.parent_tool_use_id && message.error)
      turn.assistantError = message.error
    if (message.type === 'assistant' && !message.parent_tool_use_id && message.error === 'authentication_failed') {
      this.#notice(claudeLoginHint(this.#provider.config()), 'error')
    }
    turn.mapper.handle(message)
  }

  #checkInitMode(actual: ClaudePermissionMode) {
    const requested = this.#requestedMode
    if (!requested || actual === requested) return
    this.#appliedMode = actual
    this.#requestedMode = actual
    this.#notice(
      copyOf(claudeCopy).modeDowngraded(
        localized(CLAUDE_MODE_NAMES[requested] ?? requested),
        localized(CLAUDE_MODE_NAMES[actual] ?? actual),
      ),
    )
  }

  #finishTurn(turn: ActiveTurn, outcome: TurnOutcome) {
    if (this.#turn !== turn) return
    this.#turn = null
    const missed = [...turn.steers.values()]
    turn.steers.clear()
    const queued = missed[0]
    if (queued && this.#query) this.#queuedSteer = { steerId: queued.steerId, uuid: queued.uuid, buffered: [] }
    turn.mapper.finish(outcome.status)
    this.#ctx.sink.turnEnded(outcome, turn.id)
    turn.resolveDone()
    for (const steer of missed) steer.resolve('missed')
  }

  #queryEnded(failure: unknown) {
    this.#clearSuggestion()
    this.#query = null
    this.#queuedSteer = null
    this.#prompts?.close()
    this.#prompts = null
    const turn = this.#turn
    if (!turn) return
    if (turn.interrupted) return this.#finishTurn(turn, { status: 'interrupted', reason: null })
    const detail =
      failure instanceof Error ? failure.message : this.#stderr.join('').trim().split('\n').slice(-5).join('\n')
    this.#finishTurn(turn, {
      status: 'failed',
      error: detail || copyOf(claudeCopy).exited,
      failure: failureOf(detail, { kind: 'exited', service: 'Anthropic' }),
    })
  }

  async #canUseTool(
    toolName: string,
    input: Record<string, unknown>,
    options: { signal: AbortSignal; toolUseID: string; title?: string; decisionReason?: string },
  ) {
    const turn = this.#turn
    if (!turn) return { behavior: 'deny' as const, message: 'No active turn.', toolUseID: options.toolUseID }
    turn.mapper.ensureTool(options.toolUseID, toolName, input)
    if (
      isMcpToolOf(
        toolName,
        this.#ctx.mcpServers.map((server) => server.name),
      )
    ) {
      return { behavior: 'allow' as const, updatedInput: input, toolUseID: options.toolUseID }
    }
    const request = claudeApprovalRequest(toolName, input, { ...options, locate: locateEditIn(this.#ctx.cwd) })
    const answer = await this.#ctx.sink.approval(options.toolUseID, request, options.signal)
    if (answer.decision !== 'accept') turn.mapper.markDeclined(options.toolUseID)
    if (answer.decision === 'cancel') turn.interrupted = true
    return claudePermissionResult(answer, input, options.toolUseID, toolName)
  }

  async #applySettings(config?: ClaudeConfig) {
    const opened = this.#query
    if (!opened) return
    if (config && config.autoCompactWindow !== this.#appliedAutoCompact) {
      this.#appliedAutoCompact = config.autoCompactWindow
      await opened.applyFlagSettings({ autoCompactWindow: config.autoCompactWindow }).catch(() => {})
    }
    if (this.#appliedModel !== this.#model) {
      await opened.setModel(this.#model)
      this.#appliedModel = this.#model
      this.#appliedTraits = null
    }
    if (config && !sameTraits(this.#appliedTraits, this.#traits)) {
      const traits = this.#traits
      try {
        await opened.applyFlagSettings(claudeTraitFlags(traits))
        this.#appliedTraits = traits
      } catch (error) {
        this.#notice(copyOf(claudeCopy).traitsFailed((error as Error).message))
      }
    }
    const requested = CLAUDE_PERMISSION_MODES[this.#mode]
    if (this.#requestedMode === requested) return
    this.#requestedMode = requested
    let mode: ClaudePermissionMode | undefined = requested
    while (mode) {
      try {
        await opened.setPermissionMode(mode)
        this.#appliedMode = mode
        break
      } catch {
        mode = CLAUDE_MODE_FALLBACKS[mode]
      }
    }
    if (this.#appliedMode !== requested && this.#appliedMode) {
      this.#notice(
        copyOf(claudeCopy).modeDowngraded(
          localized(CLAUDE_MODE_NAMES[requested] ?? requested),
          localized(CLAUDE_MODE_NAMES[this.#appliedMode] ?? this.#appliedMode),
        ),
      )
    }
  }

  async setPermissionMode(mode: PermissionMode) {
    this.#mode = mode
    await this.#applySettings()
  }

  async setModel(model: string) {
    this.#model = model
    await this.#applySettings()
  }

  async stop() {
    const turn = this.#turn
    const opened = this.#query
    if (!turn) return
    turn.interrupted = true
    if (!opened) return this.#finishTurn(turn, { status: 'interrupted', reason: null })
    try {
      await withTimeout(opened.interrupt(), INTERRUPT_TIMEOUT_MS, 'interrupt timeout')
      await withTimeout(turn.done, INTERRUPT_TIMEOUT_MS, 'turn did not end')
    } catch {
      opened.close()
    }
  }

  async close() {
    this.#detachQuery()
    const turn = this.#turn
    if (turn) this.#finishTurn(turn, { status: 'interrupted', reason: copyOf(claudeCopy).threadClosed })
  }
}

export function spawnClaudeOnWindows(options: SpawnOptions): SpawnedProcess {
  const child = spawnCommand(options.command, options.args, {
    cwd: options.cwd,
    env: options.env,
    stdio: ['pipe', 'pipe', 'pipe'],
    ...(options.signal ? { signal: options.signal } : {}),
  })
  const kill = child.kill.bind(child)
  child.kill = (signal) => killChildTree(child, typeof signal === 'string' ? signal : 'SIGTERM') || kill(signal)
  return child as SpawnedProcess
}

export class ClaudeProvider implements AgentProvider {
  readonly id = 'claude' as const
  readonly #runQuery: QueryFn
  readonly #config: () => ClaudeConfig
  readonly #sessions = new Set<ClaudeSession>()
  readonly #capabilities = new Map<string, ModelCapabilities>()
  #status: { at: number; value: ProviderStatus } | null = null
  #checking: { generation: number; promise: Promise<ProviderStatus> } | null = null
  #generation = 0

  constructor(options: { env?: Env; runQuery?: QueryFn; config?: () => ClaudeConfig } = {}) {
    const env = options.env ?? process.env
    this.#runQuery = options.runQuery ?? query
    this.#config =
      options.config ??
      (() => ({ ...defaultSessionConfig('claude', env), autoCompactWindow: null, auth: DEFAULT_CLAUDE_AUTH }))
  }

  runQuery(params: Parameters<QueryFn>[0]) {
    return this.#runQuery(params)
  }

  config() {
    return this.#config()
  }

  invalidate() {
    this.#status = null
    this.#generation++
    for (const session of this.#sessions) session.invalidatePrediction()
  }

  newSessionId() {
    return randomUUID()
  }

  capabilities(model: string): ModelCapabilities | undefined {
    return this.#capabilities.get(model)
  }

  open(context: SessionContext): AgentSession {
    const session = new ClaudeSession(this, context)
    this.#sessions.add(session)
    return session
  }

  async status(options: { refresh?: boolean } = {}) {
    const cached = this.#status
    if (!options.refresh && cached && Date.now() - cached.at < STATUS_TTL_MS) return cached.value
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

  async #probe(): Promise<ProviderStatus> {
    const config = this.#config()
    const base: ProviderStatus = {
      id: 'claude',
      name: 'Claude',
      enabled: true,
      installed: false,
      executable: null,
      version: null,
      loggedIn: false,
      account: null,
      models: [],
      defaultModel: null,
      problem: claudeInstallHint(config),
      checkedAt: Date.now(),
      advisory: null,
      update: null,
    }
    const env = config.env
    const executable = config.executable
    if (!executable) return base
    const version = await readVersion(executable, env)
    if (!version) {
      return {
        ...base,
        installed: true,
        executable,
        problem: copyOf(claudeCopy).noVersion,
      }
    }
    const authProblem = claudeAuthProblem(config.auth)
    if (authProblem) {
      return { ...base, installed: true, executable, version, problem: authProblem, problemAction: 'settings' }
    }
    const abort = new AbortController()
    const probe = this.#runQuery({
      prompt: idlePrompt(abort.signal),
      options: {
        persistSession: false,
        pathToClaudeCodeExecutable: executable,
        ...(isWindows() ? { spawnClaudeCodeProcess: spawnClaudeOnWindows } : {}),
        abortController: abort,
        settingSources: ['user', 'project', 'local'],
        settings: { disableAllHooks: true },
        allowedTools: [],
        mcpServers: {},
        strictMcpConfig: true,
        env: {
          ...env,
          CLAUDE_AGENT_SDK_CLIENT_APP: `${CLIENT_NAME}/${CLIENT_VERSION}`,
          ENABLE_CLAUDEAI_MCP_SERVERS: 'false',
          CLAUDE_CODE_AUTO_CONNECT_IDE: '0',
          CLAUDE_CODE_IDE_SKIP_AUTO_INSTALL: '1',
        },
        stderr: () => {},
      },
    })
    try {
      const init = await withTimeout(probe.initializationResult(), PROBE_TIMEOUT_MS, copyOf(claudeCopy).authTimeout)
      const models: ModelOption[] = init.models.map(claudeModelOption)
      this.#capabilities.clear()
      for (const model of models) this.#capabilities.set(model.id, model)
      const mode = config.auth.mode
      const loggedIn = claudeAuthenticated(init.account, mode)
      const problem = loggedIn
        ? null
        : mode === 'login' || !init.account
          ? claudeLoginHint(config)
          : claudeAuthMismatch(config.auth, init.account)
      return {
        ...base,
        installed: true,
        executable,
        version,
        loggedIn,
        account: loggedIn ? claudeAccount(init.account) : null,
        models,
        defaultModel: models[0]?.id ?? null,
        problem,
        ...(problem && mode !== 'login' ? { problemAction: 'settings' as const } : {}),
      }
    } catch (error) {
      return {
        ...base,
        installed: true,
        executable,
        version,
        problem: withDetail(copyOf(claudeCopy).checkFailed, (error as Error).message),
      }
    } finally {
      abort.abort()
      probe.close()
    }
  }

  async shutdown() {
    await Promise.all([...this.#sessions].map((session) => session.close()))
    this.#sessions.clear()
  }
}
