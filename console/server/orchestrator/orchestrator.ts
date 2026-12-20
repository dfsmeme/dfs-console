import { ambientLanguage, copyOf, type Language, localized, threadViewLink } from '@dfs/contracts'
import {
  type ApprovalRequest,
  type ComposerDefaults,
  type CustomModel,
  MAX_SUBTASK_DEPTH,
  type ModelTraits,
  PERMISSION_MODES,
  type PermissionMode,
  PROVIDER_IDS,
  type ProjectSummary,
  type ProviderId,
  type ProviderStatus,
  type QuestionAnswer,
  SUBTASK_ISOLATIONS,
  type SubtaskIsolation,
  type SubtaskNote,
  type SubtaskStatus,
  THREAD_WINDOW,
  type ThreadItem,
  type ThreadSender,
  type ThreadSummary,
} from '../../shared/api.ts'
import { initialEffort } from '../../shared/model-traits.ts'
import { orchestratorAgentText } from '../agent-text/orchestrator/orchestrator.ts'
import { CLAUDE_MODE_NAMES, CLAUDE_PERMISSION_MODES } from '../agents/modes.ts'
import { PROVIDER_NAMES } from '../agents/registry.ts'
import type { TurnOutcome } from '../agents/types.ts'
import { orchestratorCopy } from '../copy/orchestrator/orchestrator.ts'
import type { Conversations, OrchestrationHooks } from '../threads/conversations.ts'
import { answersProblem } from '../threads/questions.ts'
import { newThreadId, type SubtaskRecord, type ThreadRecord } from '../threads/store.ts'
import type { WorktreeRecord, WorktreeReport, Worktrees } from '../worktrees.ts'

export class OrchestratorError extends Error {}

export const MAIL_INLINE_LIMIT = 16_000
export const READ_LIMIT_DEFAULT = 20
export const READ_LIMIT_MAX = 100
export const ITEM_CHARS_DEFAULT = 4000
export const ITEM_CHARS_MAX = 20_000
export const LIST_LIMIT_DEFAULT = 20
export const LIST_LIMIT_MAX = 100
export const WAIT_DEFAULT_MS = 30_000
export const WAIT_MAX_MS = 120_000
export const REPLY_CHARS = 8000

function ot(language: Language) {
  return orchestratorAgentText[language]
}

export function runningNext(language: Language) {
  return ot(language).t0
}

export function worktreeNext(from: string, branch: string, language: Language) {
  return ot(language).t2(runningNext(language), from, branch)
}

function shortList(items: readonly string[], count: number, separator: string, language: Language) {
  const listed = items.join(separator)
  return count > items.length ? ot(language).t3(listed, separator, count) : listed
}

export function worktreeText(report: WorktreeReport, language: Language) {
  const text = ot(language)
  if (report.gone) return text.t4(report.branch)
  const parts = [text.t5(report.dir, report.branch)]
  parts.push(
    report.commitCount
      ? text.t6(report.commitCount, shortList(report.commits, report.commitCount, text.sep1, language))
      : text.t7,
  )
  if (report.fileCount)
    parts.push(text.t8(report.fileCount, shortList(report.files, report.fileCount, text.sep2, language)))
  if (report.uncommittedCount)
    parts.push(
      text.t9(report.uncommittedCount, shortList(report.uncommitted, report.uncommittedCount, text.sep2, language)),
    )
  return parts.join('\n')
}

export function depthLimitMessage(language: Language) {
  return ot(language).t10(MAX_SUBTASK_DEPTH, MAX_SUBTASK_DEPTH)
}
export const HAND_OFF_DEPTH_MESSAGE = (): string =>
  copyOf(orchestratorCopy).handOffDepth(MAX_SUBTASK_DEPTH, MAX_SUBTASK_DEPTH)

export interface HandOffCard {
  title: string
  text: string
}

export interface HandOff {
  thread: ThreadSummary
  link: string
}

function usableOf(statuses: readonly ProviderStatus[]) {
  return statuses.filter((status) => status.enabled && status.installed && status.loggedIn)
}

export function noAgentMessage(statuses: readonly ProviderStatus[]) {
  const reasons = statuses
    .filter((status) => status.enabled)
    .map(
      (status) =>
        `${status.name}${status.problem ? copyOf(orchestratorCopy).problemPart(status.problem) : copyOf(orchestratorCopy).unusable}`,
    )
  return copyOf(orchestratorCopy).noAgent(
    reasons.length ? copyOf(orchestratorCopy).reasons(reasons.join(copyOf(orchestratorCopy).reasonSeparator)) : '',
  )
}

function handOffText(note: string, language: Language) {
  const text = ot(language)
  return text.t17(note ? text.t15(note) : text.t16)
}

function statusName(status: SubtaskStatus, language: Language) {
  const text = ot(language)
  const names: Record<SubtaskStatus, string> = {
    running: text.t18,
    completed: text.t19,
    failed: text.t20,
    interrupted: text.t21,
    cancelled: text.t22,
  }
  return names[status]
}

export function permissionName(mode: PermissionMode, language: Language = 'zh') {
  return localized(CLAUDE_MODE_NAMES[CLAUDE_PERMISSION_MODES[mode]] ?? mode, language)
}

export function permissionRank(mode: PermissionMode) {
  return PERMISSION_MODES.indexOf(mode)
}

export function permissionProblem(
  target: PermissionMode,
  caller: PermissionMode,
  what: string,
  language: Language = 'zh',
) {
  if (permissionRank(target) <= permissionRank(caller)) return null
  return ot(language).t23(what, permissionName(target, language), permissionName(caller, language))
}

function clip(text: string, limit: number) {
  if (text.length <= limit) return { text, truncated: false }
  return { text: `${text.slice(0, limit)}…`, truncated: true }
}

function iso(at: number | null) {
  return at === null ? null : new Date(at).toISOString()
}

export function itemText(item: ThreadItem, language: Language = 'zh'): string {
  const text = ot(language)
  switch (item.type) {
    case 'user': {
      const parts = [item.note ? text.t24(item.note) : '', item.context ? text.t25(item.context) : '', item.text]
      for (const card of item.cards ?? []) parts.push(text.t26(card.title, card.text))
      for (const note of item.subtasks ?? [])
        parts.push(text.t27(note.title, note.status === 'question' ? text.waiting : statusName(note.status, language)))
      return parts.filter(Boolean).join('\n')
    }
    case 'assistant':
    case 'reasoning':
      return item.text
    case 'command':
      return `$ ${item.command}\n${item.output}`.trim()
    case 'file_change':
      return item.changes.map((change) => `${change.kind} ${change.path}`).join('\n')
    case 'file_read':
      return `${item.tool} ${item.target}`
    case 'tool':
      return `${item.name}\n${item.input}\n${item.output}`.trim()
    case 'plan':
      return [item.explanation, ...item.steps.map((step) => `[${step.status}] ${step.text}`)].filter(Boolean).join('\n')
    case 'notice':
      return item.text
    case 'card':
      return text.t28(
        item.title,
        item.plugin,
        item.window,
        Object.keys(item.params).length ? ` ${new URLSearchParams(item.params)}` : '',
      )
  }
}

function itemRole(item: ThreadItem) {
  if (item.type === 'user') return item.from ? 'thread' : 'owner'
  if (item.type === 'assistant') return 'agent'
  return null
}

export interface DelegateInput {
  task: string
  isolation?: string
  title?: string
  provider?: string
  model?: string
  effort?: string | null
  permissionMode?: string
}

export interface LaunchInput extends Omit<DelegateInput, 'task' | 'isolation'> {
  message: string
  projectId?: string
}

export interface SendInput {
  threadId: string
  message: string
  mode?: 'auto' | 'steer' | 'queue' | 'restart'
}

export interface ReadInput {
  threadId: string
  view?: 'messages' | 'items'
  before?: number
  limit?: number
  maxChars?: number
}

export interface ListInput {
  projectId?: string
  allProjects?: boolean
  cursor?: number
  limit?: number
}

export interface AnswerInput {
  threadId: string
  approvalId?: string
  answers: { picked?: string[]; other?: string | null }[]
}

export interface OrchestratorOptions {
  conversations: Conversations
  projects: { list(): ProjectSummary[] }
  providers: () => Promise<ProviderStatus[]>
  defaults?: () => ComposerDefaults
  customModels?: (provider: ProviderId) => readonly CustomModel[]
  worktrees?: Pick<Worktrees, 'create' | 'report' | 'remove'>
  now?: () => number
}

interface Resolved {
  provider: ProviderId
  model: string
  permissionMode: PermissionMode
  traits: ModelTraits
}

function clampInt(value: unknown, fallback: number, min: number, max: number) {
  const number = typeof value === 'number' && Number.isFinite(value) ? Math.trunc(value) : fallback
  return Math.min(max, Math.max(min, number))
}

export class Orchestrator implements OrchestrationHooks {
  readonly #conversations: Conversations
  readonly #projects: OrchestratorOptions['projects']
  readonly #providers: () => Promise<ProviderStatus[]>
  readonly #defaults: () => ComposerDefaults
  readonly #customModels: (provider: ProviderId) => readonly CustomModel[]
  readonly #worktrees: Pick<Worktrees, 'create' | 'report' | 'remove'> | null
  readonly #now: () => number
  readonly #questions = new Map<string, Map<string, string>>()

  constructor(options: OrchestratorOptions) {
    this.#conversations = options.conversations
    this.#projects = options.projects
    this.#providers = options.providers
    this.#defaults = options.defaults ?? (() => options.conversations.defaults())
    this.#customModels = options.customModels ?? (() => [])
    this.#worktrees = options.worktrees ?? null
    this.#now = options.now ?? Date.now
  }

  get #store() {
    return this.#conversations.store
  }

  #thread(threadId: string) {
    const thread = this.#store.get(threadId)
    if (!thread || this.#conversations.threadAccess(thread) !== 'current')
      throw new OrchestratorError(ot(ambientLanguage()).t29(threadId))
    return thread
  }

  #sender(thread: ThreadRecord): ThreadSender {
    return { threadId: thread.id, title: thread.title }
  }

  #childLink(parentId: string, childId: string) {
    return threadViewLink(parentId, { window: THREAD_WINDOW, key: childId })
  }

  #link(caller: ThreadRecord, thread: Pick<ThreadRecord, 'id' | 'parentId'>) {
    return thread.parentId === caller.id ? this.#childLink(caller.id, thread.id) : `/t/${encodeURIComponent(thread.id)}`
  }

  #isDescendant(caller: ThreadRecord, threadId: string) {
    return this.#conversations.descendants(caller.id).some((thread) => thread.id === threadId)
  }

  canDelegate(threadId: string) {
    return this.#conversations.depth(threadId) < MAX_SUBTASK_DEPTH
  }

  turnStarting(thread: ThreadRecord) {
    const record = this.#store.subtaskOf(thread.id)
    if (!record || record.status === 'running') return
    this.#store.updateSubtask(record.id, { status: 'running', result: null, finishedAt: null, deliveredAt: null })
  }

  turnEnded(thread: ThreadRecord, turnId: string, outcome: TurnOutcome, quiet: boolean) {
    const record = this.#store.subtaskOf(thread.id)
    if (record?.status !== 'running') return
    const parentLanguage = (thread.parentId ? this.#store.get(thread.parentId)?.language : null) ?? thread.language
    const reply = this.#store.turnReply(thread.id, turnId)
    const status: SubtaskStatus =
      outcome.status === 'completed' ? 'completed' : outcome.status === 'failed' ? 'failed' : 'interrupted'
    const result =
      outcome.status === 'failed'
        ? [reply, ot(parentLanguage).t30(outcome.error)].filter(Boolean).join('\n\n')
        : outcome.status === 'interrupted'
          ? [reply, outcome.reason].filter(Boolean).join('\n\n') || null
          : (reply ?? null)
    const now = this.#now()
    const ownerOnly = record.handOff !== null && status !== 'completed'
    this.#store.updateSubtask(record.id, {
      status,
      result,
      finishedAt: now,
      deliveredAt: quiet || ownerOnly ? now : null,
    })
    const parentId = this.#store.get(thread.id)?.parentId
    if (quiet || !parentId) return
    if (ownerOnly) {
      const head = ot(parentLanguage).t31(thread.title, statusName(status, parentLanguage))
      this.#conversations.addNotice(parentId, record.handOff ? ot(parentLanguage).t32(head, record.handOff) : head)
      return
    }
    queueMicrotask(() => this.#conversations.wake(parentId))
  }

  approvalOpened(threadId: string, approvalId: string, request: ApprovalRequest) {
    if (request.kind !== 'question') return
    const parentId = this.#store.get(threadId)?.parentId
    if (!parentId || !this.#store.subtaskOf(threadId)) return
    const pending = this.#questions.get(parentId) ?? new Map<string, string>()
    pending.set(approvalId, threadId)
    this.#questions.set(parentId, pending)
    queueMicrotask(() => this.#conversations.wake(parentId))
  }

  approvalClosed(_threadId: string, approvalId: string) {
    for (const [parentId, pending] of this.#questions) {
      if (!pending.delete(approvalId)) continue
      if (!pending.size) this.#questions.delete(parentId)
    }
  }

  #undelivered(parentId: string) {
    return this.#store.children(parentId).flatMap((child) => {
      const record = this.#store.subtaskOf(child.id)
      return record && record.finishedAt !== null && record.deliveredAt === null ? [{ child, record }] : []
    })
  }

  #openQuestions(parentId: string) {
    const pending = this.#questions.get(parentId)
    if (!pending) return []
    return [...pending].flatMap(([approvalId, threadId]) => {
      const approval = this.#conversations.pendingApprovals(threadId).find((each) => each.approvalId === approvalId)
      const child = this.#store.get(threadId)
      const record = this.#store.subtaskOf(threadId)
      return approval && child && record && approval.request.kind === 'question'
        ? [{ approvalId, child, record, questions: approval.request.questions }]
        : []
    })
  }

  hasMail(threadId: string) {
    return this.#undelivered(threadId).length > 0 || this.#openQuestions(threadId).length > 0
  }

  #ownWorktree(child: ThreadRecord) {
    return child.worktree?.owner === child.id ? child.worktree : null
  }

  async #report(child: ThreadRecord) {
    const worktree = this.#ownWorktree(child)
    if (!worktree || !this.#worktrees) return null
    return this.#worktrees.report(worktree).catch(() => null)
  }

  async mailFor(threadId: string) {
    const results = this.#undelivered(threadId)
    const questions = this.#openQuestions(threadId)
    this.#questions.delete(threadId)
    if (!results.length && !questions.length) return null
    const language = this.#store.get(threadId)?.language ?? 'zh'
    const now = this.#now()
    for (const { record } of results) this.#store.updateSubtask(record.id, { deliveredAt: now })
    const reports = await Promise.all(results.map(({ child }) => this.#report(child)))
    let room = MAIL_INLINE_LIMIT
    const blocks: string[] = []
    const notes: SubtaskNote[] = []
    results.forEach(({ child, record }, index) => {
      notes.push({ taskId: record.id, threadId: child.id, title: child.title, status: record.status })
      const head = ot(language).t33(child.title, record.id, child.id, statusName(record.status, language))
      const report = reports[index]
      const tail = `${report ? `\n${worktreeText(report, language)}` : ''}${record.handOff === null ? '' : handOffText(record.handOff, language)}`
      const body = record.result ? ot(language).t34(head, record.result, tail) : `${head}${tail}`
      if (body.length <= room) {
        room -= body.length
        blocks.push(body)
      } else blocks.push(ot(language).t35(head, tail))
    })
    for (const { approvalId, child, record, questions: asked } of questions) {
      notes.push({ taskId: record.id, threadId: child.id, title: child.title, status: 'question' })
      const lines = asked.map((question, index) =>
        ot(language).t36(
          index + 1,
          question.question,
          question.multiSelect ? ot(language).multi : ot(language).single,
          question.options.map((option) => option.label).join(' / '),
        ),
      )
      blocks.push(ot(language).t37(child.title, record.id, child.id, approvalId, lines.join('\n')))
    }
    for (const note of notes) this.#conversations.publish(note.threadId)
    return { text: ot(language).t38(blocks.join('\n\n')), notes }
  }

  async #resolve(caller: ThreadRecord, input: Omit<DelegateInput, 'task' | 'title'>): Promise<Resolved> {
    const requested = input.provider?.trim() || caller.provider
    if (!(PROVIDER_IDS as readonly string[]).includes(requested))
      throw new OrchestratorError(ot(caller.language).t39(requested, PROVIDER_IDS.join(ot(caller.language).sep2)))
    const provider = requested as ProviderId
    const statuses = await this.#providers()
    const status = statuses.find((each) => each.id === provider)
    if (status && !status.enabled) throw new OrchestratorError(ot(caller.language).t40(status.name))
    if (status && (!status.installed || !status.loggedIn))
      throw new OrchestratorError(status.problem ?? ot(caller.language).t41(status.name))
    const same = provider === caller.provider
    const defaults = this.#defaults()
    const models = [
      ...(status?.models ?? []).map((model) => model.id),
      ...this.#customModels(provider).map((model) => model.id),
    ]
    const model =
      input.model?.trim() ||
      (same ? caller.model : defaults.models[provider] || status?.defaultModel || status?.models[0]?.id || '')
    if (!model) throw new OrchestratorError(ot(caller.language).t42(PROVIDER_NAMES[provider]))
    if (models.length && !models.includes(model))
      throw new OrchestratorError(
        ot(caller.language).t43(PROVIDER_NAMES[provider], model, models.join(ot(caller.language).sep2)),
      )
    const option = status?.models.find((each) => each.id === model)
    const effort =
      input.effort !== undefined
        ? input.effort?.trim() || null
        : same && model === caller.model
          ? caller.effort
          : initialEffort(defaults.efforts[provider], null)
    if (effort && option?.efforts.length && !option.efforts.includes(effort))
      throw new OrchestratorError(ot(caller.language).t44(model, effort, option.efforts.join(ot(caller.language).sep2)))
    const permissionMode = (input.permissionMode?.trim() || caller.permissionMode) as PermissionMode
    if (!PERMISSION_MODES.includes(permissionMode))
      throw new OrchestratorError(
        ot(caller.language).t45(permissionMode, PERMISSION_MODES.join(ot(caller.language).sep2)),
      )
    const problem = permissionProblem(permissionMode, caller.permissionMode, ot(caller.language).t46, caller.language)
    if (problem) throw new OrchestratorError(problem)
    return { provider, model, permissionMode, traits: { effort, fast: false, ultracode: false } }
  }

  async #usable(caller: ThreadRecord): Promise<Resolved> {
    try {
      return await this.#resolve(caller, {})
    } catch (error) {
      if (!(error instanceof OrchestratorError)) throw error
      const statuses = await this.#providers()
      const other = usableOf(statuses).find((status) => status.id !== caller.provider)
      if (!other) throw new OrchestratorError(noAgentMessage(statuses))
      return this.#resolve(caller, { provider: other.id })
    }
  }

  async #fromDefaults(): Promise<Resolved> {
    const statuses = await this.#providers()
    const usable = usableOf(statuses)
    const defaults = this.#defaults()
    const status = usable.find((each) => each.id === defaults.provider) ?? usable[0]
    if (!status) throw new OrchestratorError(noAgentMessage(statuses))
    const models = [
      ...status.models.map((model) => model.id),
      ...this.#customModels(status.id).map((model) => model.id),
    ]
    const remembered = defaults.models[status.id]
    const model =
      (remembered && models.includes(remembered) ? remembered : null) || status.defaultModel || models[0] || ''
    if (!model) throw new OrchestratorError(ot(ambientLanguage()).t47(status.name))
    const option = status.models.find((each) => each.id === model)
    const wanted = initialEffort(defaults.efforts[status.id], null)
    const effort = wanted && option?.efforts.length && !option.efforts.includes(wanted) ? null : wanted
    return {
      provider: status.id,
      model,
      permissionMode: defaults.permissionMode,
      traits: { effort, fast: false, ultracode: false },
    }
  }

  async handOff(input: {
    parentId: string | null
    projectId: string | null
    card: HandOffCard
    stoppedNote?: string
    audience?: string
  }): Promise<HandOff> {
    const card = { title: input.card.title.trim(), text: input.card.text.trim() }
    if (!card.title || !card.text) throw new OrchestratorError(copyOf(orchestratorCopy).handOffEmpty)
    if (input.parentId) {
      const parent = this.#thread(input.parentId)
      if (!this.canDelegate(parent.id)) throw new OrchestratorError(HAND_OFF_DEPTH_MESSAGE())
      const resolved = await this.#usable(parent)
      const started = await this.#conversations.open(
        {
          isolation: 'shared',
          handOff: input.stoppedNote?.trim() ?? '',
          worktree: parent.worktree,
          audience: input.audience ?? parent.audience,
          projectId: parent.projectId,
          ...resolved,
          title: card.title,
          parentId: parent.id,
          text: '',
          cards: [card],
          from: this.#sender(parent),
        },
        true,
      )
      return { thread: started.thread, link: this.#childLink(parent.id, started.thread.id) }
    }
    const projects = this.#projects.list()
    const given = input.projectId?.trim()
    if (given && !projects.some((project) => project.id === given))
      throw new OrchestratorError(copyOf(orchestratorCopy).noProject(given))
    const projectId =
      given ||
      projects.filter((project) => !project.problem).sort((a, b) => (b.openedAt ?? 0) - (a.openedAt ?? 0))[0]?.id
    if (!projectId) throw new OrchestratorError(copyOf(orchestratorCopy).needProject)
    const resolved = await this.#fromDefaults()
    const started = await this.#conversations.open(
      {
        projectId,
        ...resolved,
        title: card.title,
        parentId: null,
        text: '',
        cards: [card],
        from: null,
        audience: input.audience ?? null,
      },
      false,
    )
    return { thread: started.thread, link: `/t/${encodeURIComponent(started.thread.id)}` }
  }

  async resolveAgent(callerId: string, input: Omit<DelegateInput, 'task' | 'title'>) {
    return this.#resolve(this.#thread(callerId), input)
  }

  async otherAgent(callerId: string, provider: ProviderId, model: string) {
    const caller = this.#thread(callerId)
    const statuses = await this.#providers()
    const usable = statuses.filter((status) => status.enabled && status.installed && status.loggedIn)
    const other = usable.find((status) => status.id !== provider)
    if (other) return this.#resolve(caller, { provider: other.id })
    const same = usable.find((status) => status.id === provider)
    const alternative = same?.models.find((option) => option.id !== model)
    return this.#resolve(caller, { provider, ...(alternative ? { model: alternative.id } : { model }) })
  }

  async capabilities(callerId: string) {
    const caller = this.#thread(callerId)
    const statuses = await this.#providers()
    const depth = this.#conversations.depth(caller.id)
    return {
      you: {
        threadId: caller.id,
        provider: caller.provider,
        model: caller.model,
        effort: caller.effort,
        permissionMode: caller.permissionMode,
        depth,
        canDelegate: depth < MAX_SUBTASK_DEPTH,
        worktree: caller.worktree ? { branch: caller.worktree.branch, dir: caller.worktree.dir } : null,
      },
      providers: statuses
        .filter((status) => status.enabled)
        .map((status) => ({
          provider: status.id,
          name: status.name,
          available: status.installed && status.loggedIn === true,
          problem: status.problem,
          defaultModel: status.defaultModel,
          models: [
            ...status.models.map((model) => ({
              id: model.id,
              name: model.name,
              efforts: model.efforts,
              defaultEffort: model.defaultEffort,
            })),
            ...this.#customModels(status.id).map((model) => ({
              id: model.id,
              name: model.name || model.id,
              efforts: [],
              defaultEffort: null,
            })),
          ],
        })),
      permissionModes: PERMISSION_MODES.map((mode) => ({
        mode,
        name: permissionName(mode),
        allowed: permissionRank(mode) <= permissionRank(caller.permissionMode),
      })),
    }
  }

  async #openWorktree(caller: ThreadRecord, owner: string) {
    if (!this.#worktrees) throw new OrchestratorError(ot(caller.language).t1)
    try {
      return await this.#worktrees.create({
        projectId: caller.projectId,
        owner,
        from: this.#conversations.workDir(caller),
      })
    } catch (error) {
      throw new OrchestratorError((error as Error).message)
    }
  }

  async delegate(callerId: string, input: DelegateInput) {
    const caller = this.#thread(callerId)
    if (!this.canDelegate(caller.id)) throw new OrchestratorError(depthLimitMessage(caller.language))
    const task = input.task?.trim()
    if (!task) throw new OrchestratorError(ot(caller.language).t51)
    const isolation = (input.isolation?.trim() || 'shared') as SubtaskIsolation
    if (!SUBTASK_ISOLATIONS.includes(isolation))
      throw new OrchestratorError(ot(caller.language).t52(isolation, SUBTASK_ISOLATIONS.join(ot(caller.language).sep2)))
    const resolved = await this.#resolve(caller, input)
    const id = newThreadId()
    const opened = isolation === 'worktree' ? await this.#openWorktree(caller, id) : null
    const worktree: WorktreeRecord | null = opened?.record ?? caller.worktree
    let started: Awaited<ReturnType<Conversations['open']>>
    try {
      started = await this.#conversations.open(
        {
          id,
          isolation,
          worktree,
          audience: caller.audience,
          projectId: caller.projectId,
          ...resolved,
          title: input.title?.trim() || null,
          parentId: caller.id,
          text: task,
          from: this.#sender(caller),
        },
        true,
      )
    } catch (error) {
      if (opened && !this.#store.get(id))
        await this.#worktrees?.remove(caller.projectId, opened.record, opened.record.from).catch(() => [])
      throw error
    }
    const record = started.subtask as SubtaskRecord
    const own = opened?.record
    return {
      taskId: record.id,
      threadId: started.thread.id,
      title: started.thread.title,
      provider: resolved.provider,
      model: resolved.model,
      effort: resolved.traits.effort,
      permissionMode: resolved.permissionMode,
      isolation,
      ...(worktree ? { worktree: { branch: worktree.branch, dir: worktree.dir } } : {}),
      ...(own
        ? {
            base: own.base.slice(0, 12),
            ...(opened.pending
              ? {
                  note: ot(caller.language).t53(own.from, own.base.slice(0, 7), opened.pending),
                }
              : {}),
          }
        : {}),
      status: record.status,
      link: this.#childLink(caller.id, started.thread.id),
      next: own ? worktreeNext(own.from, own.branch, caller.language) : runningNext(caller.language),
    }
  }

  #ownSubtask(caller: ThreadRecord, taskId: string) {
    const record = this.#store.subtask(taskId)
    const child = record ? this.#store.get(record.threadId) : undefined
    if (!record || !child) throw new OrchestratorError(ot(caller.language).t54(taskId))
    if (child.parentId !== caller.id) throw new OrchestratorError(ot(caller.language).t55(taskId))
    return { record, child }
  }

  #pendingOf(threadId: string, language: Language) {
    return this.#conversations
      .pendingApprovals(threadId)
      .map((approval) =>
        approval.request.kind === 'question'
          ? { approvalId: approval.approvalId, kind: 'question', questions: approval.request.questions }
          : { approvalId: approval.approvalId, kind: approval.request.kind, note: ot(language).t56 },
      )
  }

  async #subtaskView(caller: ThreadRecord, record: SubtaskRecord, child: ThreadRecord) {
    const finished = record.finishedAt !== null
    const report = await this.#report(child)
    return {
      taskId: record.id,
      threadId: child.id,
      title: child.title,
      provider: child.provider,
      model: child.model,
      permissionMode: child.permissionMode,
      status: record.status,
      state: this.#conversations.state(child.id),
      result: finished ? record.result : null,
      ...(report ? { worktree: { ...report, text: worktreeText(report, caller.language) } } : {}),
      finishedAt: iso(record.finishedAt),
      pending: this.#pendingOf(child.id, caller.language),
      link: this.#childLink(caller.id, child.id),
      ...(finished ? {} : { next: runningNext(caller.language) }),
    }
  }

  #markDelivered(record: SubtaskRecord) {
    if (record.finishedAt === null || record.deliveredAt !== null) return
    this.#store.updateSubtask(record.id, { deliveredAt: this.#now() })
  }

  async status(callerId: string, taskId: string) {
    const caller = this.#thread(callerId)
    const { record, child } = this.#ownSubtask(caller, taskId)
    this.#markDelivered(record)
    return this.#subtaskView(caller, record, child)
  }

  async cancel(callerId: string, taskId: string) {
    const caller = this.#thread(callerId)
    const { record, child } = this.#ownSubtask(caller, taskId)
    if (record.status !== 'running') return { taskId, status: record.status, note: ot(caller.language).t57 }
    const now = this.#now()
    this.#store.updateSubtask(record.id, { status: 'cancelled', finishedAt: now, deliveredAt: now })
    await this.#conversations.stop(child.id)
    this.#conversations.publish(child.id)
    return { taskId, status: 'cancelled' as const }
  }

  list(callerId: string, input: ListInput) {
    const caller = this.#thread(callerId)
    const projects = this.#projects.list()
    const projectId = input.allProjects ? null : input.projectId?.trim() || caller.projectId
    if (projectId && !projects.some((project) => project.id === projectId))
      throw new OrchestratorError(ot(caller.language).t58(projectId))
    const ids = new Set(projectId ? [projectId] : projects.map((project) => project.id))
    const names = new Map(projects.map((project) => [project.id, project.title ?? project.name]))
    const all = this.#conversations.listAll(ids)
    const cursor = clampInt(input.cursor, 0, 0, all.length)
    const limit = clampInt(input.limit, LIST_LIMIT_DEFAULT, 1, LIST_LIMIT_MAX)
    const page = all.slice(cursor, cursor + limit)
    return {
      currentThreadId: caller.id,
      projectId,
      total: all.length,
      nextCursor: cursor + limit < all.length ? cursor + limit : null,
      threads: page.map((thread) =>
        this.#listItem(caller, thread, projectId ? null : (names.get(thread.projectId) ?? null)),
      ),
    }
  }

  #listItem(caller: ThreadRecord, thread: ThreadSummary, project: string | null) {
    return {
      threadId: thread.id,
      projectId: thread.projectId,
      ...(project ? { project } : {}),
      title: thread.title,
      provider: thread.provider,
      model: thread.model,
      permissionMode: thread.permissionMode,
      state: thread.state,
      archived: thread.archived,
      parentId: thread.parentId,
      ...(thread.worktree ? { worktree: thread.worktree } : {}),
      ...(thread.subtask ? { taskId: thread.subtask.id, taskStatus: thread.subtask.status } : {}),
      updatedAt: iso(thread.updatedAt),
      link: this.#link(caller, thread),
    }
  }

  read(callerId: string, input: ReadInput) {
    const caller = this.#thread(callerId)
    const thread = this.#thread(input.threadId)
    const view = input.view === 'items' ? 'items' : 'messages'
    const maxChars = clampInt(input.maxChars, ITEM_CHARS_DEFAULT, 200, ITEM_CHARS_MAX)
    const limit = clampInt(input.limit, READ_LIMIT_DEFAULT, 1, READ_LIMIT_MAX)
    const items = this.#store
      .threadItems(thread.id)
      .filter(({ item }) =>
        view === 'items'
          ? true
          : (item.type === 'user' || item.type === 'assistant') && itemText(item, caller.language).trim(),
      )
    const before = clampInt(input.before, items.length, 0, items.length)
    const start = Math.max(0, before - limit)
    const page = items.slice(start, before).map((stored, offset) => {
      const shown = clip(itemText(stored.item, caller.language), maxChars)
      const role = itemRole(stored.item)
      return {
        position: start + offset,
        type: stored.item.type,
        ...(role ? { role } : {}),
        ...(stored.item.type === 'user' && stored.item.from ? { from: stored.item.from } : {}),
        text: shown.text,
        ...(shown.truncated ? { truncated: true } : {}),
        turnId: stored.turnId,
        at: iso(stored.at),
      }
    })
    const record = this.#store.subtaskOf(thread.id)
    if (record && thread.parentId === caller.id && before === items.length) this.#markDelivered(record)
    const summary = this.#conversations.summary(thread)
    return {
      thread: {
        ...this.#listItem(caller, summary, null),
        effort: thread.effort,
        pending: this.#pendingOf(thread.id, caller.language),
      },
      view,
      total: items.length,
      items: page,
      earlier: start > 0 ? start : null,
    }
  }

  async send(callerId: string, input: SendInput, signal?: AbortSignal) {
    const caller = this.#thread(callerId)
    const target = this.#thread(input.threadId)
    if (target.id === caller.id) throw new OrchestratorError(ot(caller.language).t59)
    const text = input.message?.trim()
    if (!text) throw new OrchestratorError(ot(caller.language).t60)
    const problem = permissionProblem(
      target.permissionMode,
      caller.permissionMode,
      ot(caller.language).t61(target.title),
      caller.language,
    )
    if (problem) throw new OrchestratorError(problem)
    const from = this.#sender(caller)
    const mode = input.mode ?? 'auto'
    const child = target.parentId === caller.id
    const result = (delivery: 'started' | 'steered' | 'queued' | 'restarted') => ({
      threadId: target.id,
      delivery,
      link: this.#link(caller, target),
      ...(child ? { next: runningNext(caller.language) } : {}),
    })
    if (mode === 'queue') {
      const delivered = this.#conversations.queue(target.id, text, from)
      return result(delivered === 'turn' ? 'started' : 'queued')
    }
    if (mode === 'restart' && this.#conversations.state(target.id) !== 'idle') {
      await this.#conversations.stop(target.id)
      const state = await this.#conversations.settled(target.id, 15_000, signal)
      if (state === 'gone') throw new OrchestratorError(ot(caller.language).t62)
      if (state !== 'idle') throw new OrchestratorError(ot(caller.language).t63)
      await this.#conversations.send(target.id, text, { from })
      return result('restarted')
    }
    if (this.#conversations.state(target.id) === 'idle') {
      await this.#conversations.send(target.id, text, { from })
      return result('started')
    }
    try {
      const sent = await this.#conversations.send(target.id, text, { from, steer: true })
      return result(sent.delivery === 'steer' ? 'steered' : 'started')
    } catch (error) {
      if (mode !== 'auto') throw error
      const delivered = this.#conversations.queue(target.id, text, from)
      return result(delivered === 'turn' ? 'started' : 'queued')
    }
  }

  #lastTurn(threadId: string) {
    const last = this.#store.turnOutcomes(threadId).at(-1)
    if (!last) return null
    const reply = this.#store.turnReply(threadId, last.turnId)
    const shown = reply ? clip(reply, REPLY_CHARS) : null
    return {
      turnId: last.turnId,
      status: last.data.type,
      ...(last.data.type === 'failed' ? { error: last.data.error } : {}),
      reply: shown?.text ?? null,
      ...(shown?.truncated ? { truncated: true } : {}),
    }
  }

  async wait(callerId: string, input: { threadId: string; timeoutMs?: number }, signal?: AbortSignal) {
    const caller = this.#thread(callerId)
    const target = this.#thread(input.threadId)
    if (target.id === caller.id) throw new OrchestratorError(ot(caller.language).t64)
    const timeout = clampInt(input.timeoutMs, WAIT_DEFAULT_MS, 1000, WAIT_MAX_MS)
    const state = await this.#conversations.settled(target.id, timeout, signal)
    if (state === 'gone') return { threadId: target.id, state, timedOut: false }
    const record = this.#store.subtaskOf(target.id)
    if (state === 'idle' && record && target.parentId === caller.id) this.#markDelivered(record)
    return {
      threadId: target.id,
      state,
      timedOut: state === 'running',
      ...(state === 'waiting' ? { pending: this.#pendingOf(target.id, caller.language) } : {}),
      lastTurn: state === 'running' ? null : this.#lastTurn(target.id),
    }
  }

  async interrupt(callerId: string, threadId: string) {
    const caller = this.#thread(callerId)
    const target = this.#thread(threadId)
    if (target.id === caller.id) throw new OrchestratorError(ot(caller.language).t65)
    if (this.#conversations.state(target.id) === 'idle') return { threadId: target.id, status: 'idle' }
    await this.#conversations.stop(target.id)
    return { threadId: target.id, status: 'stopped' }
  }

  async launch(callerId: string, input: LaunchInput) {
    const caller = this.#thread(callerId)
    const message = input.message?.trim()
    if (!message) throw new OrchestratorError(ot(caller.language).t66)
    const projectId = input.projectId?.trim() || caller.projectId
    if (!this.#projects.list().some((project) => project.id === projectId))
      throw new OrchestratorError(ot(caller.language).t67(projectId))
    const resolved = await this.#resolve(caller, input)
    const opened = await this.#conversations.open(
      {
        projectId,
        ...resolved,
        title: input.title?.trim() || null,
        parentId: null,
        text: message,
        from: this.#sender(caller),
      },
      false,
    )
    return {
      threadId: opened.thread.id,
      projectId,
      title: opened.thread.title,
      provider: resolved.provider,
      model: resolved.model,
      effort: resolved.traits.effort,
      permissionMode: resolved.permissionMode,
      link: `/t/${encodeURIComponent(opened.thread.id)}`,
    }
  }

  rename(callerId: string, input: { threadId?: string; title: string }) {
    const caller = this.#thread(callerId)
    const target = this.#thread(input.threadId?.trim() || caller.id)
    const renamed = this.#conversations.rename(target.id, input.title ?? '', 'agent')
    return { threadId: renamed.id, title: renamed.title }
  }

  answer(callerId: string, input: AnswerInput) {
    const caller = this.#thread(callerId)
    const target = this.#thread(input.threadId)
    if (!this.#isDescendant(caller, target.id)) throw new OrchestratorError(ot(caller.language).t68)
    const pending = this.#conversations.pendingApprovals(target.id)
    const approval = input.approvalId
      ? pending.find((each) => each.approvalId === input.approvalId)
      : pending.find((each) => each.request.kind === 'question')
    if (!approval) throw new OrchestratorError(ot(caller.language).t69)
    if (approval.request.kind !== 'question') throw new OrchestratorError(ot(caller.language).t70)
    const answers: QuestionAnswer[] = (input.answers ?? []).map((answer) => ({
      picked: Array.isArray(answer?.picked) ? answer.picked.filter((label) => typeof label === 'string') : [],
      other: typeof answer?.other === 'string' && answer.other.trim() ? answer.other.trim() : null,
      note: null,
    }))
    const problem = answersProblem(approval.request.questions, answers)
    if (problem) throw new OrchestratorError(problem)
    this.#conversations.respond(
      approval.approvalId,
      { decision: 'accept', feedback: null, answers },
      this.#sender(caller),
    )
    return { threadId: target.id, approvalId: approval.approvalId, answered: true }
  }
}
