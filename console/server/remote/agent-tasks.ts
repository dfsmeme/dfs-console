import type { Language } from '@dfs/contracts'
import { DEFAULT_MODEL_TRAITS, type RemoteProjectView, remoteProjectId } from '../../shared/api.ts'
import type { Database } from '../db.ts'
import type { MediaStore } from '../media.ts'
import type { Conversations } from '../threads/conversations.ts'
import { AgentHistory } from './agent-history.ts'
import type { RemoteBridge } from './bridge.ts'
import { RemoteError } from './files.ts'
import { fingerprintOf } from './identity.ts'
import { nonce, relationshipFor } from './peer-handshake.ts'
import { unverifiedTask } from './project-access.ts'
import { hasHistoryProjectAccess, type ProjectTasks } from './project-tasks.ts'
import type { RemoteOp } from './protocol.ts'
import type { RemoteService } from './service.ts'
import type { Relationship } from './store.ts'
import {
  Availability,
  checked,
  delegatedTurn,
  HistoryDecision,
  type HistoryGrant,
  HistoryReview,
  type Intent,
  problem,
  type Target,
} from './task-protocol.ts'
import type { RemoteThreads } from './threads.ts'
import { digestOf } from './writes.ts'

export interface AgentRuntime {
  threads: RemoteThreads
  conversations: Conversations
  media: MediaStore
  enabled(): boolean
  model(): Promise<string | null>
}

interface Accepted {
  questions: boolean
  waiting?: boolean
  intent: Intent
  view: Availability
  host: Relationship | null
  connection?: AbortSignal
  checking?: AbortSignal
  phase: 'preparing' | 'running' | 'finalizing'
}

function owner(target: Target, epoch: string | null) {
  return digestOf([
    target.operatorKey,
    target.agentEpoch,
    target.grant,
    target.agentKey,
    target.projectKey,
    target.projectEpoch,
    epoch,
    target.projectId,
  ])
}

export class AgentTasks {
  readonly #history: AgentHistory
  readonly #db: Database
  readonly #service: RemoteService
  readonly #runtime: AgentRuntime
  readonly #projects: ProjectTasks
  readonly #bridge: RemoteBridge
  readonly #active = new Map<string, Accepted>()
  readonly #accepting = new Set<string>()

  constructor(
    db: Database,
    service: RemoteService,
    runtime: AgentRuntime,
    projects: ProjectTasks,
    bridge: RemoteBridge,
  ) {
    this.#db = db
    this.#history = new AgentHistory(db, runtime)
    this.#service = service
    this.#runtime = runtime
    this.#projects = projects
    this.#bridge = bridge
  }

  grant(peerId: string) {
    const peer = this.#service.store.relationship(peerId)
    if (!peer?.confirmed || peer.granteeId !== peerId || peer.epoch === 'legacy') return null
    const row = this.#db
      .prepare("SELECT grant_id FROM remote_agent_grants WHERE peer_id=? AND epoch=? AND provider='codex'")
      .get(peerId, peer.epoch)
    return row ? String(row.grant_id) : null
  }

  allow(peerId: string, allowed: boolean) {
    const peer = this.#service.store.relationship(peerId)
    if (!peer?.confirmed || peer.granteeId !== peerId || peer.epoch === 'legacy') throw problem('denied')
    if (allowed)
      this.#db
        .prepare(`INSERT INTO remote_agent_grants VALUES (?,'codex',?,?)
  ON CONFLICT(peer_id, provider) DO UPDATE SET epoch=excluded.epoch,grant_id=excluded.grant_id
  WHERE remote_agent_grants.epoch<>excluded.epoch`)
        .run(peerId, peer.epoch, nonce())
    else this.#db.prepare("DELETE FROM remote_agent_grants WHERE peer_id=? AND provider='codex'").run(peerId)
    this.#service.grantor.refreshAgent(peerId)
    this.invalidate()
  }

  closeFromProject(peer: Relationship, id: string) {
    const task = [...this.#active.values()].find((item) => item.intent.id === id)
    if (!task || task.host?.granteeId !== peer.granteeId || task.host.epoch !== peer.epoch) throw unverifiedTask()
    this.#stop(task.intent.session)
    return true
  }

  #stop(session: string) {
    this.#finish(session)
    void this.#runtime.conversations.stopDelegated(session).catch(() => {})
  }

  async localProblem(project: string) {
    if (!this.#runtime.enabled()) return problem('disabled').message
    const reason = await this.#runtime.threads.ready('codex', project)
    return this.#runtime.enabled() ? reason : problem('disabled').message
  }

  invalidate() {
    for (const task of this.#active.values()) {
      const { intent } = task
      const operator = relationshipFor(this.#service.store, intent.operatorKey)
      if (
        !operator ||
        (!task.host && !this.#live(task)) ||
        operator.epoch !== intent.agentEpoch ||
        this.grant(operator.granteeId) !== intent.grant ||
        (task.host && this.#service.store.relationship(task.host.granteeId)?.epoch !== task.host.epoch)
      ) {
        this.#stop(intent.session)
        continue
      }
      const { host } = task
      if (!host) continue
      const { grantee } = this.#service
      const signal = grantee.links.link(host.granteeId)?.gone.signal
      if (!signal || signal.aborted || !grantee.offers.has(host.grantorId)) continue
      if (signal === task.connection) {
        if (!this.#live(task)) this.#stop(intent.session)
      } else if (signal !== task.checking) {
        void this.#reconfirm(task, host, signal)
      }
    }
  }

  async #reconfirm(task: Accepted, host: Relationship, signal: AbortSignal) {
    const { id, session } = task.intent
    task.checking = signal
    try {
      const ok = await this.#service.grantee.links.task(host.grantorId, { action: 'reconfirm', id })
      if (signal.aborted || this.#active.get(session) !== task) return
      if (ok === true) task.connection = signal
      if (!this.valid(id, true)) this.#stop(session)
    } catch {
      if (!signal.aborted && this.#active.get(session) === task) this.#stop(session)
    } finally {
      if (task.checking === signal) task.checking = undefined
    }
  }

  #authorized(peer: Relationship, target: Target) {
    if (
      target.agentKey !== this.#service.identity.publicKey ||
      peer.publicKey !== target.operatorKey ||
      peer.epoch !== target.agentEpoch ||
      this.grant(peer.granteeId) !== target.grant
    )
      throw problem('denied')
    if (this.#service.grantor.limited(peer.granteeId)) throw problem('version')
  }

  async #ready(peer: Relationship, target: Target) {
    this.#authorized(peer, target)
    if (!this.#runtime.enabled()) throw problem('disabled')
    const reason = await this.#runtime.threads.ready('codex')
    this.#authorized(peer, target)
    if (reason) throw new RemoteError('unavailable', reason)
    if (!this.#runtime.enabled()) throw problem('disabled')
    const host = this.#host(target)
    if (host) {
      if (this.#service.grantor.limited(host.granteeId)) throw problem('version')
      if (
        !this.#service.grantee
          .projects()
          .some(
            (view) =>
              view.peerId === host.grantorId &&
              view.projectId === target.projectId &&
              view.status === 'online' &&
              view.scopes.includes('read'),
          )
      )
        throw problem('missing')
    }
  }

  #historyAccess(peer: Relationship, target: Target, operator: AbortSignal, binding?: string) {
    this.#authorized(peer, target)
    const current = this.#binding(target)
    if (
      operator.aborted ||
      this.#service.grantee.links.link(peer.granteeId)?.gone.signal !== operator ||
      (binding !== undefined && current !== binding)
    )
      throw problem('changed')
    return current
  }

  async #visible(target: Target, id: string, stage: 'inspect' | 'receipt') {
    try {
      const host = this.#host(target)
      if (!host) return { ...this.#projects.reviewHistory(null, id, stage), project: undefined }
      const { grantee } = this.#service
      const project = grantee.links.link(host.granteeId)?.gone.signal
      if (!project || project.aborted) return null
      const review = checked(HistoryReview, await grantee.links.task(host.grantorId, { action: 'visible', id, stage }))
      return { ...review, project }
    } catch {
      return null
    }
  }

  #current(target: Target, id: string, grant: HistoryGrant, project?: AbortSignal) {
    if (grant.expiresAt <= Date.now()) return false
    try {
      const host = this.#host(target)
      return host
        ? hasHistoryProjectAccess(this.#service, host, target.projectId, grant.agentGeneration, project)
        : this.#projects.reviewHistory(null, id, 'inspect').grant.stamp === grant.stamp
    } catch {
      return false
    }
  }

  async inspect(peer: Relationship, target: Target, operator: AbortSignal, session?: string, task?: string) {
    const binding = this.#historyAccess(peer, target, operator)
    let reason: string | null = null
    try {
      await this.#ready(peer, target)
    } catch (error) {
      if (!(error instanceof RemoteError)) throw error
      reason = error.message
    }
    this.#historyAccess(peer, target, operator, binding)
    const questions = this.#service.grantee.supportsAgentQuestions(peer.grantorId)
    const snapshot = this.#history.capture(
      binding,
      target.projectId,
      session,
      task,
      this.#service.grantee.supportsAgentOutcomes(peer.grantorId),
      questions,
      (id) => (this.#active.get(id)?.phase === 'finalizing' ? 'running' : this.#runtime.conversations.state(id)),
    )
    const proof = snapshot.task ? await this.#visible(target, snapshot.task, 'inspect') : null
    this.#historyAccess(peer, target, operator, binding)
    const grant =
      proof && snapshot.task && this.#current(target, snapshot.task, proof.grant, proof.project) ? proof.grant : null
    const history = snapshot.present(operator, grant, proof?.project)
    if (
      !questions &&
      session &&
      history.pending?.sessions.some((item) => item.id === session && item.state === 'waiting')
    )
      reason ??= problem('updateQuestions').message
    return { ...history, problem: reason }
  }

  #binding(target: Target) {
    if (target.projectKey === target.agentKey) return owner(target, null)
    const host = relationshipFor(this.#service.store, target.projectKey)
    if (!host?.confirmed || host.epoch === 'legacy') throw problem('missing')
    return owner(target, host.epoch)
  }

  async received(peer: Relationship, target: Target, receipt: string, attempt: string, operator: AbortSignal) {
    const binding = this.#historyAccess(peer, target, operator)
    const pending = this.#history.take(binding, receipt, operator)
    const id = pending.items[0].task
    if (!this.#current(target, id, pending.grant, pending.project)) return false
    const proof = await this.#visible(target, id, 'receipt')
    this.#historyAccess(peer, target, operator, binding)
    if (
      !proof?.ticket ||
      proof.project !== pending.project ||
      proof.grant.lineage !== pending.grant.lineage ||
      proof.grant.stamp !== pending.grant.stamp ||
      !this.#current(target, id, pending.grant, pending.project)
    )
      return false
    const { ticket, project } = proof
    const { links } = this.#service.grantee
    const digest = this.#history.prepare(pending, receipt, attempt, ticket)
    try {
      const approved = await links.task(peer.grantorId, { action: 'approve-history', attempt, digest })
      this.#historyAccess(peer, target, operator, binding)
      if (approved !== digest || !this.#current(target, id, pending.grant, project)) throw problem('changed')
      const host = this.#host(target)
      const decision = checked(
        HistoryDecision,
        host
          ? await links.task(host.grantorId, { action: 'decide-history', id, ticket, digest })
          : this.#projects.decideHistory(null, id, ticket, digest),
      )
      this.#historyAccess(peer, target, operator, binding)
      if (
        decision.digest !== digest ||
        project?.aborted ||
        (host && links.link(host.granteeId)?.gone.signal !== project)
      )
        throw problem('changed')
      const result = this.#history.confirm(pending, target.projectId, digest)
      return this.#current(target, id, pending.grant, project) ? result : false
    } catch (error) {
      this.#history.discard(digest)
      this.#historyAccess(peer, target, operator, binding)
      throw error
    }
  }

  #host(target: Target) {
    if (target.projectKey === target.agentKey) return null
    const peer = relationshipFor(this.#service.store, target.projectKey)
    if (!peer?.confirmed || peer.epoch === 'legacy' || !this.#service.grantee.offers.has(peer.grantorId))
      throw problem('missing')
    return peer
  }

  async submit(
    peer: Relationship,
    intent: Intent,
    text: string,
    language: Language,
    enableQuestions = false,
    answerTo?: string,
  ) {
    this.#authorized(peer, intent)
    const { session, id, projectId } = intent
    if (intent.digest !== digestOf(answerTo ? [text, language, answerTo] : [text, language])) throw unverifiedTask()
    const questions = enableQuestions && this.#service.grantee.supportsAgentQuestions(peer.grantorId)
    if (answerTo && (!questions || intent.assets.length)) throw problem('updateQuestions')
    const { conversations } = this.#runtime
    if (this.#accepting.has(session) || this.#active.has(session)) throw problem('busy')
    this.#accepting.add(session)
    try {
      if (this.#db.prepare('SELECT 1 FROM remote_agent_tasks WHERE id=?').get(id)) throw problem('uncertain')
      const previous = this.#db
        .prepare('SELECT binding,host FROM remote_agent_tasks WHERE session=? LIMIT 1')
        .get(session)
      const thread = conversations.store.get(session)
      const virtual = remoteProjectId(session, projectId)
      if (previous ? previous.binding !== this.#binding(intent) || thread?.projectId !== virtual : !!thread)
        throw problem('changed')
      const pending = this.#history.question(session)
      const question = pending && this.#history.signedQuestion(session, pending.seq)
      if (pending?.task !== answerTo || (pending && !question)) throw problem('question')
      await this.#ready(peer, intent)
      if (!this.#runtime.enabled()) throw problem('disabled')
      const model = thread?.model ?? (await this.#runtime.model())
      if (!model || !this.#runtime.enabled()) throw problem('disabled')
      this.#authorized(peer, intent)
      const host = this.#host(intent)
      const connection = host ? this.#service.grantee.links.link(host.granteeId)?.gone.signal : undefined
      const view = checked(
        Availability,
        host
          ? await this.#service.grantee.links.task(host.grantorId, { action: 'claim', intent })
          : this.#projects.claim(null, intent, new AbortController().signal),
      )
      this.#authorized(peer, intent)
      if (!this.#runtime.enabled()) throw problem('disabled')
      if (
        (host && (!connection || connection.aborted)) ||
        view.stamp !== intent.stamp ||
        view.epoch !== (host?.epoch ?? null) ||
        !view.scopes.includes('read') ||
        (previous && previous.host !== view.lineage)
      )
        throw problem('changed')
      this.#db
        .prepare('INSERT INTO remote_agent_tasks (id,session,binding,host) VALUES (?,?,?,?)')
        .run(id, session, this.#binding(intent), view.lineage)
      const accepted: Accepted = { intent, view, host, connection, questions, phase: 'preparing' }
      this.#active.set(session, accepted)
      try {
        const delegated = {
          turn: delegatedTurn(id),
          question,
          verify: async () => {
            accepted.phase = 'running'
            if (!this.valid(id, false)) throw unverifiedTask()
            await this.#bridge.tools({ peerId: session, projectId }, session, language)
            await this.call(session, projectId, 'project.info', {}, false)
            if (!this.valid(id, false)) throw unverifiedTask()
          },
        }
        if (thread) await conversations.send(session, text, { delegated })
        else
          await conversations.open(
            {
              id: session,
              delegated,
              projectId: virtual,
              provider: 'codex',
              language,
              model,
              permissionMode: 'supervised',
              traits: DEFAULT_MODEL_TRAITS,
              title: null,
              parentId: null,
              text,
              from: null,
            },
            false,
          )
        this.#history.submitted(intent, text, !previous)
        return true
      } catch (error) {
        this.#finish(session)
        throw error
      }
    } finally {
      this.#accepting.delete(session)
    }
  }

  #live(task: Accepted) {
    const { intent, host, view } = task
    const operator = relationshipFor(this.#service.store, intent.operatorKey)
    if (!operator || !this.#runtime.enabled()) return false
    try {
      this.#authorized(operator, intent)
      if (!host) return this.#projects.resolve(intent.id)?.session === intent.session && this.#projects.current(intent)
      if (
        !task.connection ||
        task.connection.aborted ||
        this.#service.grantee.links.link(host.granteeId)?.gone.signal !== task.connection
      )
        return false
      if (this.#host(intent)?.epoch !== host.epoch || this.#service.grantor.limited(host.granteeId)) return false
      return this.#service.grantee
        .projects()
        .some(
          (p) =>
            p.peerId === host.grantorId &&
            p.projectId === intent.projectId &&
            p.generation === view.generation &&
            p.status === 'online' &&
            p.scopes.includes('read'),
        )
    } catch {
      return false
    }
  }

  canAsk(session: string) {
    return this.#active.get(session)?.questions === true
  }

  ask(session: string, projectId: string, text: string) {
    const task = this.#active.get(session)
    if (!task?.questions || task.intent.projectId !== projectId || !this.valid(task.intent.id, false))
      throw unverifiedTask()
    const turnId = delegatedTurn(task.intent.id)
    this.#runtime.conversations.store.append(session, {
      turnId,
      kind: 'item',
      itemId: `question:${turnId}`,
      data: { type: 'notice', tone: 'info', text },
    })
    task.waiting = true
  }

  valid(id: string, finalizing: boolean, caller?: Relationship) {
    const task = [...this.#active.values()].find((entry) => entry.intent.id === id)
    if (!task || (caller && caller.granteeId !== task.host?.granteeId) || !this.#live(task)) return false
    return (
      (finalizing && task.phase === 'finalizing') ||
      (!task.waiting &&
        task.phase === 'running' &&
        this.#runtime.conversations.currentTurn(task.intent.session) === delegatedTurn(id))
    )
  }

  allowed(context: {
    finalizing: boolean
    session: string
    taskId: string
    hostKey: string
    turn: string
    projectId: string
  }) {
    const task = this.#active.get(context.session)
    return (
      !!task &&
      task.intent.id === context.taskId &&
      task.intent.projectKey === context.hostKey &&
      task.intent.projectId === context.projectId &&
      delegatedTurn(context.taskId) === context.turn &&
      this.valid(context.taskId, context.finalizing)
    )
  }

  view(session: string, projectId: string): RemoteProjectView | null {
    const task = this.#active.get(session)
    if (!task || task.intent.projectId !== projectId || !this.#live(task)) return null
    if (
      task.phase !== 'preparing' &&
      this.#runtime.conversations.currentTurn(session) !== delegatedTurn(task.intent.id)
    )
      return null
    const { view, intent } = task
    return {
      peerId: session,
      peerName: view.machine,
      fingerprint: fingerprintOf(intent.projectKey),
      projectId,
      name: view.name,
      title: null,
      engine: null,
      generation: view.generation,
      expiresAt: Number.MAX_SAFE_INTEGER,
      scopes: view.scopes,
      pluginIssues: this.#service.grantee.pluginIssues(task.host?.grantorId),
      status: 'online',
      limited: null,
    }
  }

  #finish(session: string) {
    const task = this.#active.get(session)
    if (!task) return
    this.#active.delete(session)
    const id = task.intent.id
    const host = task.host
    if (host) {
      void Promise.resolve()
        .then(() => this.#service.grantee.links.task(host.grantorId, { action: 'release', id }))
        .catch(() => {})
    } else this.#projects.release(id, null)
  }

  async call(session: string, projectId: string, op: RemoteOp, args: Record<string, unknown>, once: boolean) {
    const task = this.#active.get(session)
    if (!task || task.intent.projectId !== projectId) throw unverifiedTask()
    const { host, intent } = task
    const { id } = intent
    const turn = delegatedTurn(id)
    const ending =
      op === 'turn.changes' && args.turn === turn && this.#runtime.conversations.currentTurn(session) === null
    if (ending) task.phase = 'finalizing'
    try {
      if (!this.valid(id, ending) || (args.turn !== undefined && args.turn !== turn)) throw unverifiedTask()
      const input = { ...args, turn }
      if (host) {
        const { grantee } = this.#service
        return await (once
          ? grantee.callOnce(host.grantorId, projectId, op, input, session, {
              taskId: id,
              generation: task.view.generation,
              still: () => this.valid(id, false),
            })
          : grantee.call(host.grantorId, projectId, op, input, session, undefined, id))
      }
      const result = await this.#service.grantor.localAgent(
        {
          t: 'req',
          id: nonce(),
          op,
          projectId,
          generation: 0,
          session,
          taskId: id,
          args: once ? { ...input, opId: nonce() } : input,
        },
        new AbortController().signal,
      )
      if (result.t !== 'res') throw unverifiedTask()
      if (!result.ok) throw new RemoteError(result.code, result.error)
      return result.result
    } finally {
      if (ending) this.#finish(session)
    }
  }
}
