import { parseRemoteRef } from '@dfs/contracts'
import { z } from 'zod'
import type { AgentChoice, AgentSelection } from '../../shared/api.ts'
import type { Database } from '../db.ts'
import type { Projects } from '../projects.ts'
import { type AgentRuntime, AgentTasks } from './agent-tasks.ts'
import { assetRefsIn } from './asset-transfer.ts'
import type { RemoteBridge } from './bridge.ts'
import { RemoteError } from './files.ts'
import { nonce } from './peer-handshake.ts'
import { unverifiedTask } from './project-access.ts'
import { hasHistoryProjectAccess, ProjectTasks } from './project-tasks.ts'
import type { RemoteService } from './service.ts'
import type { Relationship } from './store.ts'
import {
  Availability,
  checked,
  HistoryGrant,
  type Inspection,
  intentSchema,
  problem,
  type Submission,
  type Target,
  TaskRequest,
} from './task-protocol.ts'
import { digestOf } from './writes.ts'

const Sessions = z.array(
  z.strictObject({
    id: z.string().max(80),
    title: z.string(),
    updatedAt: z.number(),
    state: z.enum(['idle', 'running', 'waiting']),
    question: z.strictObject({ task: z.uuid(), seq: z.number().int().positive(), ready: z.boolean() }).optional(),
    outcome: z.enum(['completed', 'failed', 'stopped']).optional(),
    lineage: z.string(),
  }),
)
const Entry = z.strictObject({
  seq: z.number().int().positive(),
  kind: z.enum(['user', 'assistant', 'tool', 'notice', 'changes']),
  text: z.string(),
  image: z
    .string()
    .regex(/^data:image\/(png|jpeg|webp);base64,[a-zA-Z0-9+/=]+$/)
    .optional(),
})
const Confirmed = z.strictObject({ sessions: Sessions, entries: z.array(Entry).max(200) })
const History = z.strictObject({
  problem: z.string().max(8000).nullable(),
  confirmed: Confirmed,
  pending: z
    .strictObject({
      receipt: z.string().length(24),
      accepted: z.uuid().optional(),
      grant: HistoryGrant,
      sessions: Sessions,
      entries: z
        .array(z.union([Entry, Entry.shape.seq]))
        .max(200)
        .nullable(),
    })
    .nullable(),
})

function projected({ confirmed, pending }: z.infer<typeof History>, session?: string) {
  if (!pending) return confirmed
  if (
    !pending.sessions.length ||
    pending.sessions.some((item) => item.lineage !== pending.grant.lineage) ||
    (pending.entries && !pending.sessions.some((item) => item.id === session))
  )
    throw unverifiedTask()
  const sessions = [
    ...confirmed.sessions.filter((item) => item.lineage !== pending.grant.lineage),
    ...pending.sessions,
  ].sort((a, b) => b.updatedAt - a.updatedAt)
  const previous = new Map(confirmed.entries.map((item) => [item.seq, item]))
  const entries =
    pending.entries?.map((item) => {
      if (typeof item !== 'number') return item
      const known = previous.get(item)
      if (!known) throw unverifiedTask()
      return known
    }) ?? confirmed.entries
  return { sessions, entries }
}

export class Delegation {
  readonly #service: RemoteService
  readonly #projects: ProjectTasks
  readonly #approvals = new Map<string, { signal: AbortSignal; check: () => void }>()
  readonly agent: AgentTasks

  constructor(
    db: Database,
    service: RemoteService,
    projects: Pick<Projects, 'resolve'>,
    bridge: RemoteBridge,
    runtime: AgentRuntime,
  ) {
    this.#service = service
    this.#projects = new ProjectTasks(db, service, projects, (id, ending) => this.agent.valid(id, ending))
    this.agent = new AgentTasks(db, service, runtime, this.#projects, bridge)
    service.grantor.bindTasks(this.#projects, (id) => this.agent.grant(id))
    service.grantee.bindTasks((input) => this.agent.allowed(input))
    service.grantee.links.tasks = (peer, raw, signal) => this.#receive(peer, checked(TaskRequest, raw), signal)
    bridge.delegated = this.agent
  }

  async #receive(peer: Relationship, request: TaskRequest, signal: AbortSignal) {
    if (signal.aborted || this.#service.store.relationship(peer.granteeId)?.epoch !== peer.epoch) throw unverifiedTask()
    switch (request.action) {
      case 'check':
        return this.#projects.check(peer, request.target)
      case 'register':
        return this.#projects.register(peer, request.intent)
      case 'claim':
        return this.#projects.claim(peer, request.intent, signal)
      case 'visible':
        return this.#projects.reviewHistory(peer, request.id, request.stage, signal)
      case 'received':
        return this.agent.received(peer, request.target, request.receipt, request.attempt, signal)
      case 'approve-history': {
        const approval = this.#approvals.get(request.attempt)
        if (!approval || approval.signal !== signal) throw unverifiedTask()
        approval.check()
        this.#approvals.delete(request.attempt)
        return request.digest
      }
      case 'decide-history':
        return this.#projects.decideHistory(peer, request.id, request.ticket, request.digest, signal)
      case 'reconfirm':
        return this.#projects.reconfirm(peer, request.id, signal)
      case 'valid':
        return this.agent.valid(request.id, request.finalizing, peer)
      case 'invalidate':
        return this.agent.closeFromProject(peer, request.id)
      case 'release':
        return this.#projects.release(request.id, peer)
      case 'inspect':
        return this.agent.inspect(peer, request.target, signal, request.session, request.task)
      case 'submit':
        return this.agent.submit(
          peer,
          request.intent,
          request.text,
          request.language,
          request.questions,
          request.answerTo,
        )
    }
  }

  changed() {
    this.agent.invalidate()
    this.#projects.invalidate()
  }

  #peer(id: string, history = false) {
    const { store, grantee, grantor } = this.#service
    const peer = store.relationship(id)
    if (!peer?.confirmed || peer.grantorId !== id || peer.epoch === 'legacy') throw problem('denied')
    if (history) return peer
    if (!grantee.online(id)) throw problem('missing')
    if (!grantee.offers.has(id) || grantor.limited(peer.granteeId)) throw problem('version')
    return peer
  }

  #target(choice: AgentSelection, history = false) {
    const { grantee, identity } = this.#service
    const agent = this.#peer(choice.agent)
    if (grantee.offers.get(choice.agent) !== choice.grant) throw problem('denied')
    const project = parseRemoteRef(choice.project)
    const host = project ? this.#peer(project.machine, history) : null
    const target: Target = {
      agentKey: agent.publicKey,
      agentEpoch: agent.epoch,
      operatorKey: identity.publicKey,
      grant: choice.grant,
      projectKey: host?.publicKey ?? identity.publicKey,
      projectEpoch: host?.epoch ?? null,
      projectId: project?.id ?? choice.project,
    }
    return { target, host: project?.machine }
  }

  async #check(choice: AgentSelection) {
    const { target, host } = this.#target(choice)
    const { grantee } = this.#service
    const project = host
      ? grantee.projects().find((row) => row.peerId === host && row.projectId === target.projectId)
      : null
    if (host && (project?.status !== 'online' || !project.scopes.includes('read'))) throw problem('changed')
    const view = checked(
      Availability,
      host ? await grantee.links.task(host, { action: 'check', target }) : this.#projects.check(null, target),
    )
    return { target, host, view, generation: project?.generation ?? 0 }
  }

  async localProblem(project: string) {
    const key = parseRemoteRef(project)
    if (
      !key ||
      !this.#service.grantee
        .projects()
        .some(
          (p) =>
            p.peerId === key.machine && p.projectId === key.id && p.status === 'online' && p.scopes.includes('read'),
        )
    )
      return problem('missing').message
    try {
      return await this.agent.localProblem(project)
    } catch {
      return problem('changed').message
    }
  }

  async inspect(choice: z.infer<typeof Inspection>): Promise<AgentChoice> {
    const { target, host } = this.#target(choice, true)
    const { grantee } = this.#service
    const connection = (id: string) => grantee.links.link(this.#peer(id, true).granteeId)?.gone.signal
    const agentSignal = connection(choice.agent)
    if (!agentSignal) throw problem('missing')
    const projectSignal = host ? connection(host) : undefined
    const recheck = () => {
      const current = this.#target(choice, true).target
      if (
        agentSignal.aborted ||
        connection(choice.agent) !== agentSignal ||
        current.agentKey !== target.agentKey ||
        current.agentEpoch !== target.agentEpoch ||
        current.projectEpoch !== target.projectEpoch ||
        current.projectKey !== target.projectKey
      )
        throw problem('denied')
    }
    const inspect = { action: 'inspect', target, session: choice.session }
    let raw: unknown
    try {
      raw = await grantee.links.task(choice.agent, choice.task ? { ...inspect, task: choice.task } : inspect, 120000)
    } catch (error) {
      if (!choice.task || !choice.session || !(error instanceof RemoteError) || error.code !== 'unverified-task')
        throw error
      recheck()
      const history = await this.inspect({ ...choice, task: undefined })
      return { ...history, receiptUnavailable: true }
    }
    const result = checked(History, raw)
    const { pending, confirmed } = result
    recheck()
    try {
      const { view, generation } = await this.#check(choice)
      const authorized = (allowRenewal = false) => {
        recheck()
        const grant = pending?.grant
        if (
          grant &&
          (grant.stamp !== view.stamp ||
            grant.lineage !== view.lineage ||
            grant.operatorGeneration !== generation ||
            grant.expiresAt <= Date.now())
        )
          throw problem('changed')
        if (host) {
          const peer = this.#peer(host)
          if (!hasHistoryProjectAccess(this.#service, peer, target.projectId, generation, projectSignal, allowRenewal))
            throw problem('changed')
        } else {
          const local = this.#projects.check(null, target)
          if (allowRenewal ? local.lineage !== view.lineage : local.stamp !== view.stamp) throw problem('changed')
        }
      }
      let history = projected(result, choice.session)
      if (choice.task && choice.session && !history.sessions.some((item) => item.id === choice.session)) {
        authorized()
        return { ...confirmed, stamp: null, scopes: [], problem: result.problem }
      }
      if (
        choice.session &&
        (!pending?.entries ||
          !history.sessions.some((item) => item.id === choice.session && item.lineage === view.lineage))
      )
        throw problem('changed')
      if (pending) {
        authorized()
        const attempt = nonce()
        this.#approvals.set(attempt, { signal: agentSignal, check: () => authorized(true) })
        try {
          const ack = await grantee.links.task(choice.agent, {
            action: 'received',
            target,
            receipt: pending.receipt,
            attempt,
          })
          if (ack === false || this.#approvals.has(attempt)) throw problem('changed')
          if (ack !== true) history = checked(z.strictObject({ confirmed: Confirmed }), ack).confirmed
        } finally {
          this.#approvals.delete(attempt)
        }
      }
      authorized()
      return {
        ...history,
        ...(choice.session && choice.task && pending?.accepted === choice.task ? { accepted: choice.task } : {}),
        problem: result.problem,
        stamp: view.stamp,
        scopes: view.scopes,
        pluginIssues: grantee.pluginIssues(host, choice.agent),
      }
    } catch (error) {
      if (!(error instanceof RemoteError) || error.code === 'denied') throw error
      recheck()
      return { ...confirmed, stamp: null, scopes: [], problem: error.message }
    }
  }

  async submit(input: z.infer<typeof Submission>) {
    const { target, host, view } = await this.#check(input)
    if (input.stamp !== view.stamp) throw problem('changed')
    const { id, session, language } = input
    const questions = input.questions && this.#service.grantee.supportsAgentQuestions(input.agent)
    const answerTo = input.answerTo
    if (answerTo && !questions) throw problem('version')
    if (answerTo ? input.media?.length : assetRefsIn(input.text, host ?? '').elsewhere.size) throw unverifiedTask()
    const lines = input.text.split('\n')
    const assets = new Set<string>()
    let line = 0
    for (const ref of input.media ?? []) {
      const remote = parseRemoteRef(ref)
      line = lines.indexOf(ref, line + 1)
      if (remote?.machine !== host || line < 0) throw unverifiedTask()
      const id = remote?.id ?? ref
      lines[line] = id
      assets.add(id)
    }
    const text = lines.join('\n')
    const intent = checked(intentSchema, {
      ...target,
      id,
      session,
      stamp: view.stamp,
      digest: digestOf(answerTo ? [text, language, answerTo] : [text, language]),
      assets: [...assets],
    })
    const links = this.#service.grantee.links
    const saved = host ? await links.task(host, { action: 'register', intent }) : this.#projects.register(null, intent)
    if (saved !== true) throw unverifiedTask()
    this.#target(input)
    try {
      if (
        (await links.task(
          input.agent,
          { action: 'submit', intent, text, language, ...(questions ? { questions, answerTo } : {}) },
          120000,
        )) !== true
      )
        throw problem('uncertain')
    } catch (error) {
      if (!(error instanceof RemoteError) || ['timeout', 'offline', 'failed'].includes(error.code))
        throw problem('uncertain')
      throw error
    }
    return { session, id }
  }
}
