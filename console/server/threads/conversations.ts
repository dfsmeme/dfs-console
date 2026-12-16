import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import type { Engine, Language, WindowKind } from '@dfs/contracts'
import { ambientLanguage, copyOf, localized, withDetail } from '@dfs/contracts'
import {
  type AgentFailure,
  type ApprovalDecision,
  type ApprovalEvent,
  type ApprovalRequest,
  type CardItem,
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
  type SteerState,
  type SubtaskIsolation,
  type SubtaskNote,
  type SubtaskSummary,
  type ThreadChangeResponse,
  type ThreadDeletePreview,
  type ThreadItem,
  type ThreadSender,
  type ThreadState,
  type ThreadStreamMessage,
  type ThreadSummary,
  type TitleSource,
  type ToolImage,
  type TurnEvent,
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
  threadGoneMessage,
} from '../../shared/thread-actions.ts'
import { conversationsAgentText } from '../agent-text/threads/conversations.ts'
import { rejectedDetail, rejectedInput } from '../agents/codex-input.ts'
import { failureOf, RETRY_DELAYS_MS } from '../agents/failure.ts'
import { PROVIDER_NAMES } from '../agents/registry.ts'
import type { AgentSkills } from '../agents/skills.ts'
import type {
  AgentImage,
  AgentProvider,
  AgentSession,
  AgentSink,
  ApprovalAnswer,
  SteerOutcome,
  ToolImageData,
  TurnOutcome,
} from '../agents/types.ts'
import type { CheckpointRecord, Checkpoints, FinishedChanges, TurnRecording } from '../checkpoints/checkpoints.ts'
import { checkpointHint } from '../checkpoints/failure.ts'
import { isWriterItem } from '../checkpoints/recorder.ts'
import { conversationsCopy } from '../copy/threads/conversations.ts'
import type { Database } from '../db.ts'
import type { EventHub } from '../events.ts'
import { IMAGE_TYPES, type MediaStore } from '../media.ts'
import type { AgentMcpServer } from '../plugins/agent-tools.ts'
import type { PluginTurnReport, PluginTurnSource } from '../plugins/turn-undo.ts'
import type { Projects } from '../projects.ts'
import type { WorktreeRecord, Worktrees } from '../worktrees.ts'
import { type AgentSource, agentInstructions, type WorktreePlace, wrapViewContext } from './agent-instructions.ts'
import { cardsPrompt, type PromptCard } from './card-prompt.ts'
import { recoveryPrompt } from './input-recovery.ts'
import { pickPrompt } from './pick-prompt.ts'
import { ANSWERS_MISMATCH, answersProblem, cleanAnswer } from './questions.ts'
import { clampTitle, type NewEvent, type SubtaskRecord, type ThreadRecord, ThreadStore, threadTitle } from './store.ts'
import { ThreadEventBus } from './stream.ts'

export const CREATED_GRACE_MS = 10_000
export const TEXT_FLUSH_MS = 50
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
  readonly status: 400 | 404 | 409

  constructor(status: 400 | 404 | 409, message: string) {
    super(message)
    this.status = status
  }
}

export class RecoveryBlocked extends ThreadError {}

interface OutgoingCard {
  shown: HandoffCard
  prompt: PromptCard
}

interface OutgoingMessage {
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
  extra: { note?: string; steer?: SteerState; subtasks?: SubtaskNote[] } = {},
): ThreadItem {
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
  resolve: (answer: ApprovalAnswer) => void
}

export interface OrchestrationHooks {
  turnStarting(thread: ThreadRecord): void
  mailFor(threadId: string): Promise<{ text: string; notes: SubtaskNote[] } | null>
  hasMail(threadId: string): boolean
  turnEnded(thread: ThreadRecord, turnId: string, outcome: TurnOutcome, quiet: boolean): void
  approvalOpened(threadId: string, approvalId: string, request: ApprovalRequest): void
  approvalClosed(threadId: string, approvalId: string): void
}

export type SettledState = ThreadState | 'gone'

interface ActiveThread {
  thread: ThreadRecord
  cwd: string
  skillsDir: string | null
  session: AgentSession
  turnId: string | null
  lastTurnId: string | null
  pending: Map<string, ThreadItem>
  flushTimer: NodeJS.Timeout | null
  approvals: Set<string>
  detached: boolean
  idleSince: number
  lastWriteAt: number
  starting: boolean
  stopRequested: boolean
  recording: TurnRecording | null
  unrecorded: { error: unknown; wrote: boolean } | null
  finalizing: Promise<void> | null
  turnStart: Promise<void>
  steer: PendingSteer | null
  resend: PendingSteer | null
  queued: OutgoingMessage[]
  quiet: boolean
  recovering: boolean
  retry: PendingRetry | null
}

interface PendingRetry {
  attempt: number
  error: string
  failure: AgentFailure
  timer: NodeJS.Timeout | null
  stopped: boolean
}

export interface AgentToolSource {
  serversFor(threadId: string, projectId: string, language: Language): AgentMcpServer[]
  toolTitle?(name: string): string | null
  toolSubject?(threadId: string, name: string, input: string): string | null
  pluginOf?(toolName: string): PluginRef | null
  passive?(item: ThreadItem): boolean
}

export interface OpenThreadInput {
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

export interface ConversationsOptions {
  db: Database
  projects: Pick<Projects, 'resolve'>
  hub: EventHub
  providers: AgentProvider[]
  checkpoints?: Checkpoints
  worktrees?: Pick<Worktrees, 'leftover' | 'remove'>
  media?: Pick<MediaStore, 'save' | 'path'>
  tools?: AgentToolSource
  pluginTurns?: PluginTurnSource
  windows?: () => readonly WindowKind[]
  agentSources?: () => readonly AgentSource[]
  skillsFor?: (sources: readonly AgentSource[], language: Language, inUse: ReadonlySet<string>) => AgentSkills | null
  language?: () => Language
  engineOf?: (dir: string) => Engine | null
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

export function shownSubtask(record: SubtaskRecord | undefined): SubtaskSummary | null {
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
  readonly #hub: EventHub
  readonly #providers: Map<ProviderId, AgentProvider>
  readonly #active = new Map<string, ActiveThread>()
  readonly #approvals = new Map<string, PendingApproval>()
  readonly #checkpoints: Checkpoints | null
  readonly #worktrees: Pick<Worktrees, 'leftover' | 'remove'> | null
  readonly #media: Pick<MediaStore, 'save' | 'path'> | null
  readonly #tools: AgentToolSource | null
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
  readonly #engineOf: (dir: string) => Engine | null
  readonly #enabled: (provider: ProviderId) => boolean
  readonly #initialEffort: (provider: ProviderId) => string | null
  readonly #undoing = new Map<string, Promise<unknown>>()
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
    this.store = new ThreadStore(options.db)
    this.#projects = options.projects
    this.#hub = options.hub
    this.#providers = new Map(options.providers.map((provider) => [provider.id, provider]))
    this.#checkpoints = options.checkpoints ?? null
    this.#worktrees = options.worktrees ?? null
    this.#media = options.media ?? null
    this.#tools = options.tools ?? null
    this.#pluginTurns = options.pluginTurns ?? null
    this.#onStop = options.onStop
    this.#windows = options.windows ?? null
    this.#agentSources = options.agentSources ?? (() => [])
    this.#skillsFor = options.skillsFor ?? (() => null)
    this.#language = options.language ?? ambientLanguage
    this.#engineOf = options.engineOf ?? (() => null)
    this.#enabled = options.enabled ?? (() => true)
    this.#initialEffort = options.initialEffort ?? (() => null)
    this.#now = options.now ?? Date.now
    this.#retryDelays = options.retryDelays ?? RETRY_DELAYS_MS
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
    this.store.remember(choice)
    return this.defaults()
  }

  #recoveryTurn(thread: ThreadRecord) {
    if (thread.provider !== 'codex' || !thread.providerSessionId) return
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

  summary(thread: ThreadRecord, subtask: SubtaskRecord | undefined = this.store.subtaskOf(thread.id)): ThreadSummary {
    const recoveryTurnId = this.#recoveryTurn(thread)
    return {
      ...(recoveryTurnId ? { recoveryTurnId } : {}),
      id: thread.id,
      projectId: thread.projectId,
      provider: thread.provider,
      model: thread.model,
      permissionMode: thread.permissionMode,
      effort: thread.effort,
      fast: thread.fast,
      ultracode: thread.ultracode,
      title: thread.title,
      titleSource: thread.titleSource,
      createdAt: thread.createdAt,
      updatedAt: thread.updatedAt,
      actedAt: thread.actedAt,
      seenAt: this.store.seenAt(thread.id),
      lastTurn: this.store.lastTurn(thread.id),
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

  workDir(thread: ThreadRecord) {
    return thread.worktree?.dir ?? this.#projects.resolve(thread.projectId).dir
  }

  #recordDir(record: CheckpointRecord) {
    const thread = this.store.get(record.threadId)
    return thread ? this.workDir(thread) : this.#projects.resolve(record.projectId).dir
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

  #subtasksByThread() {
    return new Map(this.store.allSubtasks().map((record) => [record.threadId, record]))
  }

  list(projectId: string) {
    const subtasks = this.#subtasksByThread()
    return this.store.list(projectId).map((thread) => this.summary(thread, subtasks.get(thread.id)))
  }

  listAll(projectIds: ReadonlySet<string>) {
    const subtasks = this.#subtasksByThread()
    return this.store
      .all()
      .filter((thread) => projectIds.has(thread.projectId))
      .sort((a, b) => b.updatedAt - a.updatedAt || b.createdAt - a.createdAt)
      .map((thread) => this.summary(thread, subtasks.get(thread.id)))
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
    while (queue.length) {
      for (const child of this.store.children(queue.shift() as string)) {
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
        if (!this.store.get(threadId)) return 'gone'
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

  #publish(threadId: string) {
    const thread = this.store.get(threadId)
    if (thread) this.#hub.publish({ type: 'thread', thread: this.summary(thread) })
  }

  #append(threadId: string, event: NewEvent) {
    const appended = this.store.append(threadId, event, this.#now())
    this.bus.publish(appended)
    return appended
  }

  #currentTurn(active: ActiveThread) {
    return active.turnId ?? active.lastTurnId ?? 'none'
  }

  #flush(active: ActiveThread) {
    if (active.flushTimer) {
      clearTimeout(active.flushTimer)
      active.flushTimer = null
    }
    const pending = [...active.pending]
    active.pending.clear()
    for (const [itemId, item] of pending) {
      this.#append(active.thread.id, { kind: 'item', itemId, turnId: this.#currentTurn(active), data: item })
    }
  }

  #titled(threadId: string, item: ThreadItem): ThreadItem {
    if (item.type !== 'tool') return item
    const title = item.title || this.#tools?.toolTitle?.(item.name)
    const subject = item.subject || this.#tools?.toolSubject?.(threadId, item.name, item.input)
    return title || subject ? { ...item, ...(title ? { title } : {}), ...(subject ? { subject } : {}) } : item
  }

  #item(active: ActiveThread, itemId: string, given: ThreadItem, streaming: boolean) {
    if (active.detached) return
    const raw: ThreadItem =
      given.type === 'notice' && given.tone === 'error' && !given.failure
        ? { ...given, failure: failureOf(given.text) }
        : given
    if (!this.#tools?.passive?.(raw)) {
      active.recording?.recorder.item(itemId, raw)
      if (active.unrecorded && isWriterItem(raw)) active.unrecorded.wrote = true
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
  }

  #approval(active: ActiveThread, itemId: string | null, request: ApprovalRequest, signal?: AbortSignal) {
    if (active.detached) return Promise.resolve<ApprovalAnswer>({ decision: 'cancel', feedback: null })
    if (signal?.aborted) return Promise.resolve<ApprovalAnswer>({ decision: 'cancel', feedback: null })
    this.#flush(active)
    const approvalId = `apr_${randomUUID()}`
    const turnId = this.#currentTurn(active)
    const shown = displayRequest(request, active.cwd)
    const data: ApprovalEvent = { state: 'pending', turnId, itemId, ...shown }
    this.#append(active.thread.id, { kind: 'approval', itemId: approvalId, turnId, data })
    active.approvals.add(approvalId)
    if (itemId) active.recording?.recorder.hold(itemId, true)
    return new Promise<ApprovalAnswer>((resolve) => {
      this.#approvals.set(approvalId, { threadId: active.thread.id, itemId, request, shown, resolve })
      this.#publish(active.thread.id)
      this.#notifyWaiters(active.thread.id)
      this.orchestration?.approvalOpened(active.thread.id, approvalId, shown)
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
    if (pending.itemId) active?.recording?.recorder.hold(pending.itemId, false)
    this.orchestration?.approvalClosed(pending.threadId, approvalId)
    pending.resolve(answer)
    return true
  }

  #cancelApprovals(active: ActiveThread) {
    for (const approvalId of [...active.approvals]) {
      this.#resolveApproval(approvalId, { decision: 'cancel', feedback: null })
    }
  }

  #endTurn(active: ActiveThread, ended: TurnOutcome) {
    if (active.detached || !active.turnId) return
    this.#flush(active)
    this.#cancelApprovals(active)
    const turnId = active.turnId
    const retry = active.retry
    let outcome = ended
    if (retry && outcome.status === 'interrupted') {
      retry.stopped = true
      outcome = { status: 'failed', error: retry.error, failure: retry.failure }
    }
    if (outcome.status === 'failed') {
      const original = outcome.failure ?? failureOf(outcome.error)
      const failure = active.recovering ? { ...original, retryable: false, recoveryFailed: true } : original
      outcome = { ...outcome, failure }
      if (this.#retries(active, failure)) {
        this.#scheduleRetry(active, turnId, outcome.error, failure)
        return
      }
    }
    if (retry?.timer) clearTimeout(retry.timer)
    active.retry = null
    active.recovering = false
    const retried = retry ? { retries: retry.attempt } : {}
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
    this.#append(active.thread.id, { kind: 'turn', itemId: turnId, turnId, data })
    active.lastTurnId = turnId
    active.turnId = null
    active.starting = false
    active.idleSince = this.#now()
    const recording = active.recording
    active.recording = null
    if (recording) active.finalizing = this.#track(this.#finalize(active.thread.id, turnId, recording))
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
    const resend = active.resend
    active.resend = null
    if (this.#paused(active.thread)) {
      active.queued = []
      return
    }
    if (resend) this.#resend(active, resend)
    if (active.turnId) return
    const queued = active.queued.shift()
    if (queued) {
      void this.#startTurn(active, queued, null).catch(() => {})
      return
    }
    if (outcome.status !== 'interrupted') this.#wakeActive(active)
  }

  #retries(active: ActiveThread, failure: AgentFailure) {
    if (!failure.retryable || active.stopRequested || active.retry?.stopped) return false
    if ((active.retry?.attempt ?? 0) >= this.#retryDelays.length) return false
    if (this.#shuttingDown || this.#closing.has(active.thread.projectId)) return false
    return this.#enabled(active.thread.provider)
  }

  #scheduleRetry(active: ActiveThread, turnId: string, error: string, failure: AgentFailure) {
    const attempt = (active.retry?.attempt ?? 0) + 1
    const delayMs = this.#retryDelays[attempt - 1] ?? 0
    const retry: PendingRetry = { attempt, error, failure, timer: null, stopped: false }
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
    retry.timer = null
    if (active.detached || active.turnId !== turnId || active.retry !== retry) return
    this.#appendRetry(active, turnId, retry, false)
    const thread = active.thread
    try {
      await active.session.startTurn({
        turnId: `${turnId}:retry${retry.attempt}`,
        text: continueText(thread.language),
        model: thread.model,
        permissionMode: thread.permissionMode,
        traits: { effort: thread.effort, fast: thread.fast, ultracode: thread.ultracode },
      })
    } catch (error) {
      if (active.turnId === turnId) this.#endTurn(active, failedTurn(error))
    }
  }

  #stopRetry(active: ActiveThread) {
    const retry = active.retry
    if (!retry?.timer) return false
    clearTimeout(retry.timer)
    retry.timer = null
    retry.stopped = true
    retry.attempt -= 1
    this.#endTurn(active, { status: 'failed', error: retry.error, failure: retry.failure })
    return true
  }

  #wakeActive(active: ActiveThread) {
    if (
      active.detached ||
      active.turnId ||
      !this.orchestration?.hasMail(active.thread.id) ||
      this.#paused(active.thread)
    )
      return false
    if (this.#closing.has(active.thread.projectId) || !this.#enabled(active.thread.provider)) return false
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
    void this.#startTurn(active, empty, null).catch(() => {})
    return true
  }

  wake(threadId: string) {
    const thread = this.store.get(threadId)
    if (!thread || this.#shuttingDown) return false
    const existing = this.#active.get(threadId)
    if (existing?.turnId) return false
    if (this.#closing.has(thread.projectId) || !this.#enabled(thread.provider)) return false
    if (!this.orchestration?.hasMail(threadId)) return false
    try {
      return this.#wakeActive(this.#activate(thread))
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
      const finished = await (this.#checkpoints as Checkpoints).finishUnrecorded(record, workTree)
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
      image: (image) => this.#image(active, image),
      approval: (itemId, request, signal) => this.#approval(active, itemId, request, signal),
      providerSession: (sessionId) => {
        if (active.detached) return
        active.thread.providerSessionId = sessionId
        this.store.setProviderSession(active.thread.id, sessionId)
      },
      turnEnded: (outcome) => this.#endTurn(active, outcome),
    }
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
    const project = this.#projects.resolve(thread.projectId)
    const provider = this.#provider(thread.provider)
    const cwd = thread.worktree?.dir ?? project.dir
    if (thread.worktree && !existsSync(cwd)) throw new ThreadError(409, copyOf(conversationsCopy).worktreeGone(cwd))
    const worktree: WorktreePlace | null = thread.worktree
      ? { branch: thread.worktree.branch, dir: cwd, mainDir: project.dir }
      : null
    const active: ActiveThread = {
      thread,
      cwd,
      skillsDir: null,
      session: undefined as unknown as AgentSession,
      turnId: null,
      lastTurnId: null,
      pending: new Map(),
      flushTimer: null,
      approvals: new Set(),
      detached: false,
      idleSince: this.#now(),
      lastWriteAt: 0,
      starting: false,
      stopRequested: false,
      recording: null,
      unrecorded: null,
      finalizing: null,
      turnStart: Promise.resolve(),
      steer: null,
      resend: null,
      queued: [],
      quiet: false,
      recovering: false,
      retry: null,
    }
    const sources = this.#agentSources()
    const inUse = new Set([...this.#active.values()].flatMap((each) => (each.skillsDir ? [each.skillsDir] : [])))
    const skills = this.#skillsFor(sources, thread.language, inUse)
    active.skillsDir = skills?.pluginDir ?? null
    active.session = provider.open({
      threadId: thread.id,
      cwd,
      providerSessionId: thread.providerSessionId,
      resume: this.store.hasTurns(thread.id),
      model: thread.model,
      permissionMode: thread.permissionMode,
      mcpServers: this.#tools?.serversFor(thread.id, project.id, thread.language) ?? [],
      language: thread.language,
      instructions: agentInstructions({
        language: thread.language,
        threadId: thread.id,
        windows: this.#windows?.() ?? [],
        sources,
        engine: this.#engineOf(project.dir),
        worktree,
      }),
      skills,
      sink: this.#sink(active),
    })
    this.#active.set(thread.id, active)
    return active
  }

  #requireOpen(projectId: string) {
    if (this.#closing.has(projectId)) throw new ThreadError(409, PROJECT_CLOSING_MESSAGE())
  }

  async open(input: OpenThreadInput, subtask: boolean) {
    this.#requireOpen(input.projectId)
    const project = this.#projects.resolve(input.projectId)
    const provider = this.#provider(input.provider)
    this.#requireEnabled(input.provider)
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
    await this.#startTurn(this.#activate(thread), message, null)
    return { thread: this.summary(this.get(thread.id)), subtask: record }
  }

  async create(projectId: string, body: CreateThreadBody) {
    this.#requireOpen(projectId)
    const project = this.#projects.resolve(projectId)
    const provider = this.#provider(body.provider)
    this.#requireEnabled(body.provider)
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
    this.store.remember({
      provider: body.provider,
      model: body.model,
      permissionMode: body.permissionMode,
      ...(body.effort === undefined ? {} : { effort: traits.effort }),
    })
    this.#publish(thread.id)
    const opening = { text: body.text, cards: (body.cards ?? []).map((card) => card.title).filter(Boolean) }
    for (const observe of this.createObservers) observe(thread, opening)
    await this.send(thread.id, {
      text: body.text,
      cards: body.cards,
      pick: body.pick,
      images: body.images,
      context: body.context,
      contextSummary: body.contextSummary,
    })
    return this.summary(this.get(thread.id))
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
    options: { steer?: boolean; from?: ThreadSender | null; recovery?: InputRecovery } = {},
  ): Promise<SendResult> {
    const thread = this.get(threadId)
    this.#requireOpen(thread.projectId)
    this.#requireEnabled(thread.provider)
    const active = this.#activate(thread)
    const recovery = options.recovery
    const expected = this.#recoveryTurn(thread)
    if (
      recovery?.turnId !== expected ||
      (recovery && (active.turnId || options.from)) ||
      (options.from && this.#paused(thread))
    ) {
      throw new ThreadError(409, copyOf(conversationsCopy).staleRecovery)
    }
    this.#stopRetry(active)
    if (active.turnId && (!options.steer || active.recovering || active.session.retryingInput))
      throw new ThreadError(409, TURN_BUSY_MESSAGE())
    if (active.turnId && (active.steer || active.resend)) throw new ThreadError(409, STEER_BUSY_MESSAGE())
    const body = typeof input === 'string' ? { text: input } : input
    const message = this.#prepare(body, options.from ?? null)
    if (recovery) {
      const result = recoveryPrompt(this.store.threadItems(threadId), recovery, body, thread.language)
      if (result.error) throw new RecoveryBlocked(409, result.error)
      message.recoveryPrompt = result.prompt
    }
    if (!options.from) this.store.act(threadId, this.#now())
    if (thread.archivedAt !== null) {
      this.store.setArchived(threadId, null)
      active.thread.archivedAt = null
      this.#publish(threadId)
    }
    if (active.turnId) {
      this.#steer(active, message)
      return { thread: this.summary(this.get(threadId)), delivery: 'steer' }
    }
    await this.#startTurn(active, message, null)
    return { thread: this.summary(this.get(threadId)), delivery: 'turn' }
  }

  queue(threadId: string, text: string, from: ThreadSender) {
    const thread = this.get(threadId)
    this.#requireOpen(thread.projectId)
    this.#requireEnabled(thread.provider)
    const active = this.#activate(thread)
    if (this.#paused(thread)) throw new ThreadError(409, copyOf(conversationsCopy).staleRecovery)
    const message = this.#prepare({ text }, from)
    if (!active.turnId) {
      void this.#startTurn(active, message, null).catch(() => {})
      return 'turn' as const
    }
    active.queued.push(message)
    return 'queued' as const
  }

  async #startTurn(active: ActiveThread, message: OutgoingMessage, steerId: string | null) {
    const thread = active.thread
    const turnId = `turn_${randomUUID()}`
    active.turnId = turnId
    active.recovering = Boolean(message.recoveryPrompt)
    active.starting = true
    active.stopRequested = false
    let started = () => {}
    active.turnStart = new Promise<void>((resolve) => {
      started = resolve
    })
    try {
      await this.#beginTurn(active, thread, turnId, message, steerId)
    } finally {
      started()
    }
  }

  async #beginTurn(
    active: ActiveThread,
    thread: ThreadRecord,
    turnId: string,
    message: OutgoingMessage,
    steerId: string | null,
  ) {
    const threadId = thread.id
    await active.finalizing
    await this.#undoing.get(thread.projectId)?.catch(() => {})
    const pending = this.#checkpoints?.pendingNote(threadId) ?? null
    const note = pending
      ? undoNote(pending.turnIds.length, pending.files, pending.plugins, pending.kept, thread.language)
      : null
    const mail = message.recoveryPrompt ? null : ((await this.orchestration?.mailFor(threadId)) ?? null)
    if (!mail && !message.text && !message.cards.length) {
      if (active.turnId === turnId) {
        active.turnId = null
        active.starting = false
      }
      return
    }
    this.orchestration?.turnStarting(thread)
    this.#append(threadId, {
      kind: 'item',
      itemId: `user:${turnId}`,
      turnId,
      data: userItem(message, { ...(note ? { note } : {}), ...(mail ? { subtasks: mail.notes } : {}) }),
    })
    this.#append(threadId, { kind: 'turn', itemId: turnId, turnId, data: { type: 'started' } })
    this.store.touch(threadId, this.#now())
    this.#publish(threadId)
    let recording: TurnRecording | null = null
    let unrecorded: unknown = null
    if (this.#checkpoints) {
      try {
        recording = await this.#checkpoints.begin({
          threadId,
          turnId,
          projectId: thread.projectId,
          workTree: active.cwd,
          worktree: thread.worktree?.owner ?? null,
          pluginOf: (item) => (item.type === 'tool' ? (this.#tools?.pluginOf?.(item.name) ?? null) : null),
        })
      } catch (error) {
        unrecorded = error ?? new Error()
      }
    }
    if (active.turnId !== turnId) {
      if (recording) this.#track(this.#finalize(threadId, turnId, recording))
      return
    }
    active.recording = recording
    active.unrecorded = unrecorded ? { error: unrecorded, wrote: false } : null
    if (active.stopRequested) {
      this.#endTurn(active, { status: 'interrupted', reason: null })
      return
    }
    active.starting = false
    if (message.recoveryPrompt) {
      thread.providerSessionId = null
      this.store.setProviderSession(threadId, null)
    }
    const text = [note, mail?.text, message.recoveryPrompt, agentText(message, thread.language)]
      .filter(Boolean)
      .join('\n\n')
    let preparing = () => {}
    const waiting = new Promise<void>((resolve) => {
      preparing = resolve
    })
    const starting = active.session
      .startTurn({
        turnId,
        text,
        images: message.agentImages,
        ...(message.recoveryPrompt ? { freshThread: true } : {}),
        ...(steerId ? { steerId } : {}),
        model: active.thread.model,
        permissionMode: active.thread.permissionMode,
        traits: { effort: active.thread.effort, fast: active.thread.fast, ultracode: active.thread.ultracode },
        onPreparing: preparing,
      })
      .then(
        () => {
          if (pending) this.#checkpoints?.markNoted(pending.turnIds)
        },
        (error) => {
          if (active.turnId === turnId) this.#endTurn(active, failedTurn(error))
        },
      )
    await Promise.race([starting, waiting])
  }

  #steer(active: ActiveThread, message: OutgoingMessage) {
    const id = `steer_${randomUUID()}`
    const steer: PendingSteer = { id, itemId: `user:${id}`, turnId: active.turnId as string, message }
    active.steer = steer
    this.#flush(active)
    this.#append(active.thread.id, {
      kind: 'item',
      itemId: steer.itemId,
      turnId: steer.turnId,
      data: userItem(message, { steer: 'pending' }),
    })
    this.store.touch(active.thread.id, this.#now())
    const deliver = async (): Promise<SteerOutcome> => {
      await active.turnStart
      if (active.turnId !== steer.turnId) return 'missed'
      return active.session.steer({
        steerId: id,
        text: agentText(message, active.thread.language),
        images: message.agentImages,
      })
    }
    deliver().then(
      (outcome) => this.#steerSettled(active, steer, outcome),
      () => this.#steerSettled(active, steer, 'missed'),
    )
  }

  #steerSettled(active: ActiveThread, steer: PendingSteer, outcome: SteerOutcome) {
    if (active.steer !== steer) return
    active.steer = null
    if (active.detached) return
    const state: SteerState = outcome === 'delivered' ? 'delivered' : this.#paused(active.thread) ? 'dropped' : 'resent'
    this.#append(active.thread.id, {
      kind: 'item',
      itemId: steer.itemId,
      turnId: steer.turnId,
      data: userItem(steer.message, { steer: state }),
    })
    if (state !== 'resent') return
    if (active.turnId) {
      active.resend = steer
      return
    }
    this.#resend(active, steer)
  }

  #resend(active: ActiveThread, steer: PendingSteer) {
    if (active.detached || this.#paused(active.thread)) return
    void this.#startTurn(active, steer.message, steer.id).catch(() => {})
  }

  async stop(threadId: string) {
    this.get(threadId)
    const running = this.#busyDescendants(threadId)
    await Promise.all([this.#stopOne(threadId, false), ...running.map((child) => this.#stopOne(child.id, true))])
  }

  async #stopOne(threadId: string, quiet: boolean) {
    const active = this.#active.get(threadId)
    if (!active) return
    active.queued = []
    if (!active.turnId) return
    this.#onStop?.(threadId)
    if (quiet) active.quiet = true
    if (this.#stopRetry(active)) return
    if (active.starting) {
      active.stopRequested = true
      return
    }
    this.#cancelApprovals(active)
    await active.session.stop()
  }

  #requireCheckpoint(turnId: string) {
    const record = this.#checkpoints?.get(turnId)
    if (!this.#checkpoints || !record) throw new ThreadError(404, copyOf(conversationsCopy).noTurnRecord)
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

  turnChanges(turnId: string) {
    const { checkpoints, record } = this.#requireCheckpoint(turnId)
    return checkpoints.changes(record)
  }

  async turnPatch(turnId: string, path: string): Promise<TurnPatch> {
    const { checkpoints, record } = this.#requireCheckpoint(turnId)
    const patch = await checkpoints.patch(record, this.#recordDir(record), path)
    if (!patch) throw new ThreadError(404, copyOf(conversationsCopy).fileNotChanged)
    return patch
  }

  async undo(turnId: string, options: { confirmed?: boolean; keep?: readonly string[] } = {}): Promise<UndoResponse> {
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

  addCard(threadId: string, turnId: string | null, card: Omit<CardItem, 'type'>) {
    this.get(threadId)
    const active = this.#active.get(threadId)
    const turn = turnId ?? active?.turnId ?? this.store.turnIds(threadId).at(-1) ?? null
    if (!turn) throw new ThreadError(409, CARD_NO_TURN_MESSAGE())
    if (active && !active.detached && active.turnId === turn) this.#flush(active)
    const itemId = `card:${randomUUID()}`
    this.#append(threadId, { kind: 'item', itemId, turnId: turn, data: { type: 'card', ...card } })
    return itemId
  }

  addNotice(threadId: string, text: string) {
    this.get(threadId)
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
    settings: { model?: string; permissionMode?: PermissionMode } & Partial<ModelTraits>,
  ) {
    const thread = this.get(threadId)
    const next = {
      model: settings.model ?? thread.model,
      permissionMode: settings.permissionMode ?? thread.permissionMode,
      effort: settings.effort === undefined ? thread.effort : settings.effort,
      fast: settings.fast ?? thread.fast,
      ultracode: settings.ultracode ?? thread.ultracode,
    }
    this.store.updateSettings(threadId, next)
    this.store.remember({
      provider: thread.provider,
      model: next.model,
      permissionMode: next.permissionMode,
      ...(settings.effort === undefined ? {} : { effort: next.effort }),
    })
    const active = this.#active.get(threadId)
    if (active) {
      active.thread.model = next.model
      active.thread.permissionMode = next.permissionMode
      active.thread.effort = next.effort
      active.thread.fast = next.fast
      active.thread.ultracode = next.ultracode
      if (settings.model !== undefined && settings.model !== thread.model) await active.session.setModel(next.model)
      if (settings.permissionMode !== undefined && settings.permissionMode !== thread.permissionMode) {
        await active.session.setPermissionMode(next.permissionMode)
      }
    }
    this.#publish(threadId)
    return this.summary(this.get(threadId))
  }

  rename(threadId: string, title: string, source: TitleSource = 'owner') {
    this.get(threadId)
    const trimmed = clampTitle(title)
    if (!trimmed) throw new ThreadError(400, EMPTY_TITLE_MESSAGE())
    this.store.rename(threadId, trimmed, source)
    this.#publish(threadId)
    return this.summary(this.get(threadId))
  }

  seen(threadId: string, unseen = false): ThreadChangeResponse {
    const thread = this.store.get(threadId)
    if (!thread) return { ok: false, error: threadGoneMessage() }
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
      return this.#projects.resolve(projectId).dir
    } catch {
      return null
    }
  }

  async deletePreview(threadId: string): Promise<ThreadDeletePreview> {
    const thread = this.get(threadId)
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
    const blocked = this.#blocked(thread, 'delete')
    if (blocked) return { ok: false, error: blocked }
    const active = this.#active.get(threadId)
    if (active) {
      this.#active.delete(threadId)
      active.detached = true
      if (active.flushTimer) clearTimeout(active.flushTimer)
      active.flushTimer = null
    }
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
      const reason = busyReason(this.summary(thread).state, 'delete')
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

  reopenProject(projectId: string) {
    this.#closing.delete(projectId)
  }

  async deleteProjectThreads(projectId: string) {
    const threads = this.store.list(projectId)
    const sessions: AgentSession[] = []
    for (const thread of threads) {
      const active = this.#active.get(thread.id)
      if (active) {
        this.#active.delete(thread.id)
        active.detached = true
        if (active.flushTimer) clearTimeout(active.flushTimer)
        active.flushTimer = null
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
    const request = this.#approvals.get(approvalId)?.request
    if (!request) throw new ThreadError(404, copyOf(conversationsCopy).requestGone)
    const { answers, ...rest } = answer
    let checked: ApprovalAnswer = rest
    if (request.kind === 'question' && answer.decision === 'accept') {
      const problem = answersProblem(request.questions, answers)
      if (problem || !answers) throw new ThreadError(400, problem ?? ANSWERS_MISMATCH())
      checked = { ...rest, feedback: null, answers: answers.map(cleanAnswer) }
    }
    const threadId = this.#approvals.get(approvalId)?.threadId ?? null
    if (!this.#resolveApproval(approvalId, checked, checked.decision, answeredBy))
      throw new ThreadError(404, copyOf(conversationsCopy).requestGone)
    if (request.kind === 'question' && !answeredBy && threadId && this.store.get(threadId)) {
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
    this.get(threadId)
    return this.bus.follow({
      threadId,
      afterSeq,
      backlog: (after) => this.store.backlog(threadId, after),
      send,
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
    for (const [approvalId, { threadId, turnId }] of openApprovals) {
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
      if (event.data.type !== 'user' || event.data.steer !== 'pending') continue
      this.#append(event.threadId, {
        kind: 'item',
        itemId: event.itemId,
        turnId: event.turnId,
        data: { ...event.data, steer: 'dropped' },
      })
    }
    for (const [threadId, turnId] of openTurns) {
      this.#append(threadId, {
        kind: 'turn',
        itemId: turnId,
        turnId,
        data: { type: 'failed', error: RESTART_TURN_ERROR(), failure: failureOf(RESTART_TURN_ERROR()) },
      })
    }
    for (const record of this.store.allSubtasks()) {
      if (record.status !== 'running') continue
      this.store.updateSubtask(record.id, {
        status: 'interrupted',
        result: RESTART_TURN_ERROR(),
        finishedAt: this.#now(),
        deliveredAt: null,
      })
    }
    for (const record of this.#checkpoints?.unfinished() ?? []) {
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
    for (const [threadId, active] of [...this.#active]) {
      if (active.turnId || active.approvals.size || now - active.idleSince < olderThan) continue
      this.#active.delete(threadId)
      active.detached = true
      await active.session.close().catch(() => {})
    }
  }

  async shutdown() {
    this.#shuttingDown = true
    if (this.#sweeper) clearInterval(this.#sweeper)
    this.#sweeper = null
    const actives = [...this.#active.values()]
    for (const active of actives) {
      if (active.turnId) this.#endTurn(active, { status: 'interrupted', reason: SHUTDOWN_REASON() })
      active.detached = true
    }
    this.#active.clear()
    await Promise.all(actives.map((active) => active.session.close().catch(() => {})))
    await Promise.all(this.providers.map((provider) => provider.shutdown().catch(() => {})))
    while (this.#background.size) await Promise.all([...this.#background])
  }
}
