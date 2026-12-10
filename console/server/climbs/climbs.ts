import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  ambientLanguage,
  CLIMB_CAPTURE_WAIT_SECONDS,
  CLIMB_ROUNDS_DEFAULT,
  CLIMB_ROUNDS_MAX,
  type ClimbCapturedFrame,
  type ClimbCaptureResponse,
  type ClimbResult,
  type ClimbScopeResponse,
  CONSOLE_CARD_PLUGIN,
  climbRoundName,
  copyOf,
  type HostClimb,
  type Language,
  localized,
  threadViewLink,
} from '@dfs/contracts'
import { MAX_SUBTASK_DEPTH } from '../../shared/api.ts'
import {
  CLIMB_CRITERIA_LIMIT,
  CLIMB_CRITERION_LIMIT,
  CLIMB_CRITERION_SOURCES,
  CLIMB_NOTE_LIMIT,
  CLIMB_PART_PARAM,
  CLIMB_REQUEST_LIMIT,
  CLIMB_STOP_REASON_NAMES,
  CLIMB_SUMMARY_PART,
  CLIMB_WINDOW,
  type ClimbAgent,
  type ClimbCriterion,
  type ClimbCriterionSource,
  type ClimbFrameView,
  type ClimbIssue,
  type ClimbRoundView,
  type ClimbSettings,
  type ClimbStopReason,
  type ClimbView,
  countIssues,
  type UpdateClimbBody,
} from '../../shared/climbs.ts'
import { climbsAgentText } from '../agent-text/climbs/climbs.ts'
import type { TurnOutcome } from '../agents/types.ts'
import { climbsCopy } from '../copy/climbs/climbs.ts'
import type { MediaStore } from '../media.ts'
import type { Orchestrator } from '../orchestrator/orchestrator.ts'
import type { Conversations } from '../threads/conversations.ts'
import { newThreadId, type ThreadRecord } from '../threads/store.ts'
import type { WorktreeRecord, Worktrees } from '../worktrees.ts'
import { improveTask, recommend, resumeTask, reviewTask, severityOf, stopReason, type TaskContext } from './judge.ts'
import { type ClimbRecord, ClimbStore, newClimbId, type RoundRecord } from './store.ts'
import type { ClimbTarget, ClimbTargetSource } from './targets.ts'

export class ClimbError extends Error {}

export const CLIMB_POLL_MS = 1000
export const RESTART_NOTE = (): string => copyOf(climbsCopy).restarted
export const NO_CHANGE = (): string => copyOf(climbsCopy).noChangesReason
export const NOT_SAVED = (): string => copyOf(climbsCopy).noResultReason

export interface PrepareInput {
  target?: string
  title?: string
  dimensions?: unknown
  scope?: unknown
  maxRounds?: unknown
  request?: unknown
  criteria?: unknown
}

export interface ReviewInput {
  issues?: unknown
  summary?: unknown
}

export interface ClimbsOptions {
  db: ConstructorParameters<typeof ClimbStore>[0]
  conversations: Conversations
  orchestrator: Pick<Orchestrator, 'resolveAgent' | 'otherAgent' | 'canDelegate'>
  worktrees: Pick<
    Worktrees,
    'create' | 'provision' | 'commitAll' | 'contains' | 'checkout' | 'removeDir' | 'remove' | 'projectDir'
  >
  targets: ClimbTargetSource
  media: Pick<MediaStore, 'save' | 'path'>
  publish: (climb: { id: string; projectId: string; threadId: string }) => void
  now?: () => number
  sleep?: (ms: number) => Promise<void>
}

type Phase = 'improving' | 'capturing' | 'reviewing'

type Captured = Extract<ClimbCaptureResponse, { done: true }>

class Stopped extends Error {}

function clean(value: unknown, limit: number) {
  return typeof value === 'string' ? value.trim().slice(0, limit) : ''
}

function strings(value: unknown, limit: number) {
  if (!Array.isArray(value)) return []
  return [...new Set(value.filter((entry): entry is string => typeof entry === 'string' && !!entry.trim()))]
    .map((entry) => entry.trim())
    .slice(0, limit)
}

function sourceOf(value: unknown): ClimbCriterionSource {
  return (CLIMB_CRITERION_SOURCES as readonly string[]).includes(value as string)
    ? (value as ClimbCriterionSource)
    : 'rule'
}

export function parseCriteria(value: unknown, dimensions: readonly string[]): ClimbCriterion[] {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  return value
    .flatMap((entry): ClimbCriterion[] => {
      const fields = (typeof entry === 'string' ? { text: entry } : entry) as Record<string, unknown> | null
      const text = clean(fields?.text, CLIMB_CRITERION_LIMIT)
      if (!text || seen.has(text)) return []
      seen.add(text)
      const dimension = typeof fields?.dimension === 'string' ? fields.dimension : null
      return [
        {
          text,
          dimension: dimension && dimensions.includes(dimension) ? dimension : null,
          source: sourceOf(fields?.source),
        },
      ]
    })
    .slice(0, CLIMB_CRITERIA_LIMIT)
}

function rounds(value: unknown) {
  const number = typeof value === 'number' && Number.isFinite(value) ? Math.trunc(value) : CLIMB_ROUNDS_DEFAULT
  return Math.min(CLIMB_ROUNDS_MAX, Math.max(1, number))
}

export function parseIssues(value: unknown, language: Language = 'zh'): ClimbIssue[] | string {
  const t = climbsAgentText[language]
  if (!Array.isArray(value)) return t.issuesArray
  const issues: ClimbIssue[] = []
  for (const [index, entry] of value.entries()) {
    const fields = (entry && typeof entry === 'object' ? entry : {}) as Record<string, unknown>
    const severity = severityOf(fields.severity)
    if (!severity) return t.badSeverity(index + 1)
    const text = clean(fields.text, 1000)
    if (!text) return t.noText(index + 1)
    const at = typeof fields.at === 'number' && Number.isFinite(fields.at) && fields.at >= 0 ? fields.at : null
    const scope = clean(fields.scope, 200) || null
    issues.push({ severity, scope, at, text })
  }
  return issues
}

export class Climbs {
  readonly store: ClimbStore
  readonly #conversations: Conversations
  readonly #orchestrator: ClimbsOptions['orchestrator']
  readonly #worktrees: ClimbsOptions['worktrees']
  readonly #targets: ClimbTargetSource
  readonly #media: ClimbsOptions['media']
  readonly #publish: ClimbsOptions['publish']
  readonly #now: () => number
  readonly #sleep: (ms: number) => Promise<void>
  readonly #loops = new Map<string, Promise<void>>()
  readonly #stops = new Map<string, AbortController>()
  readonly #turns = new Map<string, (outcome: TurnOutcome) => void>()
  readonly #captured = new Map<string, ClimbCapturedFrame[]>()

  constructor(options: ClimbsOptions) {
    this.store = new ClimbStore(options.db)
    this.#conversations = options.conversations
    this.#orchestrator = options.orchestrator
    this.#worktrees = options.worktrees
    this.#targets = options.targets
    this.#media = options.media
    this.#publish = options.publish
    this.#now = options.now ?? Date.now
    this.#sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)))
    this.#conversations.turnObservers.add((thread, _turnId, outcome) => {
      const resolve = this.#turns.get(thread.id)
      if (!resolve) return
      this.#turns.delete(thread.id)
      resolve(outcome)
    })
  }

  #get(id: string) {
    const climb = this.store.get(id)
    if (!climb) throw new ClimbError(copyOf(climbsCopy).notFound)
    return climb
  }

  #changed(climb: Pick<ClimbRecord, 'id' | 'projectId' | 'threadId'>) {
    this.#publish({ id: climb.id, projectId: climb.projectId, threadId: climb.threadId })
  }

  #update(id: string, patch: Parameters<ClimbStore['update']>[1]) {
    const climb = this.store.update(id, patch, this.#now()) as ClimbRecord
    this.#changed(climb)
    return climb
  }

  #updateRound(climb: ClimbRecord, n: number, patch: Parameters<ClimbStore['updateRound']>[2]) {
    const round = this.store.updateRound(climb.id, n, patch) as RoundRecord
    this.store.update(climb.id, {}, this.#now())
    this.#changed(climb)
    return round
  }

  #target(climb: Pick<ClimbRecord, 'target'>) {
    const target = this.#targets.find(climb.target)
    if (!target) throw new ClimbError(copyOf(climbsCopy).noTarget(climb.target))
    return target
  }

  #result(climb: Pick<ClimbRecord, 'target'>): ClimbResult {
    return this.#targets.find(climb.target)?.declaration.result ?? 'commit'
  }

  #checksName(climb: Pick<ClimbRecord, 'target'>) {
    return this.#result(climb) === 'proposal' ? copyOf(climbsCopy).checks : copyOf(climbsCopy).measuredChecks
  }

  #thread(threadId: string) {
    const thread = this.#conversations.store.get(threadId)
    if (!thread) throw new ClimbError(copyOf(climbsCopy).threadGone)
    return thread
  }

  roleOf(threadId: string): 'improver' | 'reviewer' | null {
    if (this.store.byImprover(threadId)) return 'improver'
    if (this.store.byReviewer(threadId)) return 'reviewer'
    return null
  }

  targets() {
    return this.#targets.list()
  }

  async scope(projectId: string, targetId: string): Promise<ClimbScopeResponse> {
    const target = this.#targets.find(targetId)
    if (!target) return { items: [], problem: copyOf(climbsCopy).noTarget(targetId) }
    try {
      return await this.#targets.scope(projectId, target, ambientLanguage())
    } catch (error) {
      return { items: [], problem: (error as Error).message }
    }
  }

  async #labels(projectId: string, target: ClimbTarget, scope: readonly string[], language: Language) {
    if (!scope.length) return {}
    const options = await this.#targets.scope(projectId, target, language).catch(() => null)
    const labels: Record<string, string> = {}
    for (const id of scope) labels[id] = options?.items.find((item) => item.id === id)?.label ?? id
    return labels
  }

  async #agent(callerId: string, agent: Partial<ClimbAgent> | undefined): Promise<ClimbAgent> {
    const resolved = await this.#orchestrator.resolveAgent(callerId, {
      provider: agent?.provider,
      model: agent?.model,
      ...(agent && 'effort' in agent ? { effort: agent.effort ?? null } : {}),
    })
    return { provider: resolved.provider, model: resolved.model, effort: resolved.traits.effort }
  }

  async prepare(callerId: string, input: PrepareInput) {
    const caller = this.#thread(callerId)
    if (this.store.byImprover(caller.id) || this.store.byReviewer(caller.id))
      throw new ClimbError(climbsAgentText[caller.language].nested)
    if (!this.#orchestrator.canDelegate(caller.id)) throw new ClimbError(copyOf(climbsCopy).depth(MAX_SUBTASK_DEPTH))
    const targets = this.#targets.list()
    const target = (input.target ? this.#targets.find(input.target) : targets[0]) ?? null
    if (!target)
      throw new ClimbError(
        targets.length
          ? climbsAgentText[caller.language].noTargetFor(
              input.target ?? '',
              targets.map((each) => each.declaration.target).join(climbsAgentText[caller.language].separator),
            )
          : copyOf(climbsCopy).noTargets,
      )
    const dimensionIds = target.declaration.dimensions.map((dimension) => dimension.id)
    const dimensions = strings(input.dimensions, 8).filter((id) => dimensionIds.includes(id))
    const scope = strings(input.scope, 200)
    const improver = await this.#agent(caller.id, undefined)
    const other = await this.#orchestrator.otherAgent(caller.id, improver.provider, improver.model)
    const settings: ClimbSettings = {
      dimensions,
      scope,
      maxRounds: rounds(input.maxRounds),
      request: clean(input.request, CLIMB_REQUEST_LIMIT),
      criteria: parseCriteria(input.criteria, dimensionIds),
      improver,
      reviewer: { provider: other.provider, model: other.model, effort: other.traits.effort },
    }
    const id = newClimbId()
    const now = this.#now()
    const climb = this.store.create({
      id,
      projectId: caller.projectId,
      threadId: caller.id,
      plugin: target.plugin,
      target: target.declaration.target,
      title: clean(input.title, 80) || copyOf(climbsCopy).title(localized(target.declaration.name)),
      status: 'draft',
      stopReason: null,
      error: null,
      settings,
      scopeLabels: await this.#labels(caller.projectId, target, scope, caller.language),
      improverId: newThreadId(),
      worktree: null,
      picked: null,
      merged: null,
      createdAt: now,
      startedAt: null,
      stoppedAt: null,
    })
    this.#card(climb, false)
    this.#changed(climb)
    return climb
  }

  async update(id: string, body: UpdateClimbBody) {
    const climb = this.#get(id)
    if (climb.status !== 'draft') throw new ClimbError(copyOf(climbsCopy).started)
    const target = this.#target(climb)
    const dimensionIds = target.declaration.dimensions.map((dimension) => dimension.id)
    const settings: ClimbSettings = { ...climb.settings }
    if (body.dimensions !== undefined)
      settings.dimensions = strings(body.dimensions, 8).filter((dimension) => dimensionIds.includes(dimension))
    if (body.scope !== undefined) settings.scope = strings(body.scope, 200)
    if (body.maxRounds !== undefined) settings.maxRounds = rounds(body.maxRounds)
    if (body.request !== undefined) settings.request = clean(body.request, CLIMB_REQUEST_LIMIT)
    if (body.criteria !== undefined) settings.criteria = parseCriteria(body.criteria, dimensionIds)
    try {
      if (body.improver) settings.improver = await this.#agent(climb.threadId, body.improver)
      if (body.reviewer) settings.reviewer = await this.#agent(climb.threadId, body.reviewer)
    } catch (error) {
      throw new ClimbError((error as Error).message)
    }
    const scopeLabels =
      body.scope === undefined
        ? climb.scopeLabels
        : await this.#labels(climb.projectId, target, settings.scope, this.#language(climb))
    return this.#update(id, { settings, scopeLabels })
  }

  async start(id: string) {
    const climb = this.#get(id)
    if (climb.status !== 'draft') throw new ClimbError(copyOf(climbsCopy).alreadyStarted)
    if (!climb.settings.dimensions.length) throw new ClimbError(copyOf(climbsCopy).needDimensions)
    if (!climb.settings.criteria.length && !climb.settings.request)
      throw new ClimbError(copyOf(climbsCopy).needCriteria)
    this.#target(climb)
    const parent = this.#thread(climb.threadId)
    for (const agent of [climb.settings.improver, climb.settings.reviewer]) {
      try {
        await this.#orchestrator.resolveAgent(parent.id, {
          provider: agent.provider,
          model: agent.model,
          effort: agent.effort,
        })
      } catch (error) {
        throw new ClimbError((error as Error).message)
      }
    }
    if (this.#result(climb) === 'proposal') {
      const started = this.#update(id, { status: 'running', startedAt: this.#now(), stopReason: null, error: null })
      this.#loop(started.id)
      return started
    }
    const from = this.#conversations.workDir(parent)
    let opened: Awaited<ReturnType<ClimbsOptions['worktrees']['create']>>
    try {
      opened = await this.#worktrees.create({ projectId: climb.projectId, owner: climb.improverId, from })
    } catch (error) {
      throw new ClimbError((error as Error).message)
    }
    await this.#worktrees.provision(climb.projectId, from, opened.record.root).catch(() => 0)
    const started = this.#update(id, {
      status: 'running',
      worktree: opened.record,
      startedAt: this.#now(),
      stopReason: null,
      error: null,
    })
    this.#loop(started.id)
    return started
  }

  #loop(id: string) {
    if (this.#loops.has(id)) return
    const controller = new AbortController()
    this.#stops.set(id, controller)
    const run = this.#run(id, controller.signal)
      .catch(() => {})
      .finally(() => {
        this.#loops.delete(id)
        this.#stops.delete(id)
      })
    this.#loops.set(id, run)
  }

  idle(id: string) {
    return this.#loops.get(id) ?? Promise.resolve()
  }

  async stop(id: string) {
    const climb = this.#get(id)
    if (climb.status !== 'running') throw new ClimbError(copyOf(climbsCopy).notRunning)
    this.#stops.get(id)?.abort()
    for (const threadId of this.#activeThreads(climb)) await this.#conversations.stop(threadId).catch(() => {})
    await this.idle(id)
    return this.#get(id)
  }

  #activeThreads(climb: ClimbRecord) {
    const ids = [climb.improverId, ...this.store.rounds(climb.id).flatMap((round) => round.reviewerId ?? [])]
    return ids.filter(
      (threadId) => this.#conversations.store.get(threadId) && this.#conversations.state(threadId) !== 'idle',
    )
  }

  async resume(id: string) {
    const climb = this.#get(id)
    if (climb.status !== 'interrupted' && !(climb.status === 'stopped' && climb.stopReason === 'failed'))
      throw new ClimbError(copyOf(climbsCopy).notResumable)
    if (!climb.worktree && this.#result(climb) === 'commit') throw new ClimbError(copyOf(climbsCopy).worktreeGoneResume)
    const resumed = this.#update(id, { status: 'running', stopReason: null, error: null, stoppedAt: null })
    this.#loop(resumed.id)
    return resumed
  }

  note(id: string, n: number, text: string) {
    const climb = this.#get(id)
    if (climb.status === 'closed') throw new ClimbError(copyOf(climbsCopy).closed)
    const round = this.store.round(id, n)
    if (!round) throw new ClimbError(copyOf(climbsCopy).noRound(climbRoundName(n)))
    const note = clean(text, CLIMB_NOTE_LIMIT) || null
    this.#updateRound(climb, n, { note, noteDelivered: false })
    return this.#get(id)
  }

  async pick(id: string, n: number) {
    const climb = this.#get(id)
    if (climb.status === 'running' || climb.status === 'draft') throw new ClimbError(copyOf(climbsCopy).stopFirst)
    if (climb.status === 'closed') throw new ClimbError(copyOf(climbsCopy).closed)
    if (this.#result(climb) === 'proposal')
      throw new ClimbError(copyOf(climbsCopy).proposalOnly(localized(this.#target(climb).pluginName)))
    const round = this.store.round(id, n)
    if (!round?.commit || n < 1) throw new ClimbError(copyOf(climbsCopy).needCommit)
    if (!climb.worktree) throw new ClimbError(copyOf(climbsCopy).worktreeGone)
    const parent = this.#thread(climb.threadId)
    const t = climbsAgentText[parent.language]
    const text = [
      t.pickedHead(climb.title, climbRoundName(n, parent.language)),
      t.pickedMerge(
        climb.worktree.from,
        round.commit.slice(0, 12),
        climb.worktree.branch,
        climbRoundName(n, parent.language),
      ),
      t.pickedTail,
    ].join('\n')
    if (this.#conversations.state(parent.id) !== 'idle') throw new ClimbError(copyOf(climbsCopy).threadRunning)
    const picked = this.#update(id, { picked: n, merged: null })
    await this.#conversations.send(parent.id, { text })
    return picked
  }

  async close(id: string) {
    const climb = this.#get(id)
    if (climb.status === 'running') throw new ClimbError(copyOf(climbsCopy).stopClimb)
    if (climb.status === 'closed') return climb
    if (this.#activeThreads(climb).length) throw new ClimbError(copyOf(climbsCopy).childrenRunning)
    if (climb.worktree) {
      for (const round of this.store.rounds(id))
        await this.#worktrees.removeDir(climb.projectId, this.#roundRoot(climb, round.n), climb.worktree.from)
      await this.#worktrees.remove(climb.projectId, climb.worktree, climb.worktree.from)
    }
    return this.#update(id, { status: 'closed' })
  }

  #roundRoot(climb: ClimbRecord, n: number) {
    return join(this.#worktrees.projectDir(climb.projectId), `${climb.improverId}.r${n}`)
  }

  async checkout(id: string, n: number) {
    const climb = this.#get(id)
    const round = this.store.round(id, n)
    if (!round?.commit || !climb.worktree) throw new ClimbError(copyOf(climbsCopy).noCommit(climbRoundName(n)))
    if (climb.status === 'closed') throw new ClimbError(copyOf(climbsCopy).removed)
    const root = this.#roundRoot(climb, n)
    const created = await this.#worktrees.checkout(climb.projectId, {
      from: climb.worktree.from,
      root,
      commit: round.commit,
    })
    if (created) await this.#worktrees.provision(climb.projectId, climb.worktree.from, root).catch(() => 0)
    const prefix = climb.worktree.dir.slice(climb.worktree.root.length)
    return { root: `${root}${prefix}` }
  }

  async review(callerId: string, input: ReviewInput) {
    const language = this.#conversations.store.get(callerId)?.language ?? 'zh'
    const t = climbsAgentText[language]
    const round = this.store.byReviewer(callerId)
    if (!round) throw new ClimbError(t.reviewOnly)
    const climb = this.#get(round.climbId)
    if (round.status !== 'reviewing') throw new ClimbError(t.notReviewing(climbRoundName(round.n, language)))
    const parsed = parseIssues(input.issues ?? [], language)
    if (typeof parsed === 'string') throw new ClimbError(parsed)
    const scopes = new Map(round.frames.flatMap((frame) => (frame.scope ? [[frame.label, frame.scope] as const] : [])))
    const issues = parsed.map((issue) => ({ ...issue, scope: (issue.scope && scopes.get(issue.scope)) ?? issue.scope }))
    const summary = clean(input.summary, 2000) || null
    this.#updateRound(climb, round.n, { issues, review: summary })
    const counts = countIssues(issues)
    return {
      round: round.n,
      received: issues.length,
      counts,
      next: t.received,
    }
  }

  async #view(climb: ClimbRecord): Promise<ClimbView> {
    const target = this.#targets.find(climb.target)
    const records = this.store.rounds(climb.id)
    const roundViews: ClimbRoundView[] = records.map((round) => ({
      n: round.n,
      status: round.status,
      commit: round.commit,
      changes: round.changes,
      files: round.files,
      frames: round.frames,
      report: round.report,
      content: round.content,
      failed: round.failed,
      issues: round.issues,
      counts: round.issues ? countIssues(round.issues) : null,
      review: round.review,
      reviewerThreadId: round.reviewerId,
      note: round.note,
      error: round.error ?? round.problem,
      startedAt: round.startedAt,
      finishedAt: round.finishedAt,
    }))
    let merged = climb.merged
    if (climb.picked !== null && merged === null && climb.worktree) {
      const commit = records.find((round) => round.n === climb.picked)?.commit
      if (commit && (await this.#worktrees.contains(climb.worktree.from, commit))) {
        merged = climb.picked
        this.store.update(climb.id, { merged }, this.#now())
      }
    }
    return {
      id: climb.id,
      projectId: climb.projectId,
      threadId: climb.threadId,
      title: climb.title,
      target: {
        id: climb.target,
        name: target?.declaration.name ?? climb.target,
        plugin: target?.plugin ?? climb.plugin,
        pluginName: target?.pluginName ?? climb.plugin,
        window: target?.declaration.window ?? null,
        result: this.#result(climb),
        dimensions: target?.declaration.dimensions ?? [],
        available: !!target,
      },
      status: climb.status,
      stopReason: climb.stopReason,
      error: climb.error,
      settings: climb.settings,
      scopeLabels: climb.scopeLabels,
      improverThreadId: this.#conversations.store.get(climb.improverId) ? climb.improverId : null,
      worktree: climb.worktree ? { branch: climb.worktree.branch, dir: climb.worktree.dir } : null,
      rounds: roundViews,
      recommended: recommend(this.#judged(records), this.#checksName(climb)),
      picked: climb.picked,
      merged,
      createdAt: climb.createdAt,
      startedAt: climb.startedAt,
      stoppedAt: climb.stoppedAt,
    }
  }

  async view(id: string) {
    return this.#view(this.#get(id))
  }

  async host(projectId: string): Promise<HostClimb[]> {
    return this.store.list(projectId).flatMap((climb) => {
      if (climb.status === 'draft') return []
      const records = this.store.rounds(climb.id)
      return [
        {
          id: climb.id,
          title: climb.title,
          target: climb.target,
          status: climb.status,
          threadId: climb.threadId,
          improverThreadId: climb.improverId,
          link: threadViewLink(climb.threadId, { window: CLIMB_WINDOW, key: climb.id }),
          recommended: recommend(this.#judged(records))?.n ?? null,
          rounds: records.map((round) => ({
            n: round.n,
            status: round.status,
            commit: round.commit,
            changes: round.changes,
            frames: round.frames.map((frame) => ({
              hash: frame.hash,
              mimeType: frame.mimeType,
              label: frame.label,
              at: frame.at,
              scope: frame.scope,
            })),
            report: round.report,
            failed: round.failed,
            issues: round.issues,
            review: round.review,
            note: round.note,
          })),
        },
      ]
    })
  }

  #judged(records: readonly RoundRecord[]) {
    return records.map((round) => ({
      n: round.n,
      done: round.status === 'done',
      issues: round.issues,
      failed: round.failed,
    }))
  }

  recover() {
    for (const climb of this.store.withStatus('running')) {
      for (const round of this.store.rounds(climb.id))
        if (round.status !== 'done' && round.status !== 'failed')
          this.store.updateRound(climb.id, round.n, { status: 'interrupted', error: RESTART_NOTE() })
      this.store.update(climb.id, { status: 'interrupted', stoppedAt: this.#now() }, this.#now())
    }
  }

  #language(climb: ClimbRecord): Language {
    return this.#conversations.store.get(climb.threadId)?.language ?? 'zh'
  }

  #context(climb: ClimbRecord): TaskContext {
    const language = this.#language(climb)
    const target = this.#targets.find(climb.target)
    const names = new Map(
      (target?.declaration.dimensions ?? []).map((dimension) => [dimension.id, localized(dimension.name, language)]),
    )
    return {
      language,
      climbId: climb.id,
      result: this.#result(climb),
      title: climb.title,
      targetName: localized(target?.declaration.name ?? climb.target, language),
      pluginName: localized(target?.pluginName ?? climb.plugin, language),
      scope: climb.settings.scope.map((id) => climb.scopeLabels[id] ?? id),
      dimensions: climb.settings.dimensions.map((id) => names.get(id) ?? id),
      request: climb.settings.request,
      criteria: [
        ...climb.settings.criteria.filter(
          (criterion) => !criterion.dimension || climb.settings.dimensions.includes(criterion.dimension),
        ),
        ...(climb.settings.request
          ? [{ text: climb.settings.request, dimension: null, source: 'owner' as const }]
          : []),
      ],
    }
  }

  #waitTurn(threadId: string, signal: AbortSignal) {
    return new Promise<TurnOutcome>((resolve) => {
      const done = (outcome: TurnOutcome) => {
        signal.removeEventListener('abort', aborted)
        resolve(outcome)
      }
      const aborted = () => {
        if (this.#turns.get(threadId) === done) this.#turns.delete(threadId)
        resolve({ status: 'interrupted', reason: copyOf(climbsCopy).ownerStopped })
      }
      this.#turns.set(threadId, done)
      signal.addEventListener('abort', aborted, { once: true })
    })
  }

  async #run(id: string, signal: AbortSignal) {
    try {
      for (;;) {
        if (signal.aborted) throw new Stopped()
        const climb = this.#get(id)
        if (climb.status !== 'running') return
        const records = this.store.rounds(id)
        const last = records.at(-1)
        if (last && last.status === 'done') {
          const reason = stopReason(this.#judged(records), climb.settings.maxRounds)
          if (reason) return this.#finish(id, reason, null)
          await this.#round(climb, last.n + 1, 'improving', signal)
          continue
        }
        if (!last) {
          await this.#round(climb, 0, 'capturing', signal)
          continue
        }
        if (last.issues) {
          this.#updateRound(climb, last.n, { status: 'done', error: null, finishedAt: this.#now() })
          continue
        }
        const phase: Phase =
          last.frames.length || last.report || last.content
            ? 'reviewing'
            : last.commit || last.n === 0
              ? 'capturing'
              : 'improving'
        await this.#round(climb, last.n, phase, signal, true)
      }
    } catch (error) {
      if (error instanceof Detached) return
      if (error instanceof Stopped || signal.aborted) return this.#finish(id, 'owner', null)
      if (error instanceof Interrupted) return this.#interrupt(id, error.message)
      return this.#finish(id, 'failed', (error as Error).message)
    }
  }

  #interrupt(id: string, reason: string) {
    const climb = this.#get(id)
    for (const round of this.store.rounds(id))
      if (round.status !== 'done' && round.status !== 'failed')
        this.store.updateRound(id, round.n, { status: 'interrupted', error: reason })
    this.#update(climb.id, { status: 'interrupted', stoppedAt: this.#now() })
  }

  #finish(id: string, reason: ClimbStopReason, error: string | null) {
    for (const round of this.store.rounds(id))
      if (round.status !== 'done' && round.status !== 'failed')
        this.store.updateRound(id, round.n, {
          status: reason === 'failed' ? 'failed' : 'interrupted',
          error: error ?? localized(CLIMB_STOP_REASON_NAMES[reason]),
          finishedAt: this.#now(),
        })
    const climb = this.#update(id, { status: 'stopped', stopReason: reason, error, stoppedAt: this.#now() })
    this.#card(climb, true)
  }

  #card(climb: ClimbRecord, summary: boolean) {
    try {
      this.#conversations.addCard(climb.threadId, null, {
        plugin: CONSOLE_CARD_PLUGIN,
        window: CLIMB_WINDOW,
        key: climb.id,
        params: summary ? { [CLIMB_PART_PARAM]: CLIMB_SUMMARY_PART } : {},
        title: summary ? copyOf(climbsCopy).summaryTitle(climb.title) : climb.title,
      })
    } catch {}
  }

  async #round(climb: ClimbRecord, n: number, phase: Phase, signal: AbortSignal, resumed = false) {
    if (!this.store.round(climb.id, n)) this.store.addRound(climb.id, n, phase, this.#now())
    else this.#updateRound(climb, n, { status: phase, error: null })
    this.#changed(climb)
    const proposal = this.#result(climb) === 'proposal'
    if (phase === 'improving')
      await (proposal ? this.#propose(climb, n, signal, resumed) : this.#improve(climb, n, signal, resumed))
    if (phase === 'capturing' || (phase === 'improving' && !proposal))
      await this.#capture(this.#get(climb.id), n, signal)
    await this.#review(this.#get(climb.id), n, signal)
    this.#updateRound(climb, n, { status: 'done', finishedAt: this.#now(), error: null })
  }

  #openInput(climb: ClimbRecord, agent: ClimbAgent, parent: ThreadRecord, worktree: WorktreeRecord | null) {
    return {
      projectId: climb.projectId,
      provider: agent.provider,
      model: agent.model,
      permissionMode: parent.permissionMode,
      traits: { effort: agent.effort, fast: false, ultracode: false },
      parentId: parent.id,
      worktree,
      from: null,
    }
  }

  #stillRunning(climbId: string) {
    if (this.store.get(climbId)?.status !== 'running') throw new Detached()
  }

  async #turn(climbId: string, threadId: string, start: () => Promise<unknown>, signal: AbortSignal) {
    const ended = this.#waitTurn(threadId, signal)
    try {
      await start()
    } catch (error) {
      this.#turns.delete(threadId)
      throw error
    }
    const outcome = await ended
    if (signal.aborted) throw new Stopped()
    this.#stillRunning(climbId)
    if (outcome.status === 'interrupted') throw new Interrupted(outcome.reason ?? copyOf(climbsCopy).threadStopped)
    if (outcome.status === 'failed') throw new Error(outcome.error)
    return outcome
  }

  async #improverTurn(
    climb: ClimbRecord,
    n: number,
    signal: AbortSignal,
    resumed: boolean,
    worktree: WorktreeRecord | null,
  ) {
    const parent = this.#thread(climb.threadId)
    const records = this.store.rounds(climb.id)
    const previous = records.filter((round) => round.n < n && round.status === 'done' && round.issues).at(-1)
    const notes = records.filter((round) => round.note && !round.noteDelivered && round.n < n)
    const existing = this.#conversations.store.get(climb.improverId)
    const given = notes.map((round) => ({ n: round.n, text: round.note as string }))
    const task =
      resumed && existing
        ? resumeTask(n, given, this.#language(climb))
        : improveTask(
            this.#context(climb),
            n,
            previous ? { n: previous.n, issues: previous.issues ?? [] } : null,
            given,
          )
    await this.#turn(
      climb.id,
      climb.improverId,
      () =>
        existing
          ? this.#conversations.send(climb.improverId, { text: task })
          : this.#conversations.open(
              {
                ...this.#openInput(
                  climb,
                  climb.settings.improver,
                  parent,
                  worktree ? { ...worktree, owner: climb.improverId } : null,
                ),
                id: climb.improverId,
                title: copyOf(climbsCopy).improveTitle(climb.title),
                text: task,
              },
              false,
            ),
      signal,
    )
    for (const round of notes) this.store.updateRound(climb.id, round.n, { noteDelivered: true })
    return records
  }

  async #improve(climb: ClimbRecord, n: number, signal: AbortSignal, resumed: boolean) {
    const worktree = climb.worktree as WorktreeRecord
    const records = await this.#improverTurn(climb, n, signal, resumed, worktree)
    const since = records.filter((round) => round.n < n && round.commit).at(-1)?.commit ?? worktree.base
    const commit = () =>
      this.#worktrees.commitAll(
        climb.projectId,
        worktree.root,
        copyOf(climbsCopy).roundTitle(climb.title, climbRoundName(n)),
        since,
      )
    let committed = await commit()
    if (!committed.files.length) {
      await this.#turn(
        climb.id,
        climb.improverId,
        () => this.#conversations.send(climb.improverId, { text: climbsAgentText[this.#language(climb)].noChanges }),
        signal,
      )
      committed = await commit()
    }
    const reply = this.#lastReply(climb.improverId)
    if (!committed.files.length) {
      this.#updateRound(climb, n, { changes: reply })
      throw new ClimbError(NO_CHANGE())
    }
    this.#updateRound(climb, n, {
      commit: committed.commit,
      files: committed.files,
      changes: reply,
      status: 'capturing',
    })
  }

  async #propose(climb: ClimbRecord, n: number, signal: AbortSignal, resumed: boolean) {
    await this.#improverTurn(climb, n, signal, resumed, null)
    let captured = await this.#fetchCapture(climb, n, signal)
    if (captured.empty) {
      await this.#turn(
        climb.id,
        climb.improverId,
        () => this.#conversations.send(climb.improverId, { text: climbsAgentText[this.#language(climb)].noResult }),
        signal,
      )
      captured = await this.#fetchCapture(climb, n, signal)
    }
    const reply = this.#lastReply(climb.improverId)
    if (captured.empty) {
      this.#updateRound(climb, n, { changes: reply })
      throw new ClimbError(NOT_SAVED())
    }
    this.#updateRound(climb, n, { changes: reply })
    this.#saveCapture(climb, n, captured)
  }

  #lastReply(threadId: string) {
    const outcome = this.#conversations.store.turnOutcomes(threadId).at(-1)
    return outcome ? this.#conversations.store.turnReply(threadId, outcome.turnId) : null
  }

  #captureRoot(climb: ClimbRecord) {
    if (climb.worktree) return climb.worktree.dir
    return this.#conversations.workDir(this.#thread(climb.threadId))
  }

  async #fetchCapture(climb: ClimbRecord, n: number, signal: AbortSignal): Promise<Captured> {
    this.#updateRound(climb, n, { status: 'capturing' })
    const target = this.#target(climb)
    const root = this.#captureRoot(climb)
    for (;;) {
      if (signal.aborted) throw new Stopped()
      const response = await this.#targets.capture(
        climb.projectId,
        target,
        {
          root,
          scope: climb.settings.scope,
          dimensions: climb.settings.dimensions,
          waitSeconds: CLIMB_CAPTURE_WAIT_SECONDS,
          climbId: climb.id,
          round: n,
        },
        signal,
        this.#language(climb),
      )
      this.#stillRunning(climb.id)
      if (response.done) return response
      await this.#sleep(CLIMB_POLL_MS)
    }
  }

  #saveCapture(climb: ClimbRecord, n: number, response: Captured) {
    const frames: ClimbFrameView[] = response.frames.flatMap((frame) => {
      const saved = this.#media.save({ mimeType: frame.mimeType, data: frame.data, caption: frame.label })
      return saved ? [{ ...saved, label: frame.label, at: frame.at, scope: frame.scope }] : []
    })
    this.#captured.set(`${climb.id}:${n}`, response.frames)
    this.#updateRound(climb, n, {
      frames,
      report: response.report,
      content: response.content?.trim() ? response.content : null,
      failed: response.failed,
      problem: response.problem,
      status: 'reviewing',
    })
  }

  async #capture(climb: ClimbRecord, n: number, signal: AbortSignal) {
    if (n === 0 && climb.worktree && !this.store.round(climb.id, 0)?.commit)
      this.#updateRound(climb, 0, { commit: climb.worktree.base })
    this.#saveCapture(climb, n, await this.#fetchCapture(climb, n, signal))
  }

  async #images(climb: ClimbRecord, round: RoundRecord) {
    const cached = this.#captured.get(`${climb.id}:${round.n}`)
    if (cached) return cached.map((frame) => ({ data: frame.data, mimeType: frame.mimeType }))
    const images = await Promise.all(
      round.frames.map(async (frame) => {
        const file = this.#media.path(frame)
        const data = file ? await readFile(file).catch(() => null) : null
        return data ? [{ data: data.toString('base64'), mimeType: frame.mimeType }] : []
      }),
    )
    return images.flat()
  }

  async #review(climb: ClimbRecord, n: number, signal: AbortSignal) {
    const parent = this.#thread(climb.threadId)
    const round = this.#updateRound(climb, n, { status: 'reviewing', issues: null, review: null })
    const images = await this.#images(climb, round)
    const reviewerId = newThreadId()
    this.#updateRound(climb, n, { reviewerId })
    const task = reviewTask(this.#context(climb), n, round)
    await this.#turn(
      climb.id,
      reviewerId,
      () =>
        this.#conversations.open(
          {
            ...this.#openInput(climb, climb.settings.reviewer, parent, climb.worktree),
            id: reviewerId,
            title: copyOf(climbsCopy).reviewTitle(climb.title, climbRoundName(n)),
            text: task,
            images,
          },
          false,
        ),
      signal,
    )
    if (this.store.round(climb.id, n)?.issues) return
    await this.#turn(
      climb.id,
      reviewerId,
      () => this.#conversations.send(reviewerId, { text: climbsAgentText[this.#language(climb)].noReview }),
      signal,
    )
    if (!this.store.round(climb.id, n)?.issues) throw new Error(copyOf(climbsCopy).noReviewReason(climbRoundName(n)))
  }
}

class Interrupted extends Error {}

class Detached extends Error {}

export function climbLink(climb: Pick<ClimbRecord, 'id' | 'threadId'>) {
  return threadViewLink(climb.threadId, { window: CLIMB_WINDOW, key: climb.id })
}
