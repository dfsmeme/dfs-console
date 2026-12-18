import type { RemoteGrantView } from '../../shared/api.ts'
import { type Database, transaction } from '../db.ts'
import type { Projects } from '../projects.ts'
import { nonce, relationshipFor } from './peer-handshake.ts'
import { type ProjectTask, projectAccess, type TaskAuthority, unverifiedTask } from './project-access.ts'
import type { RemoteService } from './service.ts'
import type { Relationship } from './store.ts'
import {
  type Availability,
  delegatedTurn,
  type HistoryGrant,
  type Intent,
  problem,
  type Target,
} from './task-protocol.ts'
import { digestOf } from './writes.ts'

export function hasHistoryProjectAccess(
  service: RemoteService,
  peer: Relationship,
  projectId: string,
  generation: number,
  signal?: AbortSignal,
  allowRenewal = false,
) {
  const { grantee, grantor } = service
  return (
    !!signal &&
    !signal.aborted &&
    grantee.links.link(peer.granteeId)?.gone.signal === signal &&
    grantee.offers.has(peer.grantorId) &&
    !grantor.limited(peer.granteeId) &&
    grantee
      .projects()
      .some(
        (p) =>
          p.peerId === peer.grantorId &&
          p.projectId === projectId &&
          (p.generation === generation || (allowRenewal && p.generation > generation)) &&
          p.status === 'online' &&
          p.expiresAt > Date.now() &&
          p.scopes.includes('read'),
      )
  )
}

interface Registered extends ProjectTask {
  intent: Intent
  lineage: string
}

interface Review {
  id: string
  grant: HistoryGrant
  agent?: AbortSignal
  operator?: AbortSignal
}

export class ProjectTasks implements TaskAuthority {
  readonly #db: Database
  readonly #service: RemoteService
  readonly #projects: Pick<Projects, 'resolve'>
  readonly #active = new Map<string, AbortSignal>()
  readonly #reviews = new Map<string, Review>()
  readonly #local: (id: string, finalizing: boolean) => boolean

  constructor(
    db: Database,
    service: RemoteService,
    projects: Pick<Projects, 'resolve'>,
    local: (id: string, finalizing: boolean) => boolean,
  ) {
    this.#db = db
    this.#service = service
    this.#projects = projects
    this.#local = local
  }

  #access(target: Target, checking: boolean) {
    const { store, identity, grantor, grantee } = this.#service
    const { projectId, projectKey, operatorKey, agentKey, agentEpoch, grant } = target
    if (projectKey !== identity.publicKey || agentKey === operatorKey) throw unverifiedTask()
    let expiresAt = Number.MAX_SAFE_INTEGER
    const party = (publicKey: string) => {
      if (publicKey === projectKey) return null
      const peer = relationshipFor(store, publicKey)
      if (!peer?.confirmed || peer.epoch === 'legacy') throw problem('missing')
      const peerId = peer.granteeId
      if (checking) {
        if (!grantee.links.link(peerId)) throw problem('missing')
        if (!grantee.offers.has(peer.grantorId) || grantor.limited(peerId)) throw problem('version')
      }
      const current = store.grant(peerId, projectId)
      if (!current) throw problem('missing')
      expiresAt = Math.min(expiresAt, current.expiresAt)
      return { publicKey, epoch: peer.epoch, peerId, generation: current.generation, first: current.firstGeneration }
    }
    const initiator = party(operatorKey)
    if ((initiator?.epoch ?? null) !== target.projectEpoch) throw unverifiedTask()
    const agent = party(agentKey)
    const machine = this.#service.name()
    const scopes = projectAccess(store, projectId, { initiator, agent }, machine, Date.now())
    if (!scopes.includes('read')) throw problem('missing')
    const project = this.#projects.resolve(projectId)
    const lineage = digestOf([
      projectKey,
      projectId,
      project.dir,
      operatorKey,
      initiator?.epoch,
      initiator?.first,
      agentKey,
      agent?.epoch,
      agent?.first,
      agentEpoch,
      grant,
    ])
    const view: Availability = {
      scopes,
      lineage,
      stamp: digestOf([lineage, initiator, agent]),
      name: project.name,
      machine,
      generation: agent?.generation ?? 0,
      epoch: agent?.epoch ?? null,
    }
    return { initiator, agent, view, expiresAt }
  }

  check(peer: Relationship | null, target: Target) {
    if ((peer?.publicKey ?? this.#service.identity.publicKey) !== target.operatorKey) throw unverifiedTask()
    return this.#access(target, true).view
  }

  register(peer: Relationship | null, intent: Intent) {
    if ((peer?.publicKey ?? this.#service.identity.publicKey) !== intent.operatorKey) throw unverifiedTask()
    const { initiator, agent, view } = this.#access(intent, true)
    if (view.stamp !== intent.stamp) throw problem('changed')
    const { id, session, projectId } = intent
    const previous = this.#db.prepare('SELECT binding FROM remote_project_tasks WHERE session=? LIMIT 1').get(session)
    if (previous && previous.binding !== view.lineage) throw problem('changed')
    const task: Registered = {
      id,
      session,
      projectId,
      turn: delegatedTurn(id),
      initiator,
      agent,
      intent,
      assets: intent.assets,
      lineage: view.lineage,
    }
    const saved = this.#db
      .prepare('INSERT OR IGNORE INTO remote_project_tasks (id,session,binding,task) VALUES (?,?,?,?)')
      .run(id, session, view.lineage, JSON.stringify(task))
    if (!saved.changes) throw problem('uncertain')
    return true
  }

  claim(peer: Relationship | null, intent: Intent, signal: AbortSignal) {
    const task = this.#load(intent.id)
    if (
      !task ||
      signal.aborted ||
      (peer?.granteeId ?? null) !== (task.agent?.peerId ?? null) ||
      digestOf(intent) !== digestOf(task.intent)
    )
      throw unverifiedTask()
    const { view } = this.#access(intent, false)
    if (
      view.stamp !== intent.stamp ||
      (peer &&
        (this.#service.grantee.links.link(peer.granteeId)?.gone.signal !== signal ||
          !this.#service.grantee.offers.has(peer.grantorId) ||
          this.#service.grantor.limited(peer.granteeId)))
    )
      throw problem('changed')
    const saved = this.#db.prepare('UPDATE remote_project_tasks SET claimed=1 WHERE id=? AND claimed=0').run(intent.id)
    if (!saved.changes) throw problem('uncertain')
    this.#active.set(intent.id, signal)
    return view
  }

  #review(peer: Relationship | null, id: string, signal?: AbortSignal): Review {
    const task = this.resolve(id)
    if (
      !task ||
      (task.agent?.peerId ?? null) !== (peer?.granteeId ?? null) ||
      (peer &&
        (task.agent?.epoch !== peer.epoch ||
          task.agent.publicKey !== peer.publicKey ||
          !signal ||
          signal.aborted ||
          this.#service.grantee.links.link(peer.granteeId)?.gone.signal !== signal))
    )
      throw unverifiedTask()
    const { view, initiator, agent, expiresAt } = this.#access(task.intent, true)
    if (view.lineage !== task.lineage) throw problem('changed')
    const operator = initiator ? this.#service.grantee.links.link(initiator.peerId)?.gone.signal : undefined
    if (initiator && (!operator || operator.aborted)) throw problem('changed')
    const grant = {
      lineage: view.lineage,
      stamp: view.stamp,
      operatorGeneration: initiator?.generation ?? 0,
      agentGeneration: agent?.generation ?? 0,
      expiresAt,
    }
    return { id, grant, agent: signal, operator }
  }

  reviewHistory(peer: Relationship | null, id: string, stage: 'inspect' | 'receipt', signal?: AbortSignal) {
    const review = this.#review(peer, id, signal)
    if (stage === 'inspect') return { grant: review.grant, ticket: null }
    for (const [ticket, entry] of this.#reviews) {
      if (
        entry.agent?.aborted ||
        entry.operator?.aborted ||
        entry.grant.expiresAt <= Date.now() ||
        this.#reviews.size >= 128
      )
        this.#reviews.delete(ticket)
    }
    const ticket = nonce()
    this.#reviews.set(ticket, review)
    return { grant: review.grant, ticket }
  }

  decideHistory(peer: Relationship | null, id: string, ticket: string, digest: string, signal?: AbortSignal) {
    const original = this.#reviews.get(ticket)
    if (!original || original.id !== id || original.agent !== signal) throw unverifiedTask()
    this.#reviews.delete(ticket)
    return transaction(this.#db, () => {
      const current = this.#review(peer, id, signal)
      if (
        current.operator !== original.operator ||
        current.grant.lineage !== original.grant.lineage ||
        original.grant.expiresAt <= Date.now()
      )
        throw problem('changed')
      const row = this.#db
        .prepare(`INSERT INTO remote_project_receipts(task_id,digest,sequence) VALUES(?,?,1)
        ON CONFLICT(task_id) DO UPDATE SET digest=excluded.digest,sequence=sequence+1 RETURNING sequence`)
        .get(id, digest)
      if (!row) throw unverifiedTask()
      return { digest, sequence: Number(row.sequence) }
    })
  }

  reconfirm(peer: Relationship, id: string, signal: AbortSignal) {
    const task = this.resolve(id)
    const { grantee, grantor } = this.#service
    if (
      !task?.agent ||
      task.agent.peerId !== peer.granteeId ||
      task.agent.epoch !== peer.epoch ||
      signal.aborted ||
      grantee.links.link(peer.granteeId)?.gone.signal !== signal ||
      !grantee.offers.has(peer.grantorId) ||
      grantor.limited(peer.granteeId) ||
      this.bound(peer.granteeId, task.session) !== id ||
      !this.current(task.intent)
    )
      throw unverifiedTask()
    this.#active.set(id, signal)
    return true
  }

  #load(id: string, claimed = false): Registered | null {
    const row = this.#db
      .prepare("SELECT json_remove(task,'$.renderRequested') AS task,claimed FROM remote_project_tasks WHERE id=?")
      .get(id)
    return row && (!claimed || row.claimed === 1) ? JSON.parse(String(row.task)) : null
  }

  markRender(id: string) {
    const result = this.#db
      .prepare("UPDATE remote_project_tasks SET task=json_set(task,'$.renderRequested',1) WHERE id=? AND claimed=1")
      .run(id)
    if (!result.changes) throw unverifiedTask()
  }

  renderTasks(grant: RemoteGrantView) {
    const peer = this.#service.store.relationship(grant.peerId)
    if (!peer?.confirmed || peer.granteeId !== grant.peerId) return []
    const rows = this.#db
      .prepare(`SELECT task FROM remote_project_tasks WHERE claimed=1
      AND json_extract(task,'$.renderRequested')=1 AND json_extract(task,'$.projectId')=?
      ORDER BY rowid DESC`)
      .all(grant.projectId)
    const ids: string[] = []
    for (const row of rows) {
      const task: Registered = JSON.parse(String(row.task))
      if (
        [task.initiator, task.agent].some(
          (party) =>
            party?.peerId === grant.peerId &&
            party.publicKey === peer.publicKey &&
            party.epoch === peer.epoch &&
            party.generation >= grant.firstGeneration &&
            party.generation <= grant.generation,
        )
      )
        ids.push(task.id)
    }
    return ids
  }

  resolve(id: string) {
    return this.#load(id, true)
  }

  bound(_agentId: string | null, session: string) {
    const row = this.#db
      .prepare('SELECT id FROM remote_project_tasks WHERE session=? AND claimed=1 ORDER BY rowid DESC LIMIT 1')
      .get(session)
    return row ? String(row.id) : null
  }

  agentAllowed(task: ProjectTask, _phase: 'accept' | 'continue', finalizing: boolean) {
    const active = this.#active.get(task.id)
    if (!active || active.aborted) return false
    if (task.agent === null && !this.#local(task.id, finalizing)) return false
    const stored = this.resolve(task.id)
    return !!stored && this.#access(stored.intent, false).view.stamp === stored.intent.stamp
  }

  current(intent: Intent) {
    return this.#access(intent, false).view.stamp === intent.stamp
  }

  async verify(id: string, peerId: string | null, finalizing: boolean) {
    const task = this.resolve(id)
    if (!task || (task.agent?.peerId ?? null) !== peerId || this.bound(peerId, task.session) !== id)
      throw unverifiedTask()
    if (peerId === null) {
      if (!this.#local(id, finalizing)) throw unverifiedTask()
    } else {
      const links = this.#service.grantee.links
      const link = links.link(peerId)
      if (
        !link ||
        this.#active.get(id) !== link.gone.signal ||
        !this.#service.grantee.offers.has(link.peer.grantorId) ||
        link.peer.epoch !== task.agent?.epoch ||
        this.#service.grantor.limited(peerId)
      )
        throw unverifiedTask()
      if ((await links.task(peerId, { action: 'valid', id, finalizing })) !== true || link.gone.signal.aborted)
        throw unverifiedTask()
    }
    if (!this.agentAllowed(task, 'continue', finalizing)) throw unverifiedTask()
  }

  invalidate() {
    for (const [id, signal] of this.#active) {
      const task = this.resolve(id)
      if (!task || signal.aborted) {
        this.#active.delete(id)
        continue
      }
      try {
        if (this.current(task.intent)) continue
      } catch {}
      this.#active.delete(id)
      const agent = task.agent
      if (agent)
        void Promise.resolve()
          .then(() => this.#service.grantee.links.task(agent.peerId, { action: 'invalidate', id }))
          .catch(() => {})
    }
  }

  release(id: string, peer: Relationship | null) {
    const task = this.resolve(id)
    if (!task || (task.agent?.peerId ?? null) !== (peer?.granteeId ?? null)) throw unverifiedTask()
    this.#active.delete(id)
    return true
  }
}
