import { randomBytes } from 'node:crypto'
import { copyOf } from '@dfs/contracts'
import type { WebSocket } from 'ws'
import {
  REMOTE_PLUGIN_VERSIONS,
  type RemotePeerView,
  type RemotePluginVersions,
  type RemoteProjectStatus,
  type RemoteProjectView,
  remoteProjectId,
} from '../../shared/api.ts'
import { remoteCopy } from '../copy/remote.ts'
import { sha256 } from '../hash.ts'
import { RemoteError } from './files.ts'
import { fingerprintOf } from './identity.ts'
import { type PeerDeps, validNonce } from './peer-handshake.ts'
import { PeerLinks } from './peer-links.ts'
import { checkPlugin, pluginIssues, requestPlugin } from './plugin-versions.ts'
import { unverifiedTask } from './project-access.ts'
import { ProjectListSync } from './project-list.ts'
import { CALL_TIMEOUT_MS, type LinkMessage, type RemoteOp } from './protocol.ts'
import { delegatedSession } from './task-protocol.ts'

const say = () => copyOf(remoteCopy)
export interface GranteeDeps extends PeerDeps {
  agentAllowed?: (
    context: {
      taskId: string
      finalizing: boolean
      hostKey: string
      projectId: string
      session: string
      turn: string
    },
    phase: 'accept' | 'continue',
  ) => boolean
  callTimeoutMs?: number
  pluginVersions?: RemotePluginVersions
}

interface Pending {
  resolve: (value: unknown) => void
  reject: (error: Error) => void
  timer: ReturnType<typeof setTimeout>
}

export class RemoteGrantee {
  readonly #deps: GranteeDeps
  readonly links: PeerLinks
  readonly pluginVersions: RemotePluginVersions
  readonly offers = new Map<string, string | null>()
  bindTasks(allowed: NonNullable<GranteeDeps['agentAllowed']>) {
    this.#deps.agentAllowed = allowed
  }
  readonly #pending = new Map<string, Map<string, Pending>>()
  readonly #limited = new Map<string, string>()
  readonly #lists = new WeakMap<WebSocket, ProjectListSync>()
  readonly #direct = new Map<string, string[]>()
  #expiry: ReturnType<typeof setTimeout> | null = null

  constructor(deps: GranteeDeps) {
    this.#deps = deps
    this.pluginVersions = deps.pluginVersions ?? REMOTE_PLUGIN_VERSIONS
    this.links = new PeerLinks(deps, {
      receive: (id, message) => this.#onMessage(id, message),
      drop: (id) => this.#drop(id),
    })
    this.#scheduleExpiry()
  }

  #scheduleExpiry() {
    if (this.#expiry) clearTimeout(this.#expiry)
    const now = this.#now
    let next = Infinity
    for (const peer of this.#deps.store.peers('grantor')) {
      for (const project of this.#deps.store.grantedProjects(peer.id)) {
        if (project.revokedAt !== null) continue
        if (project.expiresAt <= now) this.#deps.store.expireProject(remoteProjectId(peer.id, project.projectId), now)
        else next = Math.min(next, project.expiresAt)
      }
    }
    if (!Number.isFinite(next)) return
    this.#expiry = setTimeout(
      () => {
        this.#scheduleExpiry()
        if (this.#now >= next) this.#deps.publish()
      },
      Math.min(next - now, 2_147_483_647),
    )
    this.#expiry.unref()
  }

  get #now() {
    return (this.#deps.now ?? Date.now)()
  }

  invite() {
    return this.#deps.store.issueInvite(this.#now)
  }

  handshake(body: unknown) {
    return this.links.handshake(body)
  }

  #drop(peerId: string) {
    const error = new RemoteError('offline', say().offline(this.#deps.store.peer(peerId)?.name ?? ''))
    for (const pending of this.#pending.get(peerId)?.values() ?? []) {
      clearTimeout(pending.timer)
      pending.reject(error)
    }
    this.#pending.delete(peerId)
    this.#direct.delete(peerId)
    this.offers.delete(peerId)
    for (const key of this.#limited.keys()) if (key.startsWith(`${peerId}\n`)) this.#limited.delete(key)
  }

  #onMessage(peerId: string, message: LinkMessage) {
    if (message.t === 'projects') {
      const socket = this.links.socket(peerId)
      if (!socket) return
      const sync = this.#lists.get(socket) ?? new ProjectListSync()
      this.#lists.set(socket, sync)
      const status = sync.update(
        message.sequence,
        message.projects,
        () =>
          this.#deps.store.replaceGrantedProjects(
            peerId,
            message.projects.map((project) => ({
              ...project,
              name: project.name.slice(0, 200),
              title: typeof project.title === 'string' ? project.title.slice(0, 200) : null,
              engine: typeof project.engine === 'string' ? project.engine : null,
            })),
            this.#now,
          ),
        message.pluginVersions,
      )
      if (status === 'older') return
      sync.agentQuestions = status === 'accepted' && message.agentQuestions === true
      sync.agentOutcomes = status === 'accepted' && message.agentOutcomes === true
      if (status === 'uncertain') {
        this.#direct.delete(peerId)
        this.offers.delete(peerId)
        this.#deps.publish()
        return
      }
      this.#scheduleExpiry()
      this.#direct.set(
        peerId,
        (Array.isArray(message.direct) ? message.direct : [])
          .filter((origin): origin is string => typeof origin === 'string' && /^https?:\/\/[^/\s]{1,200}$/.test(origin))
          .slice(0, 8),
      )
      const prefix = `${peerId}\n`
      for (const key of this.#limited.keys()) if (key.startsWith(prefix)) this.#limited.delete(key)
      for (const project of message.projects)
        if (typeof project.limited === 'string')
          this.#limited.set(`${prefix}${project.projectId}`, project.limited.slice(0, 500))
      if (validNonce(message.agentGrant) || message.agentGrant === null) this.offers.set(peerId, message.agentGrant)
      else this.offers.delete(peerId)
      this.#deps.publish()
      return
    }
    if (message.t === 'res') {
      const calls = this.#pending.get(peerId)
      if (!calls) return
      const pending = calls.get(message.id)
      if (!pending) return
      calls.delete(message.id)
      clearTimeout(pending.timer)
      if (message.ok) pending.resolve(message.result)
      else pending.reject(new RemoteError(message.code, message.error))
    }
  }

  confirm(peerId: string) {
    this.links.confirm(this.#peer(peerId).id)
  }
  forget(peerId: string) {
    return this.links.forget(this.#peer(peerId).id)
  }

  #peer(peerId: string) {
    const peer = this.#deps.store.peer(peerId)
    if (peer?.role !== 'grantor') throw new RemoteError('no-peer', say().noPeer)
    return peer
  }

  #connection(peerId: string) {
    const socket = this.links.socket(peerId)
    if (!socket || socket.readyState !== socket.OPEN) return
    const versions = this.#lists.get(socket)?.versions
    return versions && { socket, versions }
  }

  pluginIssues(host?: string, agent?: string) {
    const versions = (id?: string) => {
      if (!id) return this.pluginVersions
      return this.#connection(id)?.versions
    }
    const caller = versions(agent)
    const project = versions(host)
    return caller && project ? pluginIssues(caller, project) : []
  }

  supportsAgentQuestions(peerId: string) {
    const socket = this.links.socket(peerId)
    return !!socket && this.#lists.get(socket)?.agentQuestions === true
  }

  supportsAgentOutcomes(peerId: string) {
    const socket = this.links.socket(peerId)
    return !!socket && this.#lists.get(socket)?.agentOutcomes === true
  }

  online(peerId: string) {
    return Boolean(this.#connection(peerId))
  }

  direct(peerId: string) {
    const peer = this.#deps.store.peer(peerId)
    if (peer?.role !== 'grantor') return null
    const canUpload = this.#deps.store
      .grantedProjects(peerId)
      .some((project) => project.revokedAt === null && project.expiresAt > this.#now && project.scopes.includes('edit'))
    return {
      origins: canUpload && this.online(peerId) ? (this.#direct.get(peerId) ?? []) : [],
      fingerprint: fingerprintOf(peer.publicKey),
      name: peer.name,
    }
  }

  peers(): RemotePeerView[] {
    return this.#deps.store.peers('grantor').map((peer) => this.links.view(peer))
  }

  projects(): RemoteProjectView[] {
    const now = this.#now
    return this.#deps.store.peers('grantor').flatMap((peer) => {
      const connection = this.#connection(peer.id)
      const issues = connection && pluginIssues(this.pluginVersions, connection.versions)
      return this.#deps.store.grantedProjects(peer.id).map((project) => {
        let status: RemoteProjectStatus = connection ? 'online' : 'offline'
        if (peer.confirmedAt === null) status = 'unconfirmed'
        else if (project.expiresAt <= now && (project.revokedAt === null || project.revokedAt >= project.expiresAt))
          status = 'expired'
        else if (project.revokedAt !== null) status = 'revoked'
        return {
          peerId: peer.id,
          peerName: peer.name,
          generation: project.generation,
          fingerprint: fingerprintOf(peer.publicKey),
          projectId: project.projectId,
          name: project.name,
          title: project.title,
          engine: project.engine,
          scopes: project.scopes,
          expiresAt: project.expiresAt,
          status,
          pluginIssues: status === 'online' ? issues : undefined,
          limited: this.#limited.get(`${peer.id}\n${project.projectId}`) ?? null,
        }
      })
    })
  }

  readScope(peerId: string) {
    const relationship = this.#deps.store.relationship(peerId)
    if (!relationship?.confirmed) return []
    return this.#deps.store
      .grantedProjects(peerId)
      .filter(
        (project) => project.revokedAt === null && project.expiresAt > this.#now && project.scopes.includes('read'),
      )
      .map((project) => ({
        project: project.projectId,
        key: sha256(
          JSON.stringify([
            peerId,
            relationship.epoch,
            project.projectId,
            this.#deps.store.readSince(peerId, project.projectId),
          ]),
        ).slice(0, 32),
      }))
  }

  closedThreads(projectId: string) {
    return this.#deps.store.closedThreads(projectId)
  }

  closedThread(threadId: string) {
    return this.#deps.store.closedThread(threadId)
  }

  call(
    peerId: string,
    projectId: string,
    op: RemoteOp,
    args: Record<string, unknown>,
    session: string | null = null,
    timeoutMs?: number,
    taskId?: string,
  ) {
    const peer = this.#peer(peerId)
    if (session && !delegatedSession(session) && this.closedThread(session))
      return Promise.reject(new RemoteError('revoked', say().revoked(peer.name)))
    if (taskId !== undefined) {
      if (!session || typeof args.turn !== 'string') return Promise.reject(unverifiedTask())
      const context = {
        taskId,
        finalizing: op === 'turn.changes',
        hostKey: peer.publicKey,
        projectId,
        session,
        turn: args.turn,
      }
      if (
        this.#deps.agentAllowed?.(context, 'accept') !== true ||
        this.#deps.agentAllowed(context, 'continue') !== true
      )
        return Promise.reject(unverifiedTask())
    }
    const project = this.#deps.store.grantedProjects(peer.id).find((candidate) => candidate.projectId === projectId)
    if (!project || project.revokedAt !== null)
      return Promise.reject(
        new RemoteError('project-not-granted', project ? say().revoked(peer.name) : say().projectNotGranted),
      )
    if (project.expiresAt <= this.#now) return Promise.reject(new RemoteError('expired', say().expired(peer.name)))
    const connection = this.#connection(peer.id)
    if (!connection) return Promise.reject(new RemoteError('offline', say().offline(peer.name)))
    const plugin = requestPlugin(op, args)
    if (plugin) {
      const issue = pluginIssues(this.pluginVersions, connection.versions).find((item) => item.plugin === plugin)
      try {
        checkPlugin(issue, op, args.tool)
      } catch (error) {
        return Promise.reject(error)
      }
      args = { ...args, pluginVersion: this.pluginVersions[plugin] }
    }
    const id = randomBytes(12).toString('base64url')
    return new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(
        () => {
          calls.delete(id)
          reject(new RemoteError('timeout', say().timeout(peer.name)))
        },
        timeoutMs ?? this.#deps.callTimeoutMs ?? CALL_TIMEOUT_MS,
      )
      const calls = this.#pending.get(peer.id) ?? new Map<string, Pending>()
      this.#pending.set(peer.id, calls)
      calls.set(id, { resolve, reject, timer })
      const message: LinkMessage = {
        t: 'req',
        id,
        op,
        projectId,
        generation: project.generation,
        ...(taskId !== undefined ? { taskId } : {}),
        session,
        args,
      }
      connection.socket.send(JSON.stringify(message), (error) => {
        if (!error) return
        clearTimeout(timer)
        calls.delete(id)
        reject(new RemoteError('offline', say().offline(peer.name)))
      })
    })
  }

  callMachine(peerId: string, op: RemoteOp, args: Record<string, unknown>) {
    const project = this.#deps.store
      .grantedProjects(peerId)
      .find(
        (candidate) =>
          candidate.revokedAt === null && candidate.expiresAt > this.#now && candidate.scopes.includes('read'),
      )
    if (!project) return Promise.reject(new RemoteError('no-grant', say().noGrant))
    const generations = Object.fromEntries(
      this.#deps.store
        .grantedProjects(peerId)
        .filter((row) => row.revokedAt === null && row.expiresAt > this.#now && row.scopes.includes('read'))
        .map((row) => [row.projectId, row.generation]),
    )
    return this.call(peerId, project.projectId, op, { ...args, generations })
  }

  async #online(peerId: string, waitMs: number) {
    const deadline = Date.now() + waitMs
    while (!this.online(peerId)) {
      if (Date.now() >= deadline) return false
      await new Promise((resolve) => setTimeout(resolve, 200))
    }
    return true
  }

  async callOnce(
    peerId: string,
    projectId: string,
    op: RemoteOp,
    args: Record<string, unknown>,
    session: string | null,
    retry: { attempts?: number; waitMs?: number; still?: () => boolean; taskId?: string; generation?: number } = {},
  ): Promise<unknown> {
    const opId = randomBytes(16).toString('base64url')
    const current = () => this.#deps.store.grantedProjects(peerId).find((project) => project.projectId === projectId)
    const generation = retry.generation ?? current()?.generation
    const recheck = () => {
      if (retry.still && !retry.still()) throw new RemoteError('turn-over', say().turnOverNoResend)
      const project = current()
      if (generation !== project?.generation) throw new RemoteError('stale-generation', say().staleGeneration)
      if (project && project.expiresAt <= this.#now)
        throw new RemoteError('expired', say().expired(this.#peer(peerId).name))
    }
    const attempts = retry.attempts ?? 5
    const waitMs = retry.waitMs ?? 15_000
    const lost = (error: unknown) =>
      error instanceof RemoteError && (error.code === 'offline' || error.code === 'timeout')
    let last: unknown = null
    const { taskId } = retry
    for (let attempt = 0; attempt < attempts; attempt++) {
      if (attempt > 0) {
        if (!(await this.#online(peerId, waitMs))) break
        recheck()
        let stored: { state: string; ok: boolean; result: unknown; code: string | null; error: string | null } | null
        try {
          stored = (await this.call(
            peerId,
            projectId,
            'ops.result',
            { opId, turn: args.turn },
            session,
            undefined,
            taskId,
          )) as typeof stored
        } catch (error) {
          last = error
          if (lost(error)) continue
          throw error
        }
        if (stored?.state === 'done') {
          if (stored.ok) return stored.result
          throw new RemoteError(stored.code ?? 'failed', stored.error ?? '')
        }
        if (stored?.state === 'running') {
          await new Promise((resolve) => setTimeout(resolve, 1000))
          continue
        }
        if (stored?.state !== 'not-started') throw new RemoteError('op-unfinished', say().opUnfinished)
      }
      recheck()
      const onlineAtSend = this.online(peerId)
      try {
        return await this.call(peerId, projectId, op, { ...args, opId }, session, undefined, taskId)
      } catch (error) {
        if (!onlineAtSend || !lost(error)) throw error
        last = error
      }
    }
    throw last ?? new RemoteError('offline', say().offline(this.#deps.store.peer(peerId)?.name ?? ''))
  }

  close() {
    if (this.#expiry) clearTimeout(this.#expiry)
    this.links.close()
  }
}
