import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import type { EngineProject, Language, WindowKind } from '@dfs/contracts'
import {
  ASSET_ITEM_KEY,
  ASSETS_PLUGIN_ID,
  AssetId,
  ambientLanguage,
  copyOf,
  localized,
  ProjectId,
  withDetail,
} from '@dfs/contracts'
import {
  AGY_DEFAULT_MODEL,
  type AgentFailure,
  type ApprovalDecision,
  type ApprovalEvent,
  type ApprovalRequest,
  type CardItem,
  CONSOLE_SETTINGS,
  type ComposerDefaults,
  type CreateThreadBody,
  type DeleteFailure,
  type DeleteThreadResponse,
  type FileChange,
  type HandoffCard,
  type HandoffCardInput,
  type InputRecovery,
  type MessageDelivery,
  type MessageInput,
  type ModelTraits,
  type PendingApprovalView,
  type PermissionMode,
  type PickInfo,
  type PluginRef,
  type PluginTurnChange,
  type PluginTurnUndone,
  PROVIDER_IDS,
  type ProviderId,
  providerSettingKey,
  type SteerState,
  type SubtaskIsolation,
  type SubtaskNote,
  type SubtaskOrigin,
  type SubtaskSummary,
  type ThreadChangeResponse,
  type ThreadDeletePreview,
  type ThreadItem,
  type ThreadSender,
  type ThreadState,
  type ThreadStopTarget,
  type ThreadStreamMessage,
  type ThreadSummary,
  type TitleSource,
  type ToolImage,
  type TurnChanges,
  type TurnEvent,
  type TurnFile,
  type TurnPatch,
  type UndoResponse,
  type UploadImage,
} from '../../shared/api.ts'
import { continueText } from '../../shared/continue-text.ts'
import {
  type BlockedAction,
  busyChildrenReason,
  busyReason,
  projectUndoingReason,
  sameStopTarget,
  threadGoneMessage,
} from '../../shared/thread-actions.ts'
import { remoteBridgeText } from '../agent-text/remote/bridge.ts'
import { assetCardsAgentText } from '../agent-text/threads/asset-cards.ts'
import { conversationsAgentText } from '../agent-text/threads/conversations.ts'
import { rejectedDetail, rejectedInput } from '../agents/codex-input.ts'
import { withTimeout } from '../agents/env.ts'
import { failureOf, RETRY_DELAYS_MS } from '../agents/failure.ts'
import { PROVIDER_NAMES } from '../agents/registry.ts'
import type { AgentSkills } from '../agents/skills.ts'
import {
  type AgentImage,
  type AgentProvider,
  type AgentSession,
  type AgentSink,
  type ApprovalAnswer,
  mcpToolName,
  type RemoteCodexPlace,
  type SteerOutcome,
  type ToolImageData,
  type TurnOutcome,
} from '../agents/types.ts'
import type { CheckpointRecord, Checkpoints, FinishedChanges, TurnRecording } from '../checkpoints/checkpoints.ts'
import { checkpointHint } from '../checkpoints/failure.ts'
import { isWriterItem } from '../checkpoints/recorder.ts'
import { codexCopy } from '../copy/agents/codex.ts'
import { assetCardsCopy } from '../copy/threads/asset-cards.ts'
import { conversationsCopy } from '../copy/threads/conversations.ts'
import type { Database } from '../db.ts'
import type { EventHub } from '../events.ts'
import { IMAGE_TYPES, type MediaStore } from '../media.ts'
import type { AgentMcpServer, ToolList } from '../plugins/agent-tools.ts'
import type { PluginTurnReport, PluginTurnSource } from '../plugins/turn-undo.ts'
import type { Projects } from '../projects.ts'
import { BRIDGED_ASSET_PREFIX, BRIDGED_ASSET_TOOLS, REMOTE_MCP_NAME } from '../remote/bridge.ts'
import { unverifiedTask } from '../remote/project-access.ts'
import { RemoteStore } from '../remote/store.ts'
import { delegatedPrefix, delegatedProject, delegatedSession } from '../remote/task-protocol.ts'
import type { WorktreeRecord, Worktrees } from '../worktrees.ts'
import { type AgentSource, agentInstructions, type WorktreePlace, wrapViewContext } from './agent-instructions.ts'
import type { FreshCard, FreshCards } from './asset-cards.ts'
import { cardsPrompt, type PromptCard } from './card-prompt.ts'
import { isAssetSource, rewriteToolRefs, sourcesOf, toolRefs } from './fresh-cards.ts'
import { type RecheckedAssets, recoveryPrompt, recoveryUser } from './input-recovery.ts'
import { pickPrompt } from './pick-prompt.ts'
import { canSuggest, cleanPrediction, suggestedStep } from './prediction.ts'
import { ANSWERS_MISMATCH, answersProblem, cleanAnswer } from './questions.ts'
import {
  clampTitle,
  type NewEvent,
  StaleMail,
  type StoredItem,
  type ThreadRecord,
  ThreadStore,
  threadTitle,
} from './store.ts'
import { ThreadEventBus } from './stream.ts'
import type { ThreadFiles } from './thread-files.ts'

export const CREATED_GRACE_MS = 10_000
export const TEXT_FLUSH_MS = 50
const FILES_SWEEP_MS = 60 * 60 * 1000
const IDLE_CLOSE_MS = 30 * 60 * 1000
const IDLE_SWEEP_MS = 5 * 60 * 1000

export const RESTART_TURN_ERROR = (): string => copyOf(conversationsCopy).restartTurn
export const RESTART_APPROVAL_NOTICE = (): string => copyOf(conversationsCopy).restartApproval
export const SHUTDOWN_REASON = (): string => copyOf(conversationsCopy).shutdown
export const UNDO_CONFLICT_MESSAGE = (): string => copyOf(conversationsCopy).undoConflict
export const TURN_BUSY_MESSAGE = (): string => copyOf(conversationsCopy).turnBusy
export const PROJECT_CLOSING_MESSAGE = (): string => copyOf(conversationsCopy).projectClosing
export const STEER_BUSY_MESSAGE = (): string => copyOf(conversationsCopy).steerBusy
export const IMAGE_TYPE_MESSAGE = (): string => copyOf(conversationsCopy).imageType
export const EMPTY_MESSAGE = (): string => copyOf(conversationsCopy).emptyMessage
export const EMPTY_TITLE_MESSAGE = (): string => copyOf(conversationsCopy).emptyTitle
export const CARD_NO_TURN_MESSAGE = (): string => copyOf(conversationsCopy).cardNoTurn
export const WORKTREE_LEFTOVER_MESSAGE = (): string => copyOf(conversationsCopy).worktreeLeftover
const STEER_ITEM_PREFIX = 'user:steer_'
const NOTE_FILE_LIMIT = 10
const SUBTASK_RESULT_SHOWN = 1200
const MAX_DEPTH_WALK = 16

function failedTurn(error: unknown): TurnOutcome {
  const failure = (error as { failure?: AgentFailure } | null)?.failure
  return { status: 'failed', error: (error as Error).message, ...(failure ? { failure } : {}) }
}

function listFiles(files: readonly string[], language: Language) {
  const text = conversationsAgentText[language]
  const listed = files.slice(0, NOTE_FILE_LIMIT).join(text.fileSeparator)
  return files.length > NOTE_FILE_LIMIT ? text.moreFiles(listed, files.length) : listed
}

export function undoNote(
  turns: number,
  files: string[],
  plugins: readonly PluginTurnUndone[] = [],
  kept: readonly string[] = [],
  language: Language = 'zh',
) {
  const text = conversationsAgentText[language]
  const which = turns === 1 ? text.lastTurn : text.lastTurns(turns)
  const those = turns === 1 ? text.thatTurn : text.thoseTurns
  const data = plugins
    .map((plugin) => plugin.summary ?? text.pluginData(localized(plugin.name, language)))
    .filter(Boolean)
    .join(text.dataSeparator)
  const dataPart = data ? text.dataUndone(data, those) : ''
  const keptPart = kept.length ? text.keptPart(listFiles(kept, language)) : ''
  if (!files.length && !dataPart && !keptPart) return text.undoneNoFiles(which, turns === 1 ? text.one : text.several)
  if (!files.length && !dataPart) return text.undoneKeptOnly(which, keptPart)
  if (!files.length) return text.undoneDataOnly(which, dataPart, those, keptPart)
  return text.undoneFiles(
    which,
    listFiles(files, language),
    those,
    dataPart ? text.dataPart(dataPart) : '',
    keptPart,
    dataPart ? text.pluginDataToo : '',
  )
}

export const UNDO_KEEP_MESSAGE = (): string => copyOf(conversationsCopy).undoKeep

export const UNDO_CONFIRM_MESSAGE = (): string => copyOf(conversationsCopy).undoConfirm

function pluginFilesOf(reports: readonly PluginTurnReport[]) {
  return new Set(reports.flatMap((answer) => answer.report?.files ?? []))
}

function relativePath(cwd: string, path: string) {
  return path.startsWith(`${cwd}/`) ? path.slice(cwd.length + 1) : path
}

function displayChange(change: FileChange, cwd: string): FileChange {
  const path = relativePath(cwd, change.path)
  return change.movePath ? { ...change, path, movePath: relativePath(cwd, change.movePath) } : { ...change, path }
}

export function displayItem(item: ThreadItem, cwd: string): ThreadItem {
  if (item.type === 'file_change') {
    return { ...item, changes: item.changes.map((change) => displayChange(change, cwd)) }
  }
  if (item.type === 'file_read') return { ...item, target: relativePath(cwd, item.target) }
  return item
}

export function displayRequest(request: ApprovalRequest, cwd: string): ApprovalRequest {
  if (request.kind === 'file_change') {
    return {
      ...request,
      changes: request.changes.map((change) => displayChange(change, cwd)),
    }
  }
  if (request.kind === 'command' && request.cwd === cwd) return { ...request, cwd: null }
  return request
}

export class ThreadError extends Error {
  readonly status: 400 | 404 | 409 | 502

  constructor(status: 400 | 404 | 409 | 502, message: string) {
    super(message)
    this.status = status
  }
}

export class RecoveryBlocked extends ThreadError {}

export class CardsBlocked extends ThreadError {}

interface OutgoingCard {
  shown: HandoffCard
  prompt: PromptCard
}

interface Continuation {
  ready(): Promise<void>
  verify(turnId?: string): SubtaskOrigin
}

interface OutgoingMessage {
  continuation?: Continuation
  text: string
  cards: OutgoingCard[]
  pick: PickInfo | null
  images: ToolImage[]
  agentImages: AgentImage[]
  context: string | null
  contextSummary: string | null
  from: ThreadSender | null
  delegated?: boolean
  recoveryPrompt?: string
}

interface PendingSteer {
  state: 'pending' | 'cancelled' | 'resent'
  cardsDelivered?: true
  id: string
  itemId: string
  turnId: string
  message: OutgoingMessage
}

export interface SendResult {
  thread: ThreadSummary
  delivery: MessageDelivery
}

export function userItem(
  message: Pick<OutgoingMessage, 'text' | 'cards' | 'pick' | 'images'> & {
    context?: string | null
    contextSummary?: string | null
    from?: ThreadSender | null
  },
  extra: { note?: string; steer?: SteerState; subtasks?: SubtaskNote[]; cardsDelivered?: true } = {},
): Extract<ThreadItem, { type: 'user' }> {
  return {
    type: 'user',
    text: message.text,
    ...(extra.note ? { note: extra.note } : {}),
    ...(extra.subtasks?.length ? { subtasks: extra.subtasks } : {}),
    ...(message.from ? { from: message.from } : {}),
    ...(message.cards.length ? { cards: message.cards.map((card) => card.shown) } : {}),
    ...(message.pick ? { pick: message.pick } : {}),
    ...(message.images.length ? { images: message.images } : {}),
    ...(extra.steer ? { steer: extra.steer } : {}),
    ...(extra.cardsDelivered ? { cardsDelivered: true as const } : {}),
    ...(message.context ? { context: message.context } : {}),
    ...(message.context && message.contextSummary ? { contextSummary: message.contextSummary } : {}),
  }
}

function messagePrompt(message: Pick<OutgoingMessage, 'text' | 'cards' | 'pick' | 'agentImages'>, language: Language) {
  if (message.cards.length)
    return cardsPrompt(
      message.cards.map((card) => card.prompt),
      message.text,
      language,
    )
  if (!message.pick) return message.text
  return pickPrompt(message.pick, message.text, message.agentImages.length > 0, null, language)
}

export function senderLine(from: ThreadSender, delegated = false, language: Language = 'zh') {
  const text = conversationsAgentText[language]
  const thread = text.sender(from.title, from.threadId)
  return delegated ? text.delegated(thread) : text.sent(thread)
}

export function agentText(
  message: Pick<OutgoingMessage, 'text' | 'cards' | 'pick' | 'agentImages'> & {
    context?: string | null
    from?: ThreadSender | null
    delegated?: boolean
  },
  language: Language = 'zh',
) {
  const prompt = messagePrompt(message, language)
  const said = message.from && prompt ? `${senderLine(message.from, message.delegated, language)}\n\n${prompt}` : prompt
  return message.context ? `${wrapViewContext(message.context)}\n\n${said}` : said
}

function outgoingCard(input: HandoffCardInput, images: ToolImage[], firstImage: number, imageCount: number) {
  const title = input.title.trim()
  const text = input.text.trim()
  const pick = input.pick ?? null
  const omittedImages = input.omittedImages ?? 0
  const shown: HandoffCard = {
    ...(input.source ? { source: input.source } : {}),
    ...(input.preview ? { preview: input.preview } : {}),
    title,
    text,
    ...(pick ? { pick } : {}),
    ...(images.length ? { images } : {}),
    ...(omittedImages ? { omittedImages } : {}),
  }
  const prompt: PromptCard = {
    title,
    text,
    pick,
    firstImage,
    imageCount,
    omittedImages,
    request: input.request?.trim() || null,
  }
  return { shown, prompt }
}

interface PendingApproval {
  threadId: string
  itemId: string | null
  request: ApprovalRequest
  shown: ApprovalRequest
  notifyParent?: { parentId: string; started: number }
  resolve: (answer: ApprovalAnswer) => void
}

interface SubtaskMail {
  text: string
  notes: SubtaskNote[]
  submit(): void
  accepted(): void
}

export interface OrchestrationHooks {
  turnStarting(thread: ThreadRecord): void
  mailFor(threadId: string, afterStop?: number): Promise<SubtaskMail | null>
  hasMail(threadId: string, afterStop?: number): boolean
  turnEnded(thread: ThreadRecord, turnId: string, outcome: TurnOutcome, quiet: boolean): void
  scheduleWake(parentId: string): void
}

export type SettledState = ThreadState | 'gone'

interface ActiveThread {
  returningToDfs?: boolean
  thread: ThreadRecord
  cwd: string
  skillsDir: string | null
  session: AgentSession
  turnId: string | null
  lastTurnId: string | null
  prediction?: { turnId: string; message: string; result?: Promise<string | null> }
  pending: Map<string, ThreadItem>
  snapshots: Map<string, number[]>
  flushTimer: NodeJS.Timeout | null
  approvals: Set<string>
  detached: boolean
  idleSince: number
  lastWriteAt: number
  starting: boolean | 'continuation'
  stopRequested: boolean | { wake: boolean }
  mailBoundary: number
  stopTarget?: ThreadStopTarget
  recording: TurnRecording | null
  unrecorded: { error: unknown; wrote: boolean } | null
  finalizing: Promise<void> | null
  turnStart: Promise<void>
  steer: PendingSteer | null
  queued: OutgoingMessage[]
  quiet: boolean
  recovering: boolean
  retry: PendingRetry | null
  pendingMail: 'preparing' | (() => void) | null
  turnCards: HandoffCard[]
  servers: ReadonlySet<string>
  scopes: string | null
  blockedPlugins: string
}

interface PendingRetry {
  attempt: number
  error: string
  failure: AgentFailure
  timer: NodeJS.Timeout | null
  requestId: string
  phase: 'waiting' | 'verifying' | 'running'
}

export interface AgentToolSource {
  serversFor(threadId: string, projectId: string, language: Language): AgentMcpServer[]
  toolTitle?(name: string): string | null
  toolSubject?(threadId: string, name: string, input: string): string | null
  pluginOf?(toolName: string): PluginRef | null
  passive?(item: ThreadItem): boolean
  toolsFor?(
    threadId: string,
    projectId: string,
    servers: readonly string[],
    start?: ReadonlySet<string>,
  ): Promise<Map<string, ToolList>>
  listFailed?(threadId: string, server: string): boolean
}

interface DelegatedTurn {
  turn: string
  question?: string
  verify(): Promise<void>
}

export interface OpenThreadInput {
  delegated?: DelegatedTurn
  id?: string
  isolation?: SubtaskIsolation
  handOff?: string
  worktree?: WorktreeRecord | null
  audience?: string | null
  language?: Language
  projectId: string
  provider: ProviderId
  model: string
  permissionMode: PermissionMode
  traits: ModelTraits
  title: string | null
  parentId: string | null
  text: string
  images?: UploadImage[]
  cards?: HandoffCardInput[]
  from: ThreadSender | null
}

export interface RemoteThreadSource {
  owns(projectId: string): boolean
  resolve(projectId: string): { id: string; name: string; dir: string }
  place(threadId: string): RemoteCodexPlace
  servers(threadId: string, projectId: string, language: Language): AgentMcpServer[]
  instructions(projectId: string, language: Language): string
  regranted(projectId: string, language: Language): string
  scopes(projectId: string): { scopes: readonly string[]; blockedPlugins: string } | null
  ready(provider: ProviderId, projectId?: string): Promise<string | null>
  blocked(projectId: string, threadId?: string): string | null
  forget(threadId: string): void
  turnChanges(thread: ThreadRecord, turnId: string): Promise<RemoteTurnChanges>
  turnPatch(thread: ThreadRecord, turnId: string, path: string): Promise<TurnPatch>
  undo(thread: ThreadRecord, turnId: string, confirmed: boolean): Promise<UndoResponse>
}

export interface RemoteTurnChanges {
  files: TurnFile[]
  plugins: PluginTurnChange[]
  undone: boolean
}

export interface ConversationsOptions {
  predictions?: () => boolean
  db: Database
  projects: Pick<Projects, 'resolve'>
  remote?: RemoteThreadSource
  hub: EventHub
  providers: AgentProvider[]
  checkpoints?: Checkpoints
  worktrees?: Pick<Worktrees, 'leftover' | 'remove'>
  media?: Pick<MediaStore, 'save' | 'path'>
  tools?: AgentToolSource
  cards?: FreshCards
  threadFiles?: Pick<ThreadFiles, 'dirFor' | 'forget' | 'sweep'>
  pluginTurns?: PluginTurnSource
  windows?: () => readonly WindowKind[]
  agentSources?: () => readonly AgentSource[]
  skillsFor?: (sources: readonly AgentSource[], language: Language, inUse: ReadonlySet<string>) => AgentSkills | null
  language?: () => Language
  readEngineProject?: (dir: string) => EngineProject | null
  enabled?: (provider: ProviderId) => boolean
  initialEffort?: (provider: ProviderId) => string | null
  now?: () => number
  retryDelays?: readonly number[]
  onStop?: (threadId: string) => void
}

export interface BusyThread {
  threadId: string
  title: string
  reason: string
}

export function busyProjectMessage(busy: readonly BusyThread[]) {
  return copyOf(conversationsCopy).busyProject(
    busy.length,
    busy
      .map((thread) => copyOf(conversationsCopy).busyTitle(thread.title))
      .join(copyOf(conversationsCopy).busySeparator),
  )
}

export function shownSubtask(record: SubtaskSummary | undefined): SubtaskSummary | null {
  if (!record) return null
  const result =
    record.result && record.result.length > SUBTASK_RESULT_SHOWN
      ? `${record.result.slice(0, SUBTASK_RESULT_SHOWN)}…`
      : record.result
  return { id: record.id, status: record.status, result, finishedAt: record.finishedAt }
}

export function providerDisabledMessage(provider: ProviderId) {
  return copyOf(conversationsCopy).providerDisabled(PROVIDER_NAMES[provider])
}

export class Conversations {
  readonly store: ThreadStore
  readonly bus = new ThreadEventBus()
  readonly #projects: Pick<Projects, 'resolve'>
  #remote: RemoteThreadSource | null
  readonly #hub: EventHub
  readonly #remoteStore: RemoteStore
  readonly #unsubscribe: () => void
  readonly #providers: Map<ProviderId, AgentProvider>
  readonly #active = new Map<string, ActiveThread>()
  readonly #approvals = new Map<string, PendingApproval>()
  readonly #checkpoints: Checkpoints | null
  readonly #worktrees: Pick<Worktrees, 'leftover' | 'remove'> | null
  readonly #media: Pick<MediaStore, 'save' | 'path'> | null
  readonly #tools: AgentToolSource | null
  readonly #cards: FreshCards | null
  readonly #threadFiles: Pick<ThreadFiles, 'dirFor' | 'forget' | 'sweep'> | null
  #filesSweptAt = 0
  readonly #pluginTurns: PluginTurnSource | null
  readonly #onStop: ConversationsOptions['onStop']
  readonly #windows: (() => readonly WindowKind[]) | null
  readonly #agentSources: () => readonly AgentSource[]
  readonly #skillsFor: (
    sources: readonly AgentSource[],
    language: Language,
    inUse: ReadonlySet<string>,
  ) => AgentSkills | null
  readonly #language: () => Language
  readonly #readEngineProject: (dir: string) => EngineProject | null
  readonly #disabledAt = new Map<ProviderId, number>()
  readonly #predictions: () => boolean
  readonly #enabled: (provider: ProviderId) => boolean
  readonly #initialEffort: (provider: ProviderId) => string | null
  readonly #undoing = new Map<string, Promise<unknown>>()
  readonly #remoteNotes = new Map<
    string,
    { turnIds: string[]; files: string[]; kept: string[]; plugins: PluginTurnUndone[] }
  >()
  readonly #toldScopes = new Map<string, string>()
  readonly #closing = new Set<string>()
  #shuttingDown = false
  readonly #background = new Set<Promise<void>>()
  readonly #waiters = new Map<string, Set<() => void>>()
  readonly #now: () => number
  readonly #retryDelays: readonly number[]
  #sweeper: NodeJS.Timeout | null = null
  orchestration: OrchestrationHooks | null = null
  readonly turnObservers = new Set<(thread: ThreadRecord, turnId: string, outcome: TurnOutcome) => void>()
  readonly createObservers = new Set<(thread: ThreadRecord, message: { text: string; cards: string[] }) => void>()

  constructor(options: ConversationsOptions) {
    this.#remoteStore = new RemoteStore(options.db, options.now)
    this.store = new ThreadStore(options.db, this.#remoteStore)
    this.#projects = options.projects
    this.#remote = options.remote ?? null
    this.#hub = options.hub
    this.#unsubscribe = this.#hub.subscribe((event) => {
      if (event.type === 'remote') this.#detachRemoved()
      if (event.type === 'settings') {
        if (event.settings.some((s) => s.key === CONSOLE_SETTINGS.composerPredictions && s.value !== true))
          for (const active of this.#active.values()) this.#discardPrediction(active)
        for (const id of PROVIDER_IDS) {
          if (event.settings.some((s) => s.key === providerSettingKey(id, 'enabled') && s.value !== true)) {
            this.#disabledAt.set(id, (this.#disabledAt.get(id) ?? 0) + 1)
            for (const active of this.#active.values()) {
              if (active.thread.provider !== id) continue
              this.#discardPrediction(active)
              this.#dropPending(active)
              this.#stopRetry(active)
            }
          }
        }
      }
    })
    this.#providers = new Map(options.providers.map((provider) => [provider.id, provider]))
    this.#checkpoints = options.checkpoints ?? null
    this.#worktrees = options.worktrees ?? null
    this.#media = options.media ?? null
    this.#tools = options.tools ?? null
    this.#cards = options.cards ?? null
    this.#threadFiles = options.threadFiles ?? null
    this.#pluginTurns = options.pluginTurns ?? null
    this.#onStop = options.onStop
    this.#windows = options.windows ?? null
    this.#agentSources = options.agentSources ?? (() => [])
    this.#skillsFor = options.skillsFor ?? (() => null)
    this.#language = options.language ?? ambientLanguage
    this.#readEngineProject = options.readEngineProject ?? (() => null)
    this.#predictions = options.predictions ?? (() => false)
    this.#enabled = options.enabled ?? (() => true)
    this.#initialEffort = options.initialEffort ?? (() => null)
    this.#now = options.now ?? Date.now
    this.#retryDelays = options.retryDelays ?? RETRY_DELAYS_MS
  }

  #discardPrediction(active: ActiveThread) {
    if (!active.prediction) return
    active.prediction = undefined
    active.session.cancelPrediction?.()
  }

  #detach(active: ActiveThread) {
    this.#discardPrediction(active)
    this.#active.delete(active.thread.id)
    active.detached = true
    active.pending.clear()
    active.queued = []
    active.steer = null
    if (active.flushTimer) clearTimeout(active.flushTimer)
    if (active.retry?.timer) clearTimeout(active.retry.timer)
    for (const approval of active.approvals) {
      const pending = this.#approvals.get(approval)
      this.#approvals.delete(approval)
      pending?.resolve({ decision: 'cancel', feedback: null })
    }
  }

  #detachRemoved() {
    for (const [id, active] of this.#active) {
      if (!this.#remoteStore.removedProject(active.thread.projectId)) continue
      this.#detach(active)
      this.#remoteNotes.delete(id)
      this.#notifyWaiters(id)
      this.#track(active.session.close().catch(() => {}))
    }
  }

  get providers() {
    return [...this.#providers.values()]
  }

  defaults(): ComposerDefaults {
    const defaults = this.store.defaults()
    const efforts = { ...defaults.efforts }
    for (const provider of PROVIDER_IDS) {
      const initial = efforts[provider] === undefined ? this.#initialEffort(provider) : null
      if (initial) efforts[provider] = initial
    }
    return { ...defaults, efforts }
  }

  rememberDefaults(choice: {
    provider: ProviderId
    model: string
    permissionMode: PermissionMode
    effort?: string | null
  }): ComposerDefaults {
    this.#requireEnabled(choice.provider)
    this.store.remember(choice)
    return this.defaults()
  }

  #recoveryTurn(thread: ThreadRecord) {
    if (thread.provider !== 'codex' || thread.codexLocal || !thread.providerSessionId) return
    const last = this.store.lastTurn(thread.id)
    if (last?.outcome !== 'failed') return
    const session = last.failure?.codexInputSession
    if (session !== undefined) {
      if (session !== thread.providerSessionId) return
    } else {
      if (last.failure && !['badRequest', 'unknown'].includes(last.failure.kind)) return
      if (!rejectedInput(last.error) && !rejectedDetail(last.failure?.detail)) return
    }
    if (!this.#providers.get(thread.provider)?.sharesSubscription?.()) return
    return this.store.latestFailureId(thread.id)
  }

  #paused(thread: ThreadRecord) {
    return (
      thread.provider === 'codex' &&
      (this.store.lastTurn(thread.id)?.failure?.recoveryFailed || this.#recoveryTurn(thread))
    )
  }

  summary(thread: ThreadRecord, subtask = this.store.subtaskOf(thread.id)): ThreadSummary {
    return this.#summary(thread, subtask, this.store.seenAt(thread.id))
  }

  #summary(thread: ThreadRecord, subtask: SubtaskSummary | undefined, seenAt: number | null): ThreadSummary {
    const saved = this.#remoteStore.history(thread)
    const recoveryTurnId = saved ? undefined : this.#recoveryTurn(thread)
    const stopTarget = this.#stopTarget(thread)
    return {
      ...(stopTarget ? { stopTarget } : {}),
      ...(thread.codexLocalOnly ? { codexLocalOnly: true, codexLocal: thread.codexLocal } : {}),
      ...(saved ? { historyThrough: saved.seq } : {}),
      ...(recoveryTurnId ? { recoveryTurnId } : {}),
      id: thread.id,
      projectId: thread.projectId,
      provider: thread.provider,
      model: thread.model,
      permissionMode: thread.permissionMode,
      effort: thread.effort,
      fast: thread.fast,
      ultracode: thread.ultracode,
      title: saved?.title ?? thread.title,
      titleSource: saved?.titleSource ?? thread.titleSource,
      createdAt: thread.createdAt,
      updatedAt: saved?.updatedAt ?? thread.updatedAt,
      actedAt: saved?.actedAt ?? thread.actedAt,
      seenAt,
      lastTurn: this.store.lastTurn(thread.id, saved?.seq),
      attentionDismissedAt: thread.attentionDismissedAt,
      state: this.state(thread.id),
      pinned: thread.pinnedAt !== null,
      pinnedAt: thread.pinnedAt,
      archived: thread.archivedAt !== null,
      parentId: thread.parentId,
      subtask: shownSubtask(subtask),
      worktree: thread.worktree ? { branch: thread.worktree.branch, dir: thread.worktree.dir } : null,
    }
  }

  project(projectId: string) {
    return this.#resolve(projectId)
  }

  attachRemote(source: RemoteThreadSource | null) {
    this.#remote = source
  }

  #isRemote(projectId: string) {
    return this.#remote?.owns(projectId) === true
  }

  #resolve(projectId: string) {
    const remote = this.#remote
    if (remote?.owns(projectId)) return remote.resolve(projectId)
    return this.#projects.resolve(projectId)
  }

  #requireRemoteAccess(projectId: string, threadId?: string) {
    const delegated = delegatedSession(threadId) || delegatedProject(projectId)
    if (delegated) {
      if (
        !this.#remote?.owns(projectId) ||
        !delegatedProject(projectId) ||
        (threadId && (!delegatedSession(threadId) || !projectId.startsWith(`remote~${threadId}~`)))
      )
        throw unverifiedTask()
    }
    const blocked =
      this.#remote?.owns(projectId) && (!threadId || !this.#remoteStore.removedProject(projectId))
        ? this.#remote.blocked(projectId, threadId)
        : null
    if (blocked) throw new ThreadError(409, blocked)
    if (threadId && !delegated) this.checkAccess({ id: threadId, projectId }, true)
  }

  #beforeSend(thread: ThreadRecord) {
    const generation = this.#disabledAt.get(thread.provider)
    return () => {
      this.#requireEnabled(thread.provider)
      if (generation !== this.#disabledAt.get(thread.provider))
        throw new ThreadError(409, providerDisabledMessage(thread.provider))
      if (this.#isRemote(thread.projectId)) this.#requireRemoteAccess(thread.projectId, thread.id)
    }
  }

  #canContinue(thread: ThreadRecord) {
    if (thread.codexLocalOnly && (!thread.codexLocal || !this.#providers.get(thread.provider)?.localSelected))
      return false
    if (!this.#enabled(thread.provider) || this.#paused(thread)) return false
    try {
      this.#requireRemoteAccess(thread.projectId, thread.id)
      return true
    } catch {
      return false
    }
  }

  async #requireRemoteReady(projectId: string, provider: ProviderId, threadId?: string) {
    const remote = this.#remote
    if (!remote?.owns(projectId)) return
    if (threadId) this.#requireRemoteAccess(projectId, threadId)
    const problem = await remote.ready(provider, projectId)
    if (threadId) this.#requireRemoteAccess(projectId, threadId)
    if (problem) throw new ThreadError(409, problem)
  }

  workDir(thread: ThreadRecord) {
    if (this.#remote?.owns(thread.projectId)) return this.#remote.place(thread.id).workDir
    return thread.worktree?.dir ?? this.#resolve(thread.projectId).dir
  }

  #recordDir(record: CheckpointRecord) {
    const thread = this.store.get(record.threadId)
    return thread ? this.workDir(thread) : this.#resolve(record.projectId).dir
  }

  state(threadId: string): ThreadState {
    const active = this.#active.get(threadId)
    return active?.approvals.size ? 'waiting' : active?.turnId ? 'running' : 'idle'
  }

  busyCounts() {
    let running = 0
    let waiting = 0
    for (const threadId of this.#active.keys()) {
      const state = this.state(threadId)
      if (state === 'running') running++
      else if (state === 'waiting') waiting++
    }
    return { running, waiting }
  }

  queuedCount() {
    let queued = 0
    for (const active of this.#active.values()) queued += active.queued.length
    return queued
  }

  #summaries(threads: ReturnType<ThreadStore['all']>) {
    return threads
      .map((thread) => this.#summary(thread, thread.subtask, thread.seenAt))
      .sort((a, b) => b.updatedAt - a.updatedAt || b.createdAt - a.createdAt)
  }

  list(projectId: string) {
    return this.#summaries(
      this.store.all(projectId).filter((thread) => this.#remoteStore.threadAccess(thread) !== 'hidden'),
    )
  }

  listForBrowser(projectId: string) {
    const threads = this.list(projectId)
    if (!threads.length || this.#remoteStore.threadAccess(threads[0]) !== 'history') this.project(projectId)
    return threads
  }

  listAll(projectIds: ReadonlySet<string>, includeHistory = false) {
    return this.#summaries(
      this.store.all().filter((thread) => {
        const access = this.#remoteStore.threadAccess(thread)
        return access === 'history' ? includeHistory : access === 'current' && projectIds.has(thread.projectId)
      }),
    )
  }

  depth(threadId: string) {
    let depth = 0
    let parentId = this.store.get(threadId)?.parentId ?? null
    while (parentId && depth < MAX_DEPTH_WALK) {
      depth++
      parentId = this.store.get(parentId)?.parentId ?? null
    }
    return depth
  }

  descendants(threadId: string): ThreadRecord[] {
    const found: ThreadRecord[] = []
    const seen = new Set([threadId])
    const queue = [threadId]
    for (const parent of queue) {
      for (const child of this.store.children(parent)) {
        if (seen.has(child.id)) continue
        seen.add(child.id)
        found.push(child)
        queue.push(child.id)
      }
    }
    return found
  }

  #busyDescendants(threadId: string) {
    return this.descendants(threadId).filter((child) => this.state(child.id) !== 'idle')
  }

  publish(threadId: string) {
    this.#publish(threadId)
  }

  #notifyWaiters(threadId: string) {
    const waiters = this.#waiters.get(threadId)
    if (!waiters) return
    for (const wake of [...waiters]) wake()
  }

  settled(threadId: string, timeoutMs: number, signal?: AbortSignal): Promise<SettledState> {
    return new Promise((resolve) => {
      const current = (): SettledState | null => {
        const thread = this.store.get(threadId)
        if (!thread || this.threadAccess(thread) !== 'current') return 'gone'
        const state = this.state(threadId)
        return state === 'running' ? null : state
      }
      const now = current()
      if (now) return resolve(now)
      let waiters = this.#waiters.get(threadId)
      if (!waiters) {
        waiters = new Set()
        this.#waiters.set(threadId, waiters)
      }
      const done = (state: SettledState) => {
        clearTimeout(timer)
        signal?.removeEventListener('abort', aborted)
        waiters.delete(check)
        if (!waiters.size) this.#waiters.delete(threadId)
        resolve(state)
      }
      const check = () => {
        const state = current()
        if (state) done(state)
      }
      const aborted = () => done('running')
      const timer = setTimeout(() => done('running'), timeoutMs)
      signal?.addEventListener('abort', aborted, { once: true })
      waiters.add(check)
    })
  }

  approvalThread(id: string) {
    return this.#approvals.get(id)?.threadId
  }

  *unreadQuestions(parentId: string) {
    for (const [approvalId, pending] of this.#approvals) {
      if (pending.notifyParent?.parentId !== parentId || pending.shown.kind !== 'question') continue
      const child = this.store.get(pending.threadId)
      const record = this.store.subtaskOf(pending.threadId)
      if (!child || !record) continue
      yield {
        approvalId,
        child,
        record,
        started: pending.notifyParent.started,
        questions: pending.shown.questions,
        submitted: () => {
          pending.notifyParent = undefined
        },
      }
    }
  }

  pendingApprovals(threadId: string): PendingApprovalView[] {
    const pending: PendingApprovalView[] = []
    for (const [approvalId, approval] of this.#approvals) {
      if (approval.threadId !== threadId) continue
      pending.push({ approvalId, threadId, itemId: approval.itemId, request: approval.shown })
    }
    return pending
  }

  get(threadId: string) {
    const thread = this.store.get(threadId)
    if (!thread) throw new ThreadError(404, copyOf(conversationsCopy).threadMissing)
    return thread
  }

  threadAccess(thread: Pick<ThreadRecord, 'id' | 'projectId'> & { seq?: number }) {
    return this.#remoteStore.threadAccess(thread)
  }

  checkAccess(thread: Pick<ThreadRecord, 'id' | 'projectId'>, writable = false) {
    const access = this.threadAccess(thread)
    if (access === 'hidden') throw new ThreadError(404, copyOf(conversationsCopy).threadMissing)
    if (writable && access === 'history') throw new ThreadError(409, copyOf(conversationsCopy).localHistory)
    return access
  }

  #publish(threadId: string) {
    const thread = this.store.get(threadId)
    if (!thread) return
    const access = this.threadAccess(thread)
    if (access === 'current') this.#hub.publish({ type: 'thread', thread: this.summary(thread) })
    else if (
      access === 'history' &&
      this.state(threadId) === 'idle' &&
      !this.#remoteStore.removedProject(thread.projectId)
    )
      this.#hub.publish({ type: 'remote' })
  }

  #append(threadId: string, event: NewEvent) {
    const active = this.#active.get(threadId)
    const appended = this.store.append(active?.thread ?? threadId, event, this.#now())
    if (appended.kind === 'turn' && (appended.data.type === 'started' || appended.data.type === 'retrying')) {
      if (active?.turnId === appended.turnId) {
        active.stopTarget = {
          turnId: appended.turnId,
          seq: appended.seq,
          waiting: appended.data.type === 'retrying' && appended.data.waiting,
        }
      }
    }
    this.bus.publish(appended)
    return appended.seq
  }

  #currentTurn(active: ActiveThread) {
    return active.turnId ?? active.lastTurnId ?? 'none'
  }

  #flush(active: ActiveThread) {
    if (active.flushTimer) {
      clearTimeout(active.flushTimer)
      active.flushTimer = null
    }
    if (!active.pending.size) return
    const pending = [...active.pending]
    active.pending.clear()
    for (const [itemId, item] of pending) {
      const seq = this.#append(active.thread.id, {
        kind: 'item',
        itemId,
        turnId: this.#currentTurn(active),
        data: item,
      })
      const seqs = active.snapshots.get(itemId)
      if (seqs) seqs.push(seq)
      else active.snapshots.set(itemId, [seq])
    }
  }

  #dropSnapshots({ thread, snapshots }: ActiveThread, itemId: string, item: ThreadItem) {
    const text = item.type === 'assistant' || item.type === 'reasoning'
    if (!(text ? !item.streaming : item.type === 'command' && item.status !== 'running')) return
    const middle = snapshots.get(itemId)?.slice(1)
    snapshots.delete(itemId)
    if (!middle?.length || delegatedSession(thread.id) || !ProjectId.safeParse(thread.projectId).success) return
    try {
      this.store.dropSnapshots(thread.id, itemId, middle)
    } catch {}
  }

  #titled(threadId: string, item: ThreadItem): ThreadItem {
    if (item.type !== 'tool') return item
    const title = item.title || this.#tools?.toolTitle?.(item.name)
    const subject = item.subject || this.#tools?.toolSubject?.(threadId, item.name, item.input)
    return title || subject ? { ...item, ...(title ? { title } : {}), ...(subject ? { subject } : {}) } : item
  }

  #overlappingWriters(active: ActiveThread) {
    let overlap = false
    for (const peer of this.#active.values()) {
      if (peer === active || peer.cwd !== active.cwd || peer.detached) continue
      if (!peer.recording?.recorder.busy && !peer.unrecorded) continue
      peer.recording?.recorder.overlap()
      overlap = true
    }
    if (overlap) active.recording?.recorder.overlap()
    return overlap
  }

  #item(active: ActiveThread, itemId: string, given: ThreadItem, streaming: boolean) {
    if (active.detached) return
    const raw: ThreadItem =
      given.type === 'notice' && given.tone === 'error' && !given.failure
        ? { ...given, failure: failureOf(given.text) }
        : given
    const recorder = active.recording?.recorder
    const passive = this.#tools?.passive?.(raw)
    recorder?.item(itemId, raw, passive)
    if (!passive && isWriterItem(raw)) {
      if (recorder?.busy || active.unrecorded) this.#overlappingWriters(active)
      if (active.unrecorded) active.unrecorded.wrote = true
    }
    if (raw.type === 'command' || raw.type === 'file_change') active.lastWriteAt = this.#now()
    const item = this.#titled(active.thread.id, displayItem(raw, active.cwd))
    if (streaming) {
      active.pending.delete(itemId)
      active.pending.set(itemId, item)
      active.flushTimer ??= setTimeout(() => {
        active.flushTimer = null
        if (!active.detached) this.#flush(active)
      }, TEXT_FLUSH_MS)
      return
    }
    active.pending.delete(itemId)
    this.#flush(active)
    this.#append(active.thread.id, { kind: 'item', itemId, turnId: this.#currentTurn(active), data: item })
    this.#dropSnapshots(active, itemId, item)
  }

  #approval(active: ActiveThread, itemId: string | null, request: ApprovalRequest, signal?: AbortSignal) {
    this.#discardPrediction(active)
    if (active.detached || signal?.aborted || this.#remoteStore.closedThread(active.thread.id))
      return Promise.resolve<ApprovalAnswer>({ decision: 'cancel', feedback: null })
    this.#flush(active)
    const approvalId = `apr_${randomUUID()}`
    const turnId = this.#currentTurn(active)
    const shown = displayRequest(request, active.cwd)
    const data: ApprovalEvent = { state: 'pending', turnId, itemId, ...shown }
    this.#append(active.thread.id, { kind: 'approval', itemId: approvalId, turnId, data })
    active.approvals.add(approvalId)
    if (itemId) active.recording?.recorder.hold(itemId, true)
    return new Promise<ApprovalAnswer>((resolve) => {
      const pending: PendingApproval = { threadId: active.thread.id, itemId, request, shown, resolve }
      this.#approvals.set(approvalId, pending)
      this.#publish(active.thread.id)
      this.#notifyWaiters(active.thread.id)
      if (shown.kind === 'question' && this.orchestration) {
        const parentId = this.store.get(active.thread.id)?.parentId
        if (parentId && this.store.subtaskOf(active.thread.id)) {
          pending.notifyParent = { parentId, started: active.stopTarget?.seq ?? 0 }
          this.orchestration.scheduleWake(parentId)
        }
      }
      signal?.addEventListener(
        'abort',
        () => this.#resolveApproval(approvalId, { decision: 'cancel', feedback: null }),
        {
          once: true,
        },
      )
    })
  }

  #resolveApproval(
    approvalId: string,
    answer: ApprovalAnswer,
    recorded: ApprovalDecision | 'expired' = answer.decision,
    answeredBy: ThreadSender | null = null,
  ) {
    const pending = this.#approvals.get(approvalId)
    if (!pending) return false
    this.#approvals.delete(approvalId)
    const active = this.#active.get(pending.threadId)
    active?.approvals.delete(approvalId)
    const turnId = active ? this.#currentTurn(active) : 'none'
    const data: ApprovalEvent = {
      state: 'resolved',
      decision: recorded,
      feedback: answer.feedback,
      ...(answer.answers ? { answers: answer.answers } : {}),
      ...(answeredBy ? { answeredBy } : {}),
    }
    this.#append(pending.threadId, { kind: 'approval', itemId: approvalId, turnId, data })
    this.#publish(pending.threadId)
    if (pending.itemId && active?.recording) {
      active.recording.recorder.hold(pending.itemId, false)
      if (active.recording.recorder.busy) this.#overlappingWriters(active)
    }
    pending.resolve(answer)
    return true
  }

  #cancelApprovals(active: ActiveThread) {
    for (const approvalId of [...active.approvals]) {
      this.#resolveApproval(approvalId, { decision: 'cancel', feedback: null })
    }
  }

  #dropPending(active: ActiveThread) {
    if (active.steer) {
      if (active.steer.state === 'resent' || this.#shuttingDown) this.#dropSteer(active)
      else active.steer.state = 'cancelled'
    }
    if (!active.turnId) return
    for (const message of active.queued.splice(0)) {
      this.#append(active.thread.id, {
        kind: 'item',
        itemId: `user:queued_${randomUUID()}`,
        turnId: active.turnId,
        data: userItem(message, { steer: 'dropped' }),
      })
    }
  }

  #endTurn(active: ActiveThread, ended: TurnOutcome, allowRetry = true) {
    if (active.detached || !active.turnId) return
    if (this.#shuttingDown || !this.#enabled(active.thread.provider)) this.#dropPending(active)
    this.#flush(active)
    this.#cancelApprovals(active)
    const turnId = active.turnId
    const retry = active.retry
    let outcome = ended
    if (retry && outcome.status === 'interrupted' && (!active.stopRequested || retry.phase !== 'running')) {
      outcome = { status: 'failed', error: retry.error, failure: retry.failure }
    } else if (outcome.status === 'failed') {
      const original = outcome.failure ?? failureOf(outcome.error)
      const failure = active.recovering ? { ...original, retryable: false, recoveryFailed: true } : original
      outcome = { ...outcome, failure }
      if (allowRetry && !active.pendingMail && this.#retries(active, failure)) {
        this.#scheduleRetry(active, turnId, outcome.error, failure)
        return
      }
    }
    this.#finishTurn(active, turnId, outcome)
  }

  #finishTurn(active: ActiveThread, turnId: string, outcome: TurnOutcome) {
    const retry = active.retry
    if (retry?.timer) clearTimeout(retry.timer)
    const pendingMail = active.pendingMail
    active.pendingMail = null
    if (outcome.status === 'completed' && !active.stopRequested && typeof pendingMail === 'function') pendingMail()
    active.retry = null
    active.recovering = false
    if (active.returningToDfs && outcome.status === 'completed' && !active.stopRequested)
      this.store.setCodexSource(active.thread, null)
    active.returningToDfs = false
    const retried = retry ? { retries: retry.phase === 'waiting' ? retry.attempt - 1 : retry.attempt } : {}
    const data: TurnEvent =
      outcome.status === 'completed'
        ? retry
          ? { type: 'completed', ...retried, error: retry.error, failure: retry.failure }
          : { type: 'completed' }
        : outcome.status === 'interrupted'
          ? { type: 'interrupted', reason: outcome.reason }
          : {
              type: 'failed',
              error: outcome.error,
              ...(outcome.failure ? { failure: outcome.failure } : {}),
              ...retried,
            }
    if (outcome.status !== 'completed' || active.stopRequested || active.quiet || retry) this.#discardPrediction(active)
    this.#append(active.thread.id, { kind: 'turn', itemId: turnId, turnId, data })
    active.snapshots.clear()
    active.lastTurnId = turnId
    active.stopTarget = undefined
    active.turnId = null
    active.starting = false
    active.idleSince = this.#now()
    const recording = active.recording
    active.recording = null
    if (recording) active.finalizing = this.#track(this.#finalize(active.thread.id, turnId, recording))
    else if (this.#isRemote(active.thread.projectId) && !this.#remoteStore.closedThread(active.thread.id))
      active.finalizing = this.#track(this.#finalizeRemote(active.thread, turnId))
    const unrecorded = active.unrecorded
    active.unrecorded = null
    if (unrecorded?.wrote) this.#unrecordedNotice(active.thread.id, turnId, unrecorded.error)
    this.store.touch(active.thread.id, this.#now())
    const quiet = active.quiet
    active.quiet = false
    this.orchestration?.turnEnded(active.thread, turnId, outcome, quiet)
    for (const observe of this.turnObservers) observe(active.thread, turnId, outcome)
    this.#publish(active.thread.id)
    this.#notifyWaiters(active.thread.id)
    if (active.turnId || active.detached || this.#shuttingDown) return
    if ((active.steer?.state === 'resent' || active.queued.length) && !this.#canContinue(active.thread)) {
      if (active.steer?.state === 'resent') this.#dropSteer(active)
      active.queued = []
      return
    }
    if (active.steer?.state === 'resent') return this.#resend(active, active.steer)
    const queued = active.queued.shift()
    if (queued) {
      void this.#startTurn(active, queued, null).catch(() => {})
      return
    }
    if (
      outcome.status === 'completed' ||
      (outcome.status === 'failed' && !pendingMail) ||
      (outcome.status === 'interrupted' && active.stopRequested && active.mailBoundary)
    )
      this.wake(active.thread.id)
  }

  #retries(active: ActiveThread, failure: AgentFailure) {
    if (active.thread.id.startsWith(delegatedPrefix)) return false
    if (!failure.retryable || active.stopRequested || active.retry?.phase === 'waiting') return false
    if ((active.retry?.attempt ?? 0) >= this.#retryDelays.length) return false
    if (this.#shuttingDown || this.#closing.has(active.thread.projectId)) return false
    return this.#enabled(active.thread.provider) && !this.#remoteStore.closedThread(active.thread.id)
  }

  #scheduleRetry(active: ActiveThread, turnId: string, error: string, failure: AgentFailure) {
    const attempt = (active.retry?.attempt ?? 0) + 1
    const delayMs = this.#retryDelays[attempt - 1] ?? 0
    const retry: PendingRetry = {
      attempt,
      error,
      failure,
      timer: null,
      requestId: `${turnId}:retry${attempt}`,
      phase: 'waiting',
    }
    active.retry = retry
    this.#appendRetry(active, turnId, retry, true)
    retry.timer = setTimeout(() => void this.#runRetry(active, turnId, retry), delayMs)
  }

  #appendRetry(active: ActiveThread, turnId: string, retry: PendingRetry, waiting: boolean) {
    this.#append(active.thread.id, {
      kind: 'turn',
      itemId: turnId,
      turnId,
      data: {
        type: 'retrying',
        attempt: retry.attempt,
        max: this.#retryDelays.length,
        delayMs: this.#retryDelays[retry.attempt - 1] ?? 0,
        waiting,
        error: retry.error,
        failure: retry.failure,
      },
    })
    this.#publish(active.thread.id)
  }

  async #runRetry(active: ActiveThread, turnId: string, retry: PendingRetry) {
    if (active.detached || active.retry !== retry) return
    if (!this.#enabled(active.thread.provider)) {
      this.#stopRetry(active)
      return
    }
    retry.timer = null
    this.#appendRetry(active, turnId, retry, false)
    const thread = active.thread
    const rechecked = await this.#recheck(thread, active.turnCards).catch(() => null)
    if (active.detached || active.retry !== retry) return
    try {
      if (this.#isRemote(thread.projectId)) {
        await this.#requireRemoteReady(thread.projectId, thread.provider, thread.id)
        if (active.detached || active.retry !== retry) return
      }
      this.#requireEnabled(thread.provider)
      const check = this.#beforeSend(thread)
      retry.phase = this.#isRemote(thread.projectId) ? 'verifying' : 'running'
      await active.session.startTurn({
        beforeSend: () => {
          check()
          retry.phase = 'running'
        },
        turnId: retry.requestId,
        text: [continueText(thread.language), rechecked?.text].filter(Boolean).join('\n\n'),
        model: thread.model,
        permissionMode: thread.permissionMode,
        traits: { effort: thread.effort, fast: thread.fast, ultracode: thread.ultracode },
      })
    } catch (error) {
      if (active.detached || active.retry !== retry) return
      if (active.stopRequested && this.#isRemote(thread.projectId)) {
        this.#notice(thread.id, turnId, (error as Error).message)
        this.#endTurn(active, { status: 'interrupted', reason: null })
        return
      }
      this.#endTurn(active, failedTurn(error))
    }
  }

  #stopRetry(active: ActiveThread) {
    const retry = active.retry
    if (!active.turnId || retry?.phase !== 'waiting') return false
    this.#endTurn(active, { status: 'failed', error: retry.error, failure: retry.failure })
    return true
  }

  wake(threadId: string) {
    const active = this.#active.get(threadId)
    if (this.#shuttingDown || active?.turnId || (active?.stopRequested && !active.mailBoundary)) return false
    if (typeof active?.stopRequested === 'object') {
      active.stopRequested.wake = true
      return false
    }
    const boundary = active?.mailBoundary ?? this.store.mailBoundary(threadId)
    if (!this.orchestration || (!boundary && !this.orchestration.hasMail(threadId))) return false
    const thread = this.store.get(threadId)
    if (!thread || this.#closing.has(thread.projectId) || !this.#canContinue(thread)) return false
    if (boundary && !this.orchestration.hasMail(threadId, boundary)) return false
    const empty: OutgoingMessage = {
      text: '',
      cards: [],
      pick: null,
      images: [],
      agentImages: [],
      context: null,
      contextSummary: null,
      from: null,
    }
    try {
      void this.#startTurn(this.#activate(thread), empty, null).catch(() => {})
      return true
    } catch {
      return false
    }
  }

  #track(work: Promise<void>) {
    this.#background.add(work)
    void work.finally(() => this.#background.delete(work))
    return work
  }

  #notice(threadId: string, turnId: string, text: string) {
    this.#append(threadId, {
      kind: 'item',
      itemId: `notice:${randomUUID()}`,
      turnId,
      data: { type: 'notice', tone: 'warning', text },
    })
  }

  #unrecordedNotice(threadId: string, turnId: string, error: unknown) {
    const text = copyOf(conversationsCopy).checkpointFailed(checkpointHint(error))
    this.#notice(threadId, turnId, withDetail(text, error instanceof Error ? error.message : String(error)))
  }

  async #finalize(threadId: string, turnId: string, recording: TurnRecording) {
    try {
      const finished = await (this.#checkpoints as Checkpoints).finish(recording)
      const changes = await this.#withPluginChanges(threadId, turnId, finished)
      this.#append(threadId, { kind: 'turn', itemId: turnId, turnId, data: { type: 'changes', ...changes } })
    } catch (error) {
      this.#notice(threadId, turnId, withDetail(copyOf(conversationsCopy).undoPrepareFailed, (error as Error).message))
    }
  }

  async #finalizeRemote(thread: ThreadRecord, turnId: string) {
    if (this.#remoteStore.removedProject(thread.projectId)) return
    try {
      const changes = await (this.#remote as RemoteThreadSource).turnChanges(thread, turnId)
      if (this.#remoteStore.removedProject(thread.projectId) || (!changes.files.length && !changes.plugins.length))
        return
      this.#append(thread.id, {
        kind: 'turn',
        itemId: turnId,
        turnId,
        data: { type: 'changes', files: changes.files, ownerEdits: [], plugins: changes.plugins },
      })
    } catch (error) {
      if (!this.#remoteStore.removedProject(thread.projectId))
        this.#notice(
          thread.id,
          turnId,
          withDetail(copyOf(conversationsCopy).undoPrepareFailed, (error as Error).message),
        )
    }
  }

  #remoteTurn(turnId: string) {
    if (!this.#remote || this.#checkpoints?.get(turnId)) return null
    const threadId = this.store.threadOfTurn(turnId)
    const thread = threadId ? this.store.get(threadId) : null
    if (!thread || !this.#isRemote(thread.projectId)) return null
    this.checkAccess(thread, true)
    return thread
  }

  async #withPluginChanges(threadId: string, turnId: string, finished: FinishedChanges) {
    const checkpoints = this.#checkpoints as Checkpoints
    const record = checkpoints.get(turnId)
    if (!this.#pluginTurns || !record) return { ...finished, plugins: [] }
    const reports = await this.#pluginTurns.describe(record.projectId, threadId, turnId).catch(() => [])
    const plugins: PluginTurnChange[] = reports.flatMap((answer) =>
      answer.report?.changed
        ? [{ plugin: answer.plugin, name: answer.name, summary: answer.report.summary, items: answer.report.items }]
        : [],
    )
    const changes = checkpoints.attachPlugins(turnId, plugins, pluginFilesOf(reports))
    return { ...changes, plugins }
  }

  async #finalizeUnrecorded(record: CheckpointRecord, workTree: string) {
    try {
      const finished = await (this.#checkpoints as Checkpoints).finishUnrecorded(record, workTree, {
        keepUnverified: this.store.get(record.threadId)?.provider === 'antigravity',
      })
      const changes = await this.#withPluginChanges(record.threadId, record.turnId, finished)
      this.#append(record.threadId, {
        kind: 'turn',
        itemId: record.turnId,
        turnId: record.turnId,
        data: { type: 'changes', ...changes },
      })
    } catch (error) {
      this.#notice(
        record.threadId,
        record.turnId,
        withDetail(copyOf(conversationsCopy).undoPrepareFailed, (error as Error).message),
      )
    }
  }

  #image(active: ActiveThread, image: ToolImageData) {
    if (active.detached) return null
    return this.#saveImage(image)
  }

  #sink(active: ActiveThread): AgentSink {
    return {
      item: (itemId, item, streaming = false) => this.#item(active, itemId, item, streaming),
      toolConflict: (itemId) => active.recording?.recorder.toolConflict(itemId),
      image: (image) => this.#image(active, image),
      approval: (itemId, request, signal) => this.#approval(active, itemId, request, signal),
      providerSession: (sessionId) => {
        if (active.detached) return
        this.store.setProviderSession(active.thread.id, sessionId)
        active.thread.providerSessionId = sessionId
      },
      providerModel: (sessionId, model) => {
        const thread = active.thread
        if (active.detached || thread.providerSessionId !== sessionId) return
        if (thread.provider !== 'antigravity' || thread.model !== AGY_DEFAULT_MODEL) return
        thread.model = model
        this.store.updateSettings(thread.id, thread)
        this.#publish(thread.id)
      },
      predictionInvalidated: (turnId) => {
        if (active.prediction?.turnId !== turnId) return
        const { result } = active.prediction
        active.prediction = undefined
        if (result) this.#hub.publish({ type: 'prediction-cleared', threadId: active.thread.id, turnId })
      },
      turnEnded: (outcome, requestId) => {
        const current = active.retry ? active.retry.requestId : active.turnId
        if (active.retry?.phase === 'waiting' || active.starting || (requestId && current !== requestId)) return
        this.#endTurn(active, outcome)
      },
    }
  }

  async prediction(threadId: string, turnId: string) {
    const active = this.#active.get(threadId)
    const offer = active?.prediction
    if (!active || !offer || offer.turnId !== turnId) return null
    const remaining = () => 15000 - (this.#now() - active.idleSince)
    const current = () =>
      active.prediction === offer &&
      !active.detached &&
      !active.turnId &&
      active.lastTurnId === turnId &&
      remaining() > 0 &&
      !active.approvals.size &&
      !active.queued.length &&
      !active.steer &&
      !this.#shuttingDown &&
      this.#predictions() &&
      this.#canContinue(active.thread) &&
      this.threadAccess(active.thread) === 'current' &&
      this.store.get(threadId)?.archivedAt === null
    if (!current()) return null
    const generate = async () => {
      const reply = this.store.turnReply(threadId, turnId)
      if (!reply || !canSuggest(reply)) return null
      const { provider, codexLocal } = active.thread
      const result =
        provider === 'antigravity' || provider === 'pi' || (provider === 'codex' && codexLocal)
          ? suggestedStep(reply)
          : await active.session.predict?.(turnId, current)
      return cleanPrediction(result ?? null, offer.message)
    }
    offer.result ??= withTimeout(generate(), Math.min(8000, remaining()), 'prediction').catch(() => {
      if (active.prediction === offer) this.#discardPrediction(active)
      return null
    })
    const text = await offer.result
    if (!text || !current()) return null
    if (
      (active.thread.provider === 'codex' || active.thread.provider === 'claude') &&
      !active.session.predictionCurrent?.(turnId)
    ) {
      this.#discardPrediction(active)
      return null
    }
    return text
  }

  #provider(id: ProviderId) {
    const provider = this.#providers.get(id)
    if (!provider) throw new ThreadError(400, copyOf(conversationsCopy).unsupported(id))
    return provider
  }

  #requireEnabled(id: ProviderId) {
    if (!this.#enabled(id)) throw new ThreadError(409, providerDisabledMessage(id))
  }

  #activate(thread: ThreadRecord) {
    const existing = this.#active.get(thread.id)
    if (existing) return existing
    const project = this.#resolve(thread.projectId)
    const base = this.#provider(thread.provider)
    const provider = thread.codexLocal ? base.localCodex : base
    if (!provider || (thread.codexLocal && this.#isRemote(thread.projectId)))
      throw new ThreadError(409, copyOf(codexCopy).localOnly)
    const remote = this.#remote?.owns(thread.projectId) ? this.#remote : null
    const place = remote ? remote.place(thread.id) : null
    if (remote && (thread.provider !== 'codex' || thread.worktree))
      throw new ThreadError(409, copyOf(conversationsCopy).remoteCodexOnly)
    const cwd = place?.workDir ?? thread.worktree?.dir ?? project.dir
    if (thread.worktree && !existsSync(cwd)) throw new ThreadError(409, copyOf(conversationsCopy).worktreeGone(cwd))
    const worktree: WorktreePlace | null = thread.worktree
      ? { branch: thread.worktree.branch, dir: cwd, mainDir: project.dir }
      : null
    const sources = remote ? [] : this.#agentSources()
    const inUse = new Set([...this.#active.values()].flatMap((each) => (each.skillsDir ? [each.skillsDir] : [])))
    const skills = remote ? null : this.#skillsFor(sources, thread.language, inUse)
    const mcpServers = remote
      ? remote.servers(thread.id, project.id, thread.language)
      : (this.#tools?.serversFor(thread.id, project.id, thread.language) ?? [])
    const active: ActiveThread = {
      thread,
      cwd,
      skillsDir: skills?.pluginDir ?? null,
      session: undefined as unknown as AgentSession,
      turnId: null,
      lastTurnId: null,
      pending: new Map(),
      snapshots: new Map(),
      flushTimer: null,
      approvals: new Set(),
      detached: false,
      idleSince: this.#now(),
      lastWriteAt: 0,
      starting: false,
      stopRequested: false,
      mailBoundary: this.store.mailBoundary(thread.id),
      recording: null,
      unrecorded: null,
      finalizing: null,
      turnStart: Promise.resolve(),
      steer: null,
      queued: [],
      quiet: false,
      recovering: false,
      retry: null,
      pendingMail: null,
      turnCards: [],
      servers: new Set(mcpServers.map((server) => server.name)),
      ...this.#remoteTools(thread.projectId),
    }
    const context = {
      threadId: thread.id,
      cwd,
      providerSessionId: thread.providerSessionId,
      codexLocalOnly: thread.codexLocalOnly,
      resume: this.store.hasTurns(thread.id),
      model: thread.model,
      permissionMode: thread.permissionMode,
      mcpServers,
      language: thread.language,
      skills,
      sink: this.#sink(active),
    }
    active.session =
      remote && place
        ? provider.open({
            ...context,
            instructions: remote.instructions(project.id, thread.language),
            readDirs: [],
            remote: place,
          })
        : provider.open({
            ...context,
            mcpToolAllowed: async (server, name) => {
              if (!active.servers.has(server) || !this.#tools?.toolsFor || this.#tools.listFailed?.(thread.id, server))
                return false
              const lists = await this.#tools.toolsFor(thread.id, project.id, [server], new Set())
              const list = lists.get(server)
              return list?.ok === true && list.tools.has(name)
            },
            instructions: agentInstructions({
              language: thread.language,
              threadId: thread.id,
              windows: this.#windows?.() ?? [],
              sources,
              engine: this.#readEngineProject(project.dir)?.engine ?? null,
              worktree,
            }),
            readDirs: [this.#threadFiles?.dirFor(thread.id)].filter((dir): dir is string => Boolean(dir)),
          })
    this.#active.set(thread.id, active)
    return active
  }

  checkContinuation(thread: ThreadRecord, turnId?: string) {
    this.#requireOpen(thread.projectId)
    this.#requireEnabled(thread.provider)
    const active = this.#active.get(thread.id)
    if (active?.steer) throw new ThreadError(409, STEER_BUSY_MESSAGE())
    if (
      active?.queued.length ||
      active?.approvals.size ||
      (turnId
        ? active?.turnId !== turnId || active.starting !== 'continuation' || active.stopRequested
        : active?.turnId)
    )
      throw new ThreadError(409, TURN_BUSY_MESSAGE())
  }

  #requireOpen(projectId: string) {
    if (this.#shuttingDown) throw new ThreadError(409, SHUTDOWN_REASON())
    if (this.#closing.has(projectId)) throw new ThreadError(409, PROJECT_CLOSING_MESSAGE())
  }

  async open(input: OpenThreadInput, subtask: boolean) {
    if (delegatedProject(input.projectId) || input.id?.startsWith(delegatedPrefix)) {
      if (
        !input.delegated ||
        !input.id?.startsWith(delegatedPrefix) ||
        !input.projectId.startsWith(`remote~${input.id}~`)
      )
        throw unverifiedTask()
    }
    this.#requireOpen(input.projectId)
    const project = this.#resolve(input.projectId)
    const provider = this.#provider(input.provider)
    this.#requireEnabled(input.provider)
    if (this.#isRemote(input.projectId) && (subtask || input.worktree || input.parentId))
      throw new ThreadError(409, copyOf(conversationsCopy).remoteNoSubtasks)
    await this.#requireRemoteReady(input.projectId, input.provider)
    this.#requireOpen(input.projectId)
    this.#requireRemoteAccess(input.projectId)
    const message = {
      ...this.#prepare({ text: input.text, images: input.images, cards: input.cards }, input.from),
      delegated: subtask,
    }
    const thread = this.store.create({
      ...(input.id ? { id: input.id } : {}),
      projectId: project.id,
      provider: input.provider,
      model: input.model,
      permissionMode: input.permissionMode,
      traits: input.traits,
      title: (input.title && clampTitle(input.title)) || threadTitle(input.text, input.cards?.[0]),
      titleSource: input.title && clampTitle(input.title) ? 'agent' : 'rule',
      providerSessionId: provider.newSessionId(),
      parentId: input.parentId,
      worktree: input.worktree ?? null,
      audience: input.audience ?? null,
      language:
        input.language ?? (input.parentId ? this.store.get(input.parentId)?.language : undefined) ?? this.#language(),
      now: this.#now(),
    })
    const origin = input.parentId ?? input.from?.threadId
    if (
      origin &&
      input.provider === 'codex' &&
      !input.delegated &&
      !this.#isRemote(input.projectId) &&
      this.store.get(origin)?.codexLocal
    )
      this.store.setCodexSource(thread, true)
    const record = subtask
      ? this.store.createSubtask({
          threadId: thread.id,
          isolation: input.isolation ?? 'shared',
          handOff: input.handOff ?? null,
          now: this.#now(),
        })
      : null
    this.#publish(thread.id)
    if (input.parentId) this.#publish(input.parentId)
    await this.#startTurn(this.#activate(thread), message, null, input.delegated)
    return { thread: this.summary(this.get(thread.id)), subtask: record }
  }

  async create(projectId: string, body: CreateThreadBody) {
    this.#requireOpen(projectId)
    if (delegatedProject(projectId)) throw unverifiedTask()
    const project = this.#resolve(projectId)
    const provider = this.#provider(body.provider)
    this.#requireEnabled(body.provider)
    await this.#requireRemoteReady(projectId, body.provider)
    const language = this.#language()
    const prechecked = await this.#precheck(project.id, body.cards ?? [], language)
    if (body.codexLocal && (!provider.localSelected || this.#isRemote(project.id)))
      throw new ThreadError(409, copyOf(codexCopy).localStale)
    this.#requireOpen(projectId)
    this.#requireRemoteAccess(projectId)
    const traits: ModelTraits = {
      effort: body.effort ?? null,
      fast: body.fast ?? false,
      ultracode: body.ultracode ?? false,
    }
    const thread = this.store.create({
      projectId: project.id,
      provider: body.provider,
      model: body.model,
      permissionMode: body.permissionMode,
      traits,
      title: threadTitle(body.text, body.cards?.[0]),
      providerSessionId: provider.newSessionId(),
      language: this.#language(),
      now: this.#now(),
    })
    if (body.codexLocal) this.store.setCodexSource(thread, true)
    if (body.remember === true) {
      this.store.remember({
        provider: body.provider,
        model: body.model,
        permissionMode: body.permissionMode,
        ...(body.effort === undefined ? {} : { effort: traits.effort }),
      })
    }
    this.#publish(thread.id)
    const opening = { text: body.text, cards: (body.cards ?? []).map((card) => card.title).filter(Boolean) }
    for (const observe of this.createObservers) observe(thread, opening)
    try {
      const sent = await this.send(thread.id, body, {
        codexLocal: body.codexLocal,
        ...(thread.language === language ? { prechecked } : {}),
      })
      return sent.thread
    } catch (error) {
      if (error instanceof CardsBlocked && this.threadAccess(thread) === 'current' && !this.store.hasTurns(thread.id)) {
        this.store.delete(thread.id)
        this.bus.end(thread.id)
        this.#hub.publish({ type: 'thread-deleted', threadId: thread.id, projectId: thread.projectId })
      }
      throw error
    }
  }

  async #precheck(projectId: string, cards: readonly HandoffCardInput[], language: Language) {
    const checked = new Map<HandoffCardInput, FreshCard>()
    for (const card of cards) {
      if (!this.#cards || !card.source || !isAssetSource(card.source)) continue
      const now = await this.#cards.fresh(projectId, card.source, language)
      if (!now.ok && !now.gone) throw new CardsBlocked(409, copyOf(assetCardsCopy).notSent(card.title, now.error))
      checked.set(card, now)
    }
    return checked
  }

  #prepare(input: MessageInput, from: ThreadSender | null = null): OutgoingMessage {
    const agentImages: AgentImage[] = []
    const attach = (uploads: UploadImage[] | undefined) => {
      const saved: ToolImage[] = []
      for (const upload of uploads ?? []) {
        const mimeType = upload.mimeType.toLowerCase()
        if (!IMAGE_TYPES[mimeType] || mimeType === 'image/gif') throw new ThreadError(400, IMAGE_TYPE_MESSAGE())
        const stored = this.#saveImage({ mimeType, data: upload.data, caption: null })
        if (stored) saved.push(stored)
        agentImages.push({ mimeType, data: upload.data, path: stored ? (this.#media?.path(stored) ?? null) : null })
      }
      return saved
    }
    const images = attach(input.images)
    const cards = (input.cards ?? []).map((card) => {
      const firstImage = agentImages.length + 1
      return outgoingCard(card, attach(card.images), firstImage, agentImages.length + 1 - firstImage)
    })
    const text = input.text.trim()
    if (!text && !cards.some((card) => card.shown.text)) throw new ThreadError(400, EMPTY_MESSAGE())
    const context = input.context?.trim() || null
    const contextSummary = context ? input.contextSummary?.trim() || null : null
    return { text, cards, pick: input.pick ?? null, images, agentImages, context, contextSummary, from }
  }

  async #toolNames(thread: ThreadRecord, texts: readonly string[], check: ReadonlySet<string>) {
    const unchanged = { rewrite: (text: string) => text, servers: [] as string[], lists: new Map<string, ToolList>() }
    if (this.#isRemote(thread.projectId)) return this.#remoteToolNames(thread, texts)
    const tools = this.#tools
    if (!tools?.toolsFor) return unchanged
    const known = new Set(tools.serversFor(thread.id, thread.projectId, thread.language).map((server) => server.name))
    const servers = [...new Set(texts.flatMap((text) => toolRefs(text, known)).map((ref) => ref.server))]
    if (!servers.length) return unchanged
    const lists = await tools.toolsFor(thread.id, thread.projectId, servers, check)
    const provider = this.#provider(thread.provider)
    return {
      servers,
      lists,
      rewrite: (text: string) =>
        rewriteToolRefs(text, known, lists, (server, tool) => mcpToolName(provider, server, tool)),
    }
  }

  #remoteToolNames(thread: ThreadRecord, texts: readonly string[]) {
    const known = new Set([ASSETS_PLUGIN_ID])
    const used = texts.some((text) => toolRefs(text, known).length > 0)
    const lists = new Map<string, ToolList>([[ASSETS_PLUGIN_ID, { ok: true, tools: new Set(BRIDGED_ASSET_TOOLS) }]])
    const provider = this.#provider(thread.provider)
    return {
      servers: used ? [REMOTE_MCP_NAME] : [],
      lists,
      rewrite: (text: string) =>
        rewriteToolRefs(text, known, lists, (_server, tool) =>
          mcpToolName(provider, REMOTE_MCP_NAME, `${BRIDGED_ASSET_PREFIX}${tool}`),
        ),
    }
  }

  async #freshCard(thread: ThreadRecord, card: HandoffCardInput, known?: FreshCard): Promise<HandoffCardInput> {
    const say = assetCardsAgentText[thread.language]
    const cards = this.#cards as FreshCards
    if (card.source) {
      const now = known ?? (await cards.fresh(thread.projectId, card.source, thread.language))
      if (now.ok) return { ...card, text: now.text }
      if (now.gone) return { ...card, text: say.gone(card.title, String(card.source.params[ASSET_ITEM_KEY])) }
      throw new CardsBlocked(409, copyOf(assetCardsCopy).notSent(card.title, now.error))
    }
    const ids = sourcesOf(card).filter(isAssetSource)
    const found = await Promise.all(ids.map((source) => cards.fresh(thread.projectId, source, thread.language)))
    if (found.every((now) => now.ok)) {
      const texts = found.map((now) => (now.ok ? now.text : ''))
      return { ...card, ...(ids.length === 1 ? { source: ids[0] } : {}), text: texts.join('\n\n') }
    }
    const notes = found.flatMap((now) => (now.ok ? [] : [say.stale(card.title, now.error)]))
    return { ...card, text: [card.text, ...notes].join('\n\n') }
  }

  async #checkCards(
    thread: ThreadRecord,
    cards: readonly HandoffCardInput[],
    prechecked?: ReadonlyMap<HandoffCardInput, FreshCard>,
  ) {
    const none = {
      cards: [] as HandoffCardInput[],
      rewrite: (text: string) => text,
      assets: new Set<number>(),
      stale: false,
    }
    if (!cards.length || !this.#cards) return { ...none, cards: [...cards] }
    const assets = new Set<number>()
    const fresh: HandoffCardInput[] = []
    const remote = this.#isRemote(thread.projectId)
    for (const [index, card] of cards.entries()) {
      if (!sourcesOf(card).some(isAssetSource)) {
        if (remote && toolRefs(card.text, new Set([ASSETS_PLUGIN_ID])).length) assets.add(index)
        fresh.push(card)
        continue
      }
      assets.add(index)
      fresh.push(await this.#freshCard(thread, card, prechecked?.get(card)))
    }
    if (!assets.size) return { ...none, cards: fresh }
    const windows = remote
      ? new Set<string>()
      : new Set(fresh.flatMap((card, index) => (assets.has(index) && card.source ? [card.source.window] : [])))
    const tools = await this.#toolNames(
      thread,
      fresh.filter((_, index) => assets.has(index)).map((card) => card.text),
      windows,
    )
    const copy = copyOf(assetCardsCopy)
    for (const window of windows) {
      const list = tools.lists.get(window)
      if (list && !list.ok) {
        const plugin = this.#tools?.pluginOf?.(`${window}/`)
        throw new CardsBlocked(409, copy.toolsDown(plugin ? localized(plugin.name) : window, list.error))
      }
    }
    const active = this.#active.get(thread.id)
    const stale = tools.servers.some(
      (server) =>
        (this.#tools?.listFailed?.(thread.id, server) ?? false) || (active ? !active.servers.has(server) : false),
    )
    return { cards: fresh, rewrite: tools.rewrite, assets, stale }
  }

  async #rebuild(threadId: string) {
    const active = this.#active.get(threadId)
    if (!active) return
    if (active.turnId || active.steer || active.approvals.size)
      throw new CardsBlocked(409, copyOf(assetCardsCopy).afterTurn)
    this.#detach(active)
    await active.session.close().catch(() => {})
  }

  #canUseCards(thread: ThreadRecord) {
    try {
      return this.#isRemote(thread.projectId) && this.#remote?.blocked(thread.projectId, thread.id) === null
    } catch {
      return false
    }
  }

  hasDeliveredAsset(threadId: string, id: string) {
    const thread = this.store.get(threadId)
    if (!thread || !this.#canUseCards(thread)) return false
    return this.store
      .threadItems(threadId)
      .some(
        ({ item }) =>
          item.type === 'user' &&
          !item.from &&
          item.cardsDelivered === true &&
          (!item.steer || item.steer === 'delivered') &&
          item.cards?.some(({ source }) => source?.window === ASSETS_PLUGIN_ID && source.params[ASSET_ITEM_KEY] === id),
      )
  }

  #cardReceipt(active: ActiveThread, turnId: string, message: OutgoingMessage, confirm: () => void) {
    const { thread, retry } = active
    if (
      message.from ||
      !this.#isRemote(thread.projectId) ||
      !message.cards.some(({ shown }) => shown.source?.window === ASSETS_PLUGIN_ID)
    )
      return {}
    let settled = false
    return {
      onAccepted: () => {
        if (settled) return
        settled = true
        if (
          this.#active.get(thread.id) === active &&
          !active.detached &&
          !active.stopRequested &&
          active.turnId === turnId &&
          active.retry === retry &&
          this.#canUseCards(thread)
        )
          confirm()
      },
    }
  }

  async #recheck(thread: ThreadRecord, cards: readonly HandoffCard[]) {
    if (!this.#cards) return null
    const sources = cards.flatMap((card) =>
      sourcesOf(card)
        .filter(isAssetSource)
        .map((source) => ({ source, title: card.title })),
    )
    if (!sources.length) return null
    const say = assetCardsAgentText[thread.language]
    const parts: string[] = []
    const verified = new Set<string>()
    const seen = new Set<string>()
    for (const { source, title } of sources) {
      const id = AssetId.safeParse(source.params[ASSET_ITEM_KEY])
      if (id.success) {
        if (seen.has(id.data)) continue
        seen.add(id.data)
      }
      const now = await this.#cards.fresh(thread.projectId, source, thread.language).catch((error: Error) => ({
        ok: false as const,
        error: error.message,
        gone: false,
      }))
      if (now.ok && id.success) verified.add(id.data)
      parts.push(now.ok ? now.text : say.unverified(title, id.data ?? '', now.error))
    }
    const tools = await this.#toolNames(thread, parts, new Set(sources.map(({ source }) => source.window))).catch(
      () => null,
    )
    const text = [say.rechecked, ...parts.map((part) => (tools ? tools.rewrite(part) : part))].join('\n\n')
    return { verified, text }
  }

  #saveImage(image: ToolImageData) {
    if (!this.#media) return null
    try {
      return this.#media.save(image)
    } catch {
      return null
    }
  }

  async send(
    threadId: string,
    input: string | MessageInput,
    options: {
      delegated?: DelegatedTurn
      steer?: boolean
      from?: ThreadSender | null
      codexLocal?: boolean
      prechecked?: ReadonlyMap<HandoffCardInput, FreshCard>
      verifySource?: () => void
      recovery?: InputRecovery
      continuation?: Continuation
    } = {},
  ): Promise<SendResult> {
    if (threadId.startsWith(delegatedPrefix) && !options.delegated) throw unverifiedTask()
    const before = this.get(threadId)
    this.#requireOpen(before.projectId)
    this.#requireEnabled(before.provider)
    this.#requireRemoteAccess(before.projectId, before.id)
    const recovery = options.recovery
    const generation = this.#disabledAt.get(before.provider)
    if (recovery && (options.from || this.currentTurn(threadId) || recovery.turnId !== this.#recoveryTurn(before)))
      throw new ThreadError(409, copyOf(conversationsCopy).staleRecovery)
    const continuation = options.continuation
    if (continuation) {
      continuation.verify()
      await continuation.ready()
      this.#requireOpen(before.projectId)
    }
    const given = typeof input === 'string' ? { text: input } : input
    const checked = await this.#checkCards(before, given.cards ?? [], options.prechecked)
    let history: StoredItem[] | undefined
    let through = 0
    let rechecked: RecheckedAssets | null = null
    if (recovery && this.#cards) {
      history = this.store.threadItems(threadId)
      const cards: HandoffCard[] = []
      for (const { item, turnId, seq } of history) {
        through = Math.max(through, seq)
        if (turnId === recovery.turnId && recoveryUser(item))
          cards.push(...(item.cards ?? (item.card ? [item.card] : [])))
      }
      rechecked = await this.#recheck(before, cards)
    }
    if (checked.stale) this.checkAccess(before, true)
    if (checked.stale || this.#rescoped(before.id, before.projectId)) await this.#rebuild(threadId)
    const thread = this.get(threadId)
    this.#requireOpen(thread.projectId)
    this.#requireEnabled(thread.provider)
    this.#requireRemoteAccess(thread.projectId, thread.id)
    if (generation !== this.#disabledAt.get(before.provider))
      throw new ThreadError(409, providerDisabledMessage(before.provider))
    if (
      recovery &&
      (before.projectId !== thread.projectId ||
        before.provider !== thread.provider ||
        before.providerSessionId !== thread.providerSessionId ||
        before.model !== thread.model ||
        before.permissionMode !== thread.permissionMode)
    )
      throw new ThreadError(409, copyOf(conversationsCopy).staleRecovery)
    continuation?.verify()
    options.verifySource?.()
    if (thread.codexLocalOnly && options.from && !this.store.get(options.from.threadId)?.codexLocal)
      throw new ThreadError(409, copyOf(codexCopy).localOnly)
    const expected = this.#recoveryTurn(thread)
    if (
      recovery?.turnId !== expected ||
      (recovery && this.currentTurn(threadId)) ||
      (options.from && this.#paused(thread))
    ) {
      throw new ThreadError(409, copyOf(conversationsCopy).staleRecovery)
    }
    if (options.codexLocal !== undefined && thread.provider === 'codex' && !this.#isRemote(thread.projectId)) {
      const local = options.codexLocal
      if (
        (local || thread.codexLocalOnly) &&
        !thread.providerSessionId &&
        this.store.lastTurn(threadId)?.outcome === 'completed'
      )
        throw new ThreadError(409, copyOf(codexCopy).localHistory)
      const existing = this.#active.get(threadId)
      if (existing?.turnId && local !== !!existing.thread.codexLocal) throw new ThreadError(409, TURN_BUSY_MESSAGE())
      if (!existing?.turnId && local !== !!thread.codexLocal) {
        if (existing) {
          if (existing.steer || existing.queued.length || existing.approvals.size)
            throw new ThreadError(409, TURN_BUSY_MESSAGE())
          this.#detach(existing)
          this.#track(existing.session.close().catch(() => {}))
        }
        this.store.setCodexSource(thread, local)
      }
    }
    const active = this.#activate(thread)
    if (active.starting === 'continuation') throw new ThreadError(409, TURN_BUSY_MESSAGE())
    this.#stopRetry(active)
    if (active.turnId && (!options.steer || active.recovering || active.session.retryingInput))
      throw new ThreadError(409, TURN_BUSY_MESSAGE())
    if (active.turnId && active.steer) throw new ThreadError(409, STEER_BUSY_MESSAGE())
    const body = checked.cards.length ? { ...given, cards: checked.cards } : given
    const message = this.#prepare(body, options.from ?? null)
    if (continuation) message.continuation = continuation
    for (const [index, card] of message.cards.entries())
      if (checked.assets.has(index)) card.prompt.text = checked.rewrite(card.prompt.text)
    if (recovery) {
      if (!history) history = this.store.threadItems(threadId)
      else if (this.store.hasNewItems(threadId, through)) {
        history = this.store.threadItems(threadId)
        if (
          history.some(({ seq, turnId, item }) => seq > through && turnId === recovery.turnId && item.type === 'user')
        )
          throw new ThreadError(409, copyOf(conversationsCopy).staleRecovery)
      }
      const result = recoveryPrompt(history, recovery, body, thread.language, rechecked)
      if (result.error) throw new RecoveryBlocked(409, result.error)
      message.recoveryPrompt = result.prompt
    }
    if (!options.from && !continuation) this.store.act(threadId, this.#now())
    if (thread.archivedAt !== null) {
      this.store.setArchived(threadId, null)
      active.thread.archivedAt = null
      this.#publish(threadId)
    }
    if (active.turnId) {
      this.#steer(active, message)
      return { thread: this.summary(this.get(threadId)), delivery: 'steer' }
    }
    active.returningToDfs = options.codexLocal === false && !!active.thread.codexLocalOnly
    await this.#startTurn(active, message, null, options.delegated)
    return { thread: this.summary(this.get(threadId)), delivery: 'turn' }
  }

  #remoteTools(projectId: string) {
    const access = this.#remote?.owns(projectId) ? this.#remote.scopes(projectId) : null
    return { scopes: access ? [...access.scopes].sort().join(',') : null, blockedPlugins: access?.blockedPlugins ?? '' }
  }

  #rescoped(threadId: string, projectId: string) {
    const active = this.#active.get(threadId)
    const { scopes, blockedPlugins } = this.#remoteTools(projectId)
    if (!active || scopes === null || (scopes === active.scopes && blockedPlugins === active.blockedPlugins))
      return false
    return !(active.turnId || active.approvals.size || active.steer || active.queued.length)
  }

  #told(active: ActiveThread, message: OutgoingMessage): { start: string | null; note: string | null } {
    const thread = active.thread
    if (active.scopes === null) return { start: null, note: null }
    if (!thread.providerSessionId || message.recoveryPrompt || !this.store.hasTurns(thread.id)) {
      this.#toldScopes.set(thread.id, active.scopes)
      return { start: active.scopes, note: null }
    }
    if (this.#remoteTools(thread.projectId).scopes !== active.scopes) return { start: null, note: null }
    const told = this.#toldScopes.get(thread.id) ?? this.store.toldScopes(thread.id)
    if (told !== null) this.#toldScopes.set(thread.id, told)
    return { start: null, note: told === active.scopes ? null : active.scopes }
  }

  queue(threadId: string, text: string, from: ThreadSender) {
    if (threadId.startsWith(delegatedPrefix)) throw unverifiedTask()
    const thread = this.get(threadId)
    this.#requireOpen(thread.projectId)
    this.#requireEnabled(thread.provider)
    this.#requireRemoteAccess(thread.projectId, thread.id)
    const active = this.#activate(thread)
    if (active.starting === 'continuation') throw new ThreadError(409, TURN_BUSY_MESSAGE())
    if (this.#paused(thread)) throw new ThreadError(409, copyOf(conversationsCopy).staleRecovery)
    if (thread.codexLocalOnly && !this.store.get(from.threadId)?.codexLocal)
      throw new ThreadError(409, copyOf(codexCopy).localOnly)
    const message = this.#prepare({ text }, from)
    if (!active.turnId) {
      void this.#startTurn(active, message, null).catch(() => {})
      return 'turn' as const
    }
    active.queued.push(message)
    return 'queued' as const
  }

  async #startTurn(
    active: ActiveThread,
    message: OutgoingMessage,
    steer: PendingSteer | null,
    delegated?: DelegatedTurn,
  ) {
    const thread = active.thread
    if (thread.id.startsWith(delegatedPrefix) && !delegated) throw unverifiedTask()
    const beforeSend = this.#beforeSend(thread)
    const turnId = delegated?.turn ?? `turn_${randomUUID()}`
    this.#discardPrediction(active)
    active.turnId = turnId
    active.recovering = Boolean(message.recoveryPrompt)
    active.starting = message.continuation ? 'continuation' : true
    active.stopRequested = false
    let started = () => {}
    active.turnStart = new Promise<void>((resolve) => {
      started = resolve
    })
    try {
      await this.#requireRemoteReady(thread.projectId, thread.provider, thread.id)
      await this.#beginTurn(active, turnId, message, steer, beforeSend, delegated)
    } finally {
      if (active.turnId === turnId && active.starting) {
        if (active.recording && this.#checkpoints) {
          active.finalizing = this.#track(
            this.#checkpoints.finish(active.recording).then(
              () => {},
              () => {},
            ),
          )
          active.recording = null
        }
        active.unrecorded = null
        active.pendingMail = null
        active.turnId = null
        active.starting = false
        active.recovering = false
        active.quiet = false
        if (message.continuation && !active.detached) this.#publish(thread.id)
        this.#notifyWaiters(thread.id)
      }
      started()
    }
  }

  async #beginTurn(
    active: ActiveThread,
    turnId: string,
    message: OutgoingMessage,
    steer: PendingSteer | null,
    beforeSend: () => void,
    delegated?: DelegatedTurn,
  ) {
    const thread = active.thread
    const threadId = thread.id
    const continuation = message.continuation
    await active.finalizing
    await this.#undoing.get(thread.projectId)?.catch(() => {})
    continuation?.verify(turnId)
    if (active.detached || active.turnId !== turnId) return
    const pending = this.#checkpoints?.pendingNote(threadId) ?? this.#remoteNotes.get(threadId) ?? null
    const note = pending
      ? undoNote(pending.turnIds.length, pending.files, pending.plugins, pending.kept, thread.language)
      : null
    const automatic = !message.text && !message.cards.length
    const mail = message.recoveryPrompt
      ? null
      : ((await this.orchestration?.mailFor(threadId, automatic ? active.mailBoundary : 0)) ?? null)
    if (!mail && automatic) return
    if (delegated) await delegated.verify()
    if (active.detached || active.turnId !== turnId) {
      if (continuation) throw new ThreadError(409, TURN_BUSY_MESSAGE())
      return
    }
    this.#requireRemoteAccess(thread.projectId, threadId)
    const told = this.#told(active, message)
    const itemId = `user:${turnId}`
    const user = {
      ...userItem(message, {
        ...(note ? { note } : {}),
        ...(mail ? { subtasks: mail.notes.map(({ resultSeq: _, ...note }) => note) } : {}),
      }),
      ...(told.start ? { toldScopes: told.start } : {}),
    }
    let delivered = user
    const confirm = (extra: { cardsDelivered?: true; toldScopes?: string; subtasks?: SubtaskNote[] }) => {
      delivered = { ...delivered, ...extra }
      this.#append(threadId, { kind: 'item', itemId, turnId, data: delivered })
    }
    const commit = () => {
      if (!automatic && !active.stopRequested && active.mailBoundary) {
        this.store.resumeMail(threadId)
        active.mailBoundary = 0
      }
      this.orchestration?.turnStarting(thread)
      if (continuation) this.store.act(threadId, this.#now())
      this.#append(threadId, { kind: 'item', itemId, turnId, data: user })
      this.#append(threadId, { kind: 'turn', itemId: turnId, turnId, data: { type: 'started' } })
      this.store.touch(threadId, this.#now())
      this.#publish(threadId)
    }
    if (!continuation) commit()
    let recording: TurnRecording | null = null
    let unrecorded: unknown = null
    if (this.#checkpoints && !this.#isRemote(thread.projectId)) {
      try {
        recording = await this.#checkpoints.begin({
          threadId,
          turnId,
          projectId: thread.projectId,
          workTree: active.cwd,
          worktree: thread.worktree?.owner ?? null,
          pluginOf: (item) =>
            thread.provider !== 'antigravity' && item.type === 'tool'
              ? (this.#tools?.pluginOf?.(item.name) ?? null)
              : null,
        })
      } catch (error) {
        unrecorded = error ?? new Error()
      }
    }
    if (active.detached || active.turnId !== turnId) {
      if (recording) this.#track(this.#finalize(threadId, turnId, recording))
      if (continuation) throw new ThreadError(409, TURN_BUSY_MESSAGE())
      return
    }
    active.recording = recording
    active.unrecorded = unrecorded ? { error: unrecorded, wrote: false } : null
    active.turnCards = message.cards.map((card) => card.shown)
    if (continuation && (active.finalizing || recording || unrecorded)) await continuation.ready()
    continuation?.verify(turnId)
    if (active.stopRequested) {
      this.#endTurn(active, { status: 'interrupted', reason: null })
      return
    }
    active.pendingMail = mail ? 'preparing' : null
    if (!continuation) active.starting = false
    try {
      beforeSend()
    } catch (error) {
      if (continuation) throw error
      this.#endTurn(active, failedTurn(error))
      return
    }
    if (message.recoveryPrompt) {
      thread.providerSessionId = null
      this.store.setProviderSession(threadId, null)
    }
    const regranted = told.note ? (this.#remote?.regranted(thread.projectId, thread.language) ?? null) : null
    const cards = this.#cardReceipt(active, turnId, message, () => confirm({ cardsDelivered: true }))
    const noted = regranted ? told.note : null
    let preparing = () => {}
    const waiting = new Promise<void>((resolve) => {
      preparing = resolve
    })
    const start = (batch: SubtaskMail | null) => {
      const accepted = () => {
        batch?.accepted()
        if (batch?.notes.some((note) => note.resultSeq)) confirm({ subtasks: batch.notes })
      }
      if (
        this.#predictions() &&
        !this.#isRemote(thread.projectId) &&
        !delegated &&
        !delegatedSession(thread.id) &&
        !thread.parentId &&
        !thread.audience &&
        !thread.worktree &&
        !batch &&
        !continuation &&
        !steer &&
        message.text &&
        !message.from &&
        !message.delegated &&
        !message.recoveryPrompt &&
        !message.cards.length &&
        !message.pick &&
        !message.context &&
        !message.agentImages.length &&
        canSuggest(message.text)
      )
        active.prediction = { turnId, message: message.text }
      return active.session.startTurn({
        ...(active.prediction && thread.provider === 'claude' ? { promptSuggestions: true } : {}),
        beforeSend: () => {
          beforeSend()
          const origin = continuation?.verify(turnId)
          if (batch) {
            if (active.detached || active.stopRequested || active.turnId !== turnId)
              throw new ThreadError(409, TURN_BUSY_MESSAGE())
            batch.submit()
            active.pendingMail = accepted
          }
          if (origin) {
            user.subtaskOrigin = origin
            commit()
            active.starting = false
          }
        },
        turnId,
        text: [
          regranted,
          note,
          batch?.text,
          message.recoveryPrompt,
          delegated?.question
            ? remoteBridgeText[thread.language].reply(delegated.question, message.text)
            : agentText(message, thread.language),
        ]
          .filter(Boolean)
          .join('\n\n'),
        images: message.agentImages,
        ...(message.recoveryPrompt ? { freshThread: true } : {}),
        ...(steer ? { steerId: steer.id } : {}),
        model: active.thread.model,
        permissionMode: active.thread.permissionMode,
        traits: { effort: active.thread.effort, fast: active.thread.fast, ultracode: active.thread.ultracode },
        onPreparing: continuation ? undefined : preparing,
        onAccepted:
          batch || noted || cards.onAccepted
            ? () => {
                if (
                  active.pendingMail === accepted &&
                  !active.detached &&
                  !active.stopRequested &&
                  active.turnId === turnId
                ) {
                  active.pendingMail = null
                  accepted()
                }
                cards.onAccepted?.()
                if (noted) {
                  this.#toldScopes.set(threadId, noted)
                  confirm({ toldScopes: noted })
                }
              }
            : undefined,
      })
    }
    const submit = start(mail)
    const sending =
      automatic && mail
        ? submit.catch(async (error) => {
            if (
              !(error instanceof StaleMail) ||
              active.detached ||
              active.pendingMail !== 'preparing' ||
              active.turnId !== turnId ||
              active.stopRequested
            )
              throw error
            const remaining = await this.orchestration?.mailFor(threadId, active.mailBoundary)
            if (active.detached || active.turnId !== turnId || active.stopRequested) throw error
            if (!remaining) {
              active.quiet = true
              this.#endTurn(active, { status: 'completed' })
              return false as const
            }
            confirm({ subtasks: remaining.notes.map(({ resultSeq: _, ...note }) => note) })
            return start(remaining)
          })
        : submit
    const starting = sending.then(
      (sent) => {
        if (sent === false) return
        if (continuation && active.starting === 'continuation') throw new ThreadError(409, TURN_BUSY_MESSAGE())
        if (pending) this.#checkpoints?.markNoted(pending.turnIds)
        this.#remoteNotes.delete(threadId)
      },
      (error) => {
        if (continuation && active.starting === 'continuation') throw error
        if (steer && !active.detached && this.#enabled(thread.provider) && !this.#canContinue(thread))
          this.#markSteer(active, steer, 'dropped')
        if (active.turnId === turnId && !active.retry) {
          if (mail && active.stopRequested) this.#endTurn(active, { status: 'interrupted', reason: null })
          else this.#endTurn(active, failedTurn(error), !continuation)
        }
        if (continuation) throw new ThreadError(502, copyOf(conversationsCopy).uncertainAction)
      },
    )
    await Promise.race([starting, waiting])
  }

  #steer(active: ActiveThread, message: OutgoingMessage) {
    this.#discardPrediction(active)
    const id = `steer_${randomUUID()}`
    const steer: PendingSteer = { state: 'pending', id, itemId: `user:${id}`, turnId: active.turnId as string, message }
    active.steer = steer
    this.#flush(active)
    this.#append(active.thread.id, {
      kind: 'item',
      itemId: steer.itemId,
      turnId: steer.turnId,
      data: userItem(message, { steer: 'pending' }),
    })
    this.store.touch(active.thread.id, this.#now())
    const beforeSend = this.#beforeSend(active.thread)
    const deliver = async (): Promise<SteerOutcome> => {
      await active.turnStart
      if (active.detached || active.steer !== steer || active.turnId !== steer.turnId) return 'missed'
      beforeSend()
      return active.session.steer({
        beforeSend,
        steerId: id,
        text: agentText(message, active.thread.language),
        images: message.agentImages,
        ...this.#cardReceipt(active, steer.turnId, message, () => {
          if (active.steer === steer) steer.cardsDelivered = true
        }),
      })
    }
    deliver().then(
      (outcome) => this.#steerSettled(active, steer, outcome),
      () => this.#steerSettled(active, steer, 'unknown'),
    )
  }

  #steerSettled(active: ActiveThread, steer: PendingSteer, outcome: SteerOutcome) {
    if (active.detached || active.steer !== steer) return
    if (outcome === 'delivered') {
      active.steer = null
      if (active.turnId === steer.turnId) active.turnCards.push(...steer.message.cards.map((card) => card.shown))
      this.#markSteer(active, steer, 'delivered')
    } else if (outcome === 'missed' && steer.state === 'pending' && this.#canContinue(active.thread)) {
      steer.state = 'resent'
      this.#markSteer(active, steer, 'resent')
      if (!active.turnId) this.#resend(active, steer)
    } else this.#dropSteer(active)
  }

  #dropSteer(active: ActiveThread) {
    const steer = active.steer
    active.steer = null
    if (steer) this.#markSteer(active, steer, 'dropped')
  }

  #markSteer(active: ActiveThread, steer: PendingSteer, state: SteerState) {
    this.#append(active.thread.id, {
      kind: 'item',
      itemId: steer.itemId,
      turnId: steer.turnId,
      data: userItem(steer.message, {
        steer: state,
        cardsDelivered: state === 'delivered' ? steer.cardsDelivered : undefined,
      }),
    })
  }

  #resend(active: ActiveThread, steer: PendingSteer) {
    active.steer = null
    void this.#startTurn(active, steer.message, steer).catch(() => {
      if (!active.detached) this.#markSteer(active, steer, 'dropped')
    })
  }

  async stopDelegated(threadId: string) {
    if (!delegatedSession(threadId)) throw unverifiedTask()
    const active = this.#active.get(threadId)
    if (active?.thread.projectId.startsWith(`remote~${threadId}~`)) await this.#stopOne(threadId, false)
  }

  #stopTarget(thread: ThreadRecord) {
    const active = this.#active.get(thread.id)
    const target = active?.stopTarget
    if (
      !target ||
      active.detached ||
      active.turnId !== target.turnId ||
      this.#remoteStore.removedProject(thread.projectId)
    )
      return
    if (this.threadAccess({ id: thread.id, projectId: thread.projectId, seq: target.seq }) === 'hidden') return
    return target
  }

  async stop(threadId: string, target?: ThreadStopTarget) {
    const thread = this.get(threadId)
    this.checkAccess(thread, !this.currentTurn(threadId) || this.#remoteStore.removedProject(thread.projectId))
    if (target !== undefined && !sameStopTarget(this.#stopTarget(thread), target))
      throw new ThreadError(409, copyOf(conversationsCopy).staleStop)
    const descendants = this.descendants(threadId)
    if (descendants.length) {
      const parents = new Set(descendants.flatMap(({ parentId }) => parentId ?? []))
      const boundary = this.store.pauseMail([...parents])
      for (const id of parents) {
        const active = this.#active.get(id)
        if (active) active.mailBoundary = boundary
      }
    }
    const running = descendants.filter((child) => this.state(child.id) !== 'idle')
    await Promise.all([this.#stopOne(threadId, false), ...running.map((child) => this.#stopOne(child.id, true))])
  }

  async #stopOne(threadId: string, quiet: boolean) {
    const active = this.#active.get(threadId)
    if (!active || typeof active.stopRequested === 'object') return
    active.queued = []
    active.stopRequested = true
    if (this.#isRemote(active.thread.projectId)) this.#dropSteer(active)
    if (!active.turnId) return
    this.#onStop?.(threadId)
    if (quiet) active.quiet = true
    if (this.#stopRetry(active)) return
    if (active.starting) return
    const stopping = active.mailBoundary ? { wake: false } : null
    if (stopping) active.stopRequested = stopping
    this.#cancelApprovals(active)
    try {
      await active.session.stop()
    } finally {
      if (active.stopRequested === stopping) active.stopRequested = true
    }
    if (stopping?.wake && !active.detached && active.stopRequested === true) this.wake(threadId)
  }

  #requireCheckpoint(turnId: string) {
    const record = this.#checkpoints?.get(turnId)
    if (!this.#checkpoints || !record) throw new ThreadError(404, copyOf(conversationsCopy).noTurnRecord)
    this.checkAccess(this.get(record.threadId), true)
    return { checkpoints: this.#checkpoints, record }
  }

  #latestTurn(threadId: string) {
    const turns = this.store.turnIds(threadId)
    for (let i = turns.length - 1; i >= 0; i--) {
      const record = this.#checkpoints?.get(turns[i])
      if (record?.undoneAt) continue
      if (record?.finishedAt && record.files.length === 0 && record.plugins.length === 0) continue
      return turns[i]
    }
    return null
  }

  #undoBlocked(thread: ThreadRecord, plugins: boolean) {
    const worktree = thread.worktree?.owner ?? null
    for (const active of this.#active.values()) {
      if (active.thread.projectId !== thread.projectId || !active.turnId) continue
      if (plugins || (active.thread.worktree?.owner ?? null) === worktree) return true
    }
    return false
  }

  async turnChanges(turnId: string): Promise<TurnChanges> {
    const remote = this.#remoteTurn(turnId)
    if (remote) {
      const changes = await this.#remoteCall(() => (this.#remote as RemoteThreadSource).turnChanges(remote, turnId))
      this.checkAccess(remote, true)
      return {
        turnId,
        files: changes.files,
        ownerEdits: [],
        uncertain: [],
        plugins: changes.plugins,
        undone: changes.undone,
      }
    }
    const { checkpoints, record } = this.#requireCheckpoint(turnId)
    return checkpoints.changes(record)
  }

  async #remoteCall<T>(run: () => Promise<T>) {
    try {
      return await run()
    } catch (error) {
      throw new ThreadError(409, (error as Error).message)
    }
  }

  async #remoteUndo(thread: ThreadRecord, turnId: string, confirmed: boolean): Promise<UndoResponse> {
    await this.#active.get(thread.id)?.finalizing
    this.checkAccess(thread, true)
    if (this.#active.get(thread.id)?.turnId) throw new ThreadError(409, copyOf(conversationsCopy).projectRunning)
    const result = await this.#remoteCall(() => (this.#remote as RemoteThreadSource).undo(thread, turnId, confirmed))
    this.checkAccess(thread, true)
    if (!result.ok) return result
    this.#append(thread.id, {
      kind: 'turn',
      itemId: turnId,
      turnId,
      data: { type: 'undone', paths: result.paths, kept: result.kept, plugins: result.plugins },
    })
    const earlier = this.#remoteNotes.get(thread.id)
    this.#remoteNotes.set(thread.id, {
      turnIds: [...(earlier?.turnIds ?? []), turnId],
      files: [...new Set([...(earlier?.files ?? []), ...result.paths])].sort(),
      kept: [...new Set([...(earlier?.kept ?? []), ...result.kept])].sort(),
      plugins: [...(earlier?.plugins ?? []), ...result.plugins],
    })
    this.store.touch(thread.id, this.#now())
    this.store.setSeen(thread.id, this.#now())
    this.#publish(thread.id)
    return result
  }

  async turnPatch(turnId: string, path: string): Promise<TurnPatch> {
    const remote = this.#remoteTurn(turnId)
    if (remote) {
      const patch = await this.#remoteCall(() => (this.#remote as RemoteThreadSource).turnPatch(remote, turnId, path))
      this.checkAccess(remote, true)
      return patch
    }
    const { checkpoints, record } = this.#requireCheckpoint(turnId)
    const patch = await checkpoints.patch(record, this.#recordDir(record), path)
    if (!patch) throw new ThreadError(404, copyOf(conversationsCopy).fileNotChanged)
    return patch
  }

  async undo(turnId: string, options: { confirmed?: boolean; keep?: readonly string[] } = {}): Promise<UndoResponse> {
    const remote = this.#remoteTurn(turnId)
    if (remote) return this.#remoteUndo(remote, turnId, options.confirmed === true)
    const { checkpoints } = this.#requireCheckpoint(turnId)
    const initial = checkpoints.get(turnId) as CheckpointRecord
    const thread = this.get(initial.threadId)
    await this.#active.get(thread.id)?.finalizing
    const record = checkpoints.get(turnId) as CheckpointRecord
    if (record.undoneAt) throw new ThreadError(409, copyOf(conversationsCopy).alreadyUndone)
    if (!record.finishedAt) throw new ThreadError(409, copyOf(conversationsCopy).notReady)
    if (record.files.length === 0 && record.plugins.length === 0)
      throw new ThreadError(409, copyOf(conversationsCopy).noFiles)
    if (this.#latestTurn(thread.id) !== turnId) {
      throw new ThreadError(409, copyOf(conversationsCopy).notLatest)
    }
    const keep = new Set(options.keep ?? record.uncertain)
    if ([...keep].some((path) => !record.uncertain.includes(path))) throw new ThreadError(400, UNDO_KEEP_MESSAGE())
    if (this.#undoBlocked(thread, record.plugins.length > 0))
      throw new ThreadError(409, copyOf(conversationsCopy).projectRunning)
    if (this.#undoing.has(thread.projectId)) throw new ThreadError(409, copyOf(conversationsCopy).undoing)
    this.#requireOpen(thread.projectId)
    const work = this.#undoTurn(record, this.workDir(thread), options.confirmed === true, keep)
    this.#undoing.set(thread.projectId, work)
    let result: Awaited<typeof work>
    try {
      result = await work
    } catch (error) {
      throw new ThreadError(409, copyOf(conversationsCopy).undoFailed((error as Error).message))
    } finally {
      this.#undoing.delete(thread.projectId)
    }
    if (!result.ok) return result
    checkpoints.saveUndoResult(turnId, { paths: result.paths, kept: result.kept, plugins: result.plugins })
    this.#append(thread.id, {
      kind: 'turn',
      itemId: turnId,
      turnId,
      data: { type: 'undone', paths: result.paths, kept: result.kept, plugins: result.plugins },
    })
    this.store.touch(thread.id, this.#now())
    this.store.setSeen(thread.id, this.#now())
    this.#publish(thread.id)
    return result
  }

  async #undoTurn(
    record: CheckpointRecord,
    dir: string,
    confirmed: boolean,
    keep: ReadonlySet<string>,
  ): Promise<UndoResponse> {
    const checkpoints = this.#checkpoints as Checkpoints
    const stored = record.plugins.map((plugin) => plugin.plugin)
    const reports = this.#pluginTurns
      ? await this.#pluginTurns.check(record.projectId, record.threadId, record.turnId, stored)
      : []
    const unreachable = reports.find((answer) => !answer.report && stored.includes(answer.plugin))
    if (unreachable)
      return {
        ok: false,
        error: copyOf(conversationsCopy).notUndone(
          unreachable.error ?? copyOf(conversationsCopy).cantConnect(localized(unreachable.name)),
        ),
        conflicts: [],
      }
    const changed = reports.filter((answer) => answer.report?.changed)
    const blocked = changed.find((answer) => answer.report?.blocked)
    if (blocked)
      return {
        ok: false,
        error: copyOf(conversationsCopy).pluginBlocked(localized(blocked.name), blocked.report?.blocked),
        conflicts: [],
      }
    const confirm = changed
      .filter((answer) => answer.report?.conflicts.length)
      .map((answer) => ({ plugin: answer.plugin, name: answer.name, items: answer.report?.conflicts ?? [] }))
    if (confirm.length && !confirmed) return { ok: false, error: UNDO_CONFIRM_MESSAGE(), conflicts: [], confirm }
    const plugins = changed.map((answer) => answer.plugin)
    const result = await checkpoints.undo(record, dir, {
      exclude: pluginFilesOf(reports),
      keep,
      beforeApply: async () => {
        if (!plugins.length || !this.#pluginTurns) return []
        const applied = await this.#pluginTurns.apply(record.projectId, record.threadId, record.turnId, plugins)
        const failed = applied.find((answer) => !answer.report?.ok)
        if (failed)
          throw new Error(
            copyOf(conversationsCopy).pluginNotUndone(
              localized(failed.name),
              failed.report?.error ?? failed.error ?? copyOf(conversationsCopy).unknownReason,
            ),
          )
        return applied.map((answer) => ({
          plugin: answer.plugin,
          name: answer.name,
          summary: answer.report?.summary ?? null,
        }))
      },
    })
    if (!result.ok) return { ok: false, error: UNDO_CONFLICT_MESSAGE(), conflicts: result.conflicts }
    return { ok: true, paths: result.paths, kept: result.kept, plugins: result.applied }
  }

  currentTurn(threadId: string) {
    return this.#active.get(threadId)?.turnId ?? null
  }

  async trackToolCall(threadId: string, turnId: string, name: string, args: unknown) {
    const active = this.#active.get(threadId)
    if (!active || active.detached || active.turnId !== turnId || active.thread.provider !== 'antigravity') return null
    const plugin = this.#tools?.pluginOf?.(name)
    if (!plugin || !active.servers.has(plugin.id) || !active.recording?.recorder.busy) return null
    if (this.#overlappingWriters(active)) return null
    return active.recording.recorder.trackToolCall(name, args, plugin, async () => {
      const lists = await this.#tools?.toolsFor?.(threadId, active.thread.projectId, [plugin.id], new Set())
      const list = lists?.get(plugin.id)
      return (
        !active.detached &&
        active.turnId === turnId &&
        list?.ok === true &&
        list.writers?.has(name.slice(plugin.id.length + 1)) === true
      )
    })
  }

  runningIn(projectId: string) {
    for (const active of this.#active.values())
      if (active.thread.projectId === projectId && active.turnId && !active.detached) return active.thread.title
    return null
  }

  addCard(threadId: string, turnId: string | null, card: Omit<CardItem, 'type'>) {
    this.checkAccess(this.get(threadId), true)
    const active = this.#active.get(threadId)
    const turn = turnId ?? active?.turnId ?? this.store.turnIds(threadId).at(-1) ?? null
    if (!turn) throw new ThreadError(409, CARD_NO_TURN_MESSAGE())
    if (active && !active.detached && active.turnId === turn) this.#flush(active)
    const itemId = `card:${randomUUID()}`
    this.#append(threadId, { kind: 'item', itemId, turnId: turn, data: { type: 'card', ...card } })
    return itemId
  }

  addNotice(threadId: string, text: string) {
    this.checkAccess(this.get(threadId), true)
    const active = this.#active.get(threadId)
    const turn = active?.turnId ?? this.store.turnIds(threadId).at(-1)
    if (!turn) return
    if (active && !active.detached && active.turnId === turn) this.#flush(active)
    this.#notice(threadId, turn, text)
  }

  creatorOf(projectId: string): { threadId: string; turnId: string } | null {
    const now = this.#now()
    let best: ActiveThread | null = null
    for (const active of this.#active.values()) {
      if (active.thread.projectId !== projectId || active.detached) continue
      const recent =
        active.turnId !== null || (active.lastTurnId !== null && now - active.idleSince <= CREATED_GRACE_MS)
      if (!recent) continue
      if (!best || active.lastWriteAt > best.lastWriteAt) best = active
      else if (active.lastWriteAt === best.lastWriteAt && active.turnId && !best.turnId) best = active
    }
    const turnId = best?.turnId ?? best?.lastTurnId
    return best && turnId ? { threadId: best.thread.id, turnId } : null
  }

  async updateSettings(
    threadId: string,
    settings: { model?: string; permissionMode?: PermissionMode; remember?: boolean } & Partial<ModelTraits>,
  ) {
    const thread = this.get(threadId)
    this.checkAccess(thread, true)
    this.#requireEnabled(thread.provider)
    const next = {
      model: settings.model ?? thread.model,
      permissionMode: settings.permissionMode ?? thread.permissionMode,
      effort: settings.effort === undefined ? thread.effort : settings.effort,
      fast: settings.fast ?? thread.fast,
      ultracode: settings.ultracode ?? thread.ultracode,
    }
    this.store.updateSettings(threadId, next)
    if (settings.remember === true) {
      this.store.remember({
        provider: thread.provider,
        model: next.model,
        permissionMode: next.permissionMode,
        ...(settings.effort === undefined ? {} : { effort: next.effort }),
      })
    }
    const active = this.#active.get(threadId)
    if (active) {
      active.thread.model = next.model
      active.thread.permissionMode = next.permissionMode
      active.thread.effort = next.effort
      active.thread.fast = next.fast
      active.thread.ultracode = next.ultracode
      if (settings.model !== undefined && settings.model !== thread.model) await active.session.setModel(next.model)
      if (settings.permissionMode !== undefined && settings.permissionMode !== thread.permissionMode) {
        this.#requireEnabled(thread.provider)
        await active.session.setPermissionMode(next.permissionMode)
      }
    }
    this.#publish(threadId)
    return this.summary(this.get(threadId))
  }

  rename(threadId: string, title: string, source: TitleSource = 'owner') {
    this.checkAccess(this.get(threadId), true)
    const trimmed = clampTitle(title)
    if (!trimmed) throw new ThreadError(400, EMPTY_TITLE_MESSAGE())
    if (!this.store.rename(threadId, trimmed, source))
      throw new ThreadError(409, copyOf(conversationsCopy).localHistory)
    this.#publish(threadId)
    return this.summary(this.get(threadId))
  }

  seen(threadId: string, unseen = false): ThreadChangeResponse {
    const thread = this.store.get(threadId)
    if (!thread) return { ok: false, error: threadGoneMessage() }
    this.checkAccess(thread, true)
    const last = this.store.lastTurn(threadId)
    if (unseen) {
      if (last?.outcome === 'completed') this.store.setSeen(threadId, last.endedAt - 1)
    } else this.store.setSeen(threadId, this.#now())
    this.#publish(threadId)
    return { ok: true, thread: this.summary(this.get(threadId)) }
  }

  dismiss(threadId: string): ThreadChangeResponse {
    const thread = this.store.get(threadId)
    if (!thread) return { ok: false, error: threadGoneMessage() }
    this.checkAccess(thread, true)
    this.store.dismissAttention(threadId, this.#now())
    this.#publish(threadId)
    return { ok: true, thread: this.summary(this.get(threadId)) }
  }

  #blocked(thread: ThreadRecord, action: BlockedAction) {
    if (this.#undoing.has(thread.projectId) && action === 'delete') return projectUndoingReason()
    const own = busyReason(this.state(thread.id), action)
    if (own) return own
    return busyChildrenReason(
      this.#busyDescendants(thread.id).map((child) => child.title),
      action,
    )
  }

  pin(threadId: string, pinned: boolean): ThreadChangeResponse {
    const thread = this.store.get(threadId)
    if (!thread) return { ok: false, error: threadGoneMessage() }
    this.checkAccess(thread, true)
    if ((thread.pinnedAt !== null) !== pinned) {
      const at = pinned ? this.#now() : null
      this.store.setPinned(threadId, at)
      const active = this.#active.get(threadId)
      if (active) active.thread.pinnedAt = at
      this.#publish(threadId)
    }
    return { ok: true, thread: this.summary(this.get(threadId)) }
  }

  archive(threadId: string, archived: boolean): ThreadChangeResponse {
    const thread = this.store.get(threadId)
    if (!thread) return { ok: false, error: threadGoneMessage() }
    this.checkAccess(thread, true)
    const blocked = archived ? this.#blocked(thread, 'archive') : null
    if (blocked) return { ok: false, error: blocked }
    if ((thread.archivedAt !== null) !== archived) {
      const at = archived ? this.#now() : null
      this.store.setArchived(threadId, at)
      if (!archived) this.store.act(threadId, this.#now())
      const active = this.#active.get(threadId)
      if (active) active.thread.archivedAt = at
      this.#publish(threadId)
    }
    return { ok: true, thread: this.summary(this.get(threadId)) }
  }

  #ownWorktree(thread: ThreadRecord) {
    const worktree = thread.worktree
    if (!worktree) return null
    return this.store.worktreeUsers(worktree.owner).some((user) => user.id !== thread.id) ? null : worktree
  }

  #repoDir(projectId: string) {
    try {
      return this.#resolve(projectId).dir
    } catch {
      return null
    }
  }

  async deletePreview(threadId: string): Promise<ThreadDeletePreview> {
    const thread = this.get(threadId)
    this.checkAccess(thread, true)
    if (!thread.worktree) return { worktree: null }
    const own = this.#ownWorktree(thread)
    const leftover =
      own && this.#worktrees ? await this.#worktrees.leftover(own, this.#repoDir(thread.projectId)) : null
    return { worktree: { branch: thread.worktree.branch, dir: thread.worktree.dir, removed: own !== null, leftover } }
  }

  async #removeWorktree(thread: ThreadRecord, worktree: WorktreeRecord) {
    if (!this.#worktrees) return []
    const failures: DeleteFailure[] = await this.#worktrees
      .remove(thread.projectId, worktree, this.#repoDir(thread.projectId))
      .catch((error: Error) => [
        { text: copyOf(conversationsCopy).worktreeRemoveFailed(error.message), path: worktree.root },
      ])
    await this.#checkpoints?.forgetWorktree(thread.projectId, worktree.owner).catch(() => {})
    return failures
  }

  async delete(threadId: string, options: { confirmed?: boolean } = {}): Promise<DeleteThreadResponse> {
    const initial = this.store.get(threadId)
    if (!initial) return { ok: false, error: threadGoneMessage() }
    this.checkAccess(initial, true)
    const early = this.#blocked(initial, 'delete')
    if (early) return { ok: false, error: early }
    const owned = this.#ownWorktree(initial)
    if (owned && this.#worktrees && !options.confirmed) {
      const leftover = await this.#worktrees.leftover(owned, this.#repoDir(initial.projectId))
      if (leftover) return { ok: false, error: WORKTREE_LEFTOVER_MESSAGE(), leftover }
    }
    await this.#active.get(threadId)?.finalizing
    const thread = this.store.get(threadId)
    if (!thread) return { ok: false, error: threadGoneMessage() }
    this.checkAccess(thread, true)
    const blocked = this.#blocked(thread, 'delete')
    if (blocked) return { ok: false, error: blocked }
    const active = this.#active.get(threadId)
    if (active) this.#detach(active)
    const orphans = this.store.delete(threadId)
    this.bus.end(threadId)
    this.#hub.publish({ type: 'thread-deleted', threadId, projectId: thread.projectId })
    for (const orphan of orphans) {
      const kept = this.#active.get(orphan)
      if (kept) kept.thread.parentId = null
      this.#publish(orphan)
    }
    this.#notifyWaiters(threadId)
    if (active) await active.session.close().catch(() => {})
    await this.#threadFiles?.forget(threadId)
    if (this.#remote?.owns(thread.projectId)) this.#remote.forget(threadId)
    await this.#checkpoints?.forgetThread(thread.projectId, threadId).catch(() => [])
    const worktree = this.#ownWorktree(thread)
    const failures = worktree ? await this.#removeWorktree(thread, worktree) : []
    if (!failures.length) return { ok: true }
    return {
      ok: true,
      failure: failures.map((failure) => copyOf(conversationsCopy).failureLine(failure.text, failure.path)).join('\n'),
    }
  }

  projectBusy(projectId: string): BusyThread[] {
    return this.store.list(projectId).flatMap((thread) => {
      const reason = busyReason(this.state(thread.id), 'delete')
      return reason ? [{ threadId: thread.id, title: thread.title, reason }] : []
    })
  }

  filesBlocked(projectId: string): 'undoing' | 'running' | null {
    if (this.#undoing.has(projectId)) return 'undoing'
    for (const active of this.#active.values()) {
      if (active.thread.projectId !== projectId || !active.turnId || active.thread.worktree) continue
      return 'running'
    }
    return null
  }

  undoableTurnsTouching(projectId: string, paths: readonly string[]) {
    const touches = (path: string) => paths.some((target) => path === target || path.startsWith(`${target}/`))
    return this.store.list(projectId).flatMap((thread) => {
      if (thread.worktree) return []
      const turnId = this.#latestTurn(thread.id)
      const record = turnId ? this.#checkpoints?.get(turnId) : null
      if (!turnId || !record?.finishedAt || record.worktree) return []
      const hit = record.files.some((file) => touches(file.path) || (file.previousPath && touches(file.previousPath)))
      return hit ? [{ threadId: thread.id, turnId, title: thread.title }] : []
    })
  }

  projectBlocked(projectId: string) {
    if (this.#closing.has(projectId)) return PROJECT_CLOSING_MESSAGE()
    if (this.#undoing.has(projectId)) return projectUndoingReason()
    return null
  }

  async closeProject(projectId: string): Promise<{ ok: true } | { ok: false; error: string; busy: BusyThread[] }> {
    const early = this.projectBlocked(projectId)
    if (early) return { ok: false, error: early, busy: [] }
    this.#closing.add(projectId)
    const actives = [...this.#active.values()].filter((active) => active.thread.projectId === projectId)
    await Promise.all(actives.map((active) => active.finalizing))
    await this.#undoing.get(projectId)?.catch(() => {})
    const busy = this.projectBusy(projectId)
    if (!busy.length) return { ok: true }
    this.#closing.delete(projectId)
    return { ok: false, error: busyProjectMessage(busy), busy }
  }

  async reserveEngineChange(projectId: string, commit: boolean) {
    if (this.projectBlocked(projectId) || this.projectBusy(projectId).length) return null
    if (!commit) return () => {}
    const { dir } = this.#resolve(projectId)
    const locked = await this.closeProject(projectId)
    if (!locked.ok) return null
    const before = this.#readEngineProject(dir)
    return () => {
      try {
        const after = this.#readEngineProject(dir)
        if (before?.engine !== after?.engine || before?.dir !== after?.dir) this.#refreshProjectSessions(projectId)
      } finally {
        this.reopenProject(projectId)
      }
    }
  }

  #refreshProjectSessions(projectId: string) {
    for (const active of this.#active.values()) {
      if (active.thread.projectId !== projectId || active.turnId || active.thread.worktree) continue
      this.#detach(active)
      void active.session.close().catch(() => {})
    }
  }

  reopenProject(projectId: string) {
    this.#closing.delete(projectId)
  }

  async deleteProjectThreads(projectId: string) {
    const threads = this.store.list(projectId)
    const sessions: AgentSession[] = []
    for (const thread of threads) {
      const active = this.#active.get(thread.id)
      if (active) {
        this.#detach(active)
        sessions.push(active.session)
      }
      this.store.delete(thread.id)
      this.bus.end(thread.id)
      this.#hub.publish({ type: 'thread-deleted', threadId: thread.id, projectId })
      this.#notifyWaiters(thread.id)
    }
    await Promise.all(sessions.map((session) => session.close().catch(() => {})))
    return { threads: threads.length, checkpoints: await this.#checkpoints?.forgetProject(projectId) }
  }

  respond(approvalId: string, answer: ApprovalAnswer, answeredBy: ThreadSender | null = null) {
    const pending = this.#approvals.get(approvalId)
    if (!pending) throw new ThreadError(404, copyOf(conversationsCopy).requestGone)
    const { request, threadId } = pending
    if (this.#remoteStore.closedThread(threadId)) throw new ThreadError(409, copyOf(conversationsCopy).localHistory)
    const { answers, ...rest } = answer
    let checked: ApprovalAnswer = rest
    if (request.kind === 'question' && answer.decision === 'accept') {
      const problem = answersProblem(request.questions, answers)
      if (problem || !answers) throw new ThreadError(400, problem ?? ANSWERS_MISMATCH())
      checked = { ...rest, feedback: null, answers: answers.map(cleanAnswer) }
    }
    const active = this.#active.get(threadId)
    if (active && checked.decision === 'cancel') active.stopRequested = true
    if (!this.#resolveApproval(approvalId, checked, checked.decision, answeredBy))
      throw new ThreadError(404, copyOf(conversationsCopy).requestGone)
    if (request.kind === 'question' && !answeredBy && this.store.get(threadId)) {
      this.store.act(threadId, this.#now())
      this.#publish(threadId)
    }
  }

  follow(
    threadId: string,
    afterSeq: number,
    send: (message: ThreadStreamMessage) => void,
    gone: (reason: string) => void = () => {},
  ) {
    const thread = this.get(threadId)
    if (this.checkAccess(thread) === 'history') {
      const events = this.store.backlog(threadId, afterSeq)
      send({ kind: 'backlog', seq: events.reduce((seq, event) => Math.max(seq, event.seq), afterSeq), events })
      return () => {}
    }
    return this.bus.follow({
      threadId,
      afterSeq,
      backlog: (after) => this.store.backlog(threadId, after),
      send: (message) => {
        if (this.threadAccess({ id: threadId, projectId: thread.projectId, seq: message.seq }) !== 'hidden')
          send(message)
      },
      gone: () => gone(threadGoneMessage()),
    })
  }

  recover() {
    const openTurns = new Map<string, string>()
    const openApprovals = new Map<string, { threadId: string; turnId: string }>()
    for (const event of this.store.lifecycleEvents()) {
      if (event.kind === 'turn') {
        if (event.data.type === 'started') openTurns.set(event.threadId, event.turnId)
        else if (event.data.type === 'retrying') continue
        else if (openTurns.get(event.threadId) === event.turnId) openTurns.delete(event.threadId)
      } else if (event.kind === 'approval') {
        if (event.data.state === 'pending')
          openApprovals.set(event.itemId, { threadId: event.threadId, turnId: event.turnId })
        else openApprovals.delete(event.itemId)
      }
    }
    const noticed = new Set<string>()
    const frozen = (id: string) => this.#remoteStore.closedThread(id)
    for (const [approvalId, { threadId, turnId }] of openApprovals) {
      if (frozen(threadId)) continue
      this.#append(threadId, {
        kind: 'approval',
        itemId: approvalId,
        turnId,
        data: { state: 'resolved', decision: 'expired', feedback: null },
      })
      if (noticed.has(threadId)) continue
      noticed.add(threadId)
      this.#append(threadId, {
        kind: 'item',
        itemId: `notice:${randomUUID()}`,
        turnId,
        data: { type: 'notice', tone: 'warning', text: RESTART_APPROVAL_NOTICE() },
      })
    }
    for (const event of this.store.latestItems(STEER_ITEM_PREFIX)) {
      if (event.data.type !== 'user' || event.data.steer !== 'pending' || frozen(event.threadId)) continue
      this.#append(event.threadId, {
        kind: 'item',
        itemId: event.itemId,
        turnId: event.turnId,
        data: { ...event.data, steer: 'dropped' },
      })
    }
    for (const [threadId, turnId] of openTurns) {
      if (frozen(threadId)) continue
      this.#append(threadId, {
        kind: 'turn',
        itemId: turnId,
        turnId,
        data: { type: 'failed', error: RESTART_TURN_ERROR(), failure: failureOf(RESTART_TURN_ERROR()) },
      })
    }
    for (const record of this.store.recoverSubtasks()) {
      if (frozen(record.threadId)) continue
      this.store.updateSubtask(record.id, {
        status: 'interrupted',
        result: RESTART_TURN_ERROR(),
        finishedAt: this.#now(),
        deliveredAt: null,
      })
    }
    for (const record of this.#checkpoints?.unfinished() ?? []) {
      if (frozen(record.threadId)) continue
      let workTree: string
      try {
        workTree = this.#recordDir(record)
      } catch {
        continue
      }
      this.#track(this.#finalizeUnrecorded(record, workTree))
    }
  }

  startIdleSweeper() {
    this.#sweeper ??= setInterval(() => void this.closeIdle(), IDLE_SWEEP_MS)
    this.#sweeper.unref()
  }

  async closeIdle(olderThan = IDLE_CLOSE_MS) {
    const now = this.#now()
    if (this.#threadFiles && now - this.#filesSweptAt >= FILES_SWEEP_MS) {
      this.#filesSweptAt = now
      await this.#threadFiles.sweep((threadId) => {
        const thread = this.store.get(threadId)
        return thread ? { archivedAt: thread.archivedAt } : null
      }, now)
    }
    for (const active of [...this.#active.values()]) {
      if (
        active.detached ||
        active.turnId ||
        active.steer ||
        active.approvals.size ||
        now - active.idleSince < olderThan
      )
        continue
      this.#detach(active)
      await active.session.close().catch(() => {})
    }
  }

  async shutdown() {
    this.#shuttingDown = true
    this.#unsubscribe()
    if (this.#sweeper) clearInterval(this.#sweeper)
    this.#sweeper = null
    const actives = [...this.#active.values()]
    for (const active of actives) {
      if (active.turnId && active.starting !== 'continuation')
        this.#endTurn(active, { status: 'interrupted', reason: SHUTDOWN_REASON() })
      this.#detach(active)
    }
    await Promise.all(actives.map((active) => active.session.close().catch(() => {})))
    await Promise.all(this.providers.map((provider) => provider.shutdown().catch(() => {})))
    while (this.#background.size) await Promise.all([...this.#background])
  }
}
