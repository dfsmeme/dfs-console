import { randomUUID } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import {
  AssetId,
  copyOf,
  REMOTE_RENDER_ACTIONS,
  type RemotePluginRead,
  type RemoteRenderAction,
  UPLOAD_GRANT_HEADER,
} from '@dfs/contracts'
import type { WebSocket } from 'ws'
import type { RemoteAuditEntry, RemoteGrantorView, RemoteGrantView, RemoteScope } from '../../shared/api.ts'
import { remoteCopy } from '../copy/remote.ts'
import type { PluginCaller } from '../plugins/host.ts'
import { type Projects, projectEngineOf, projectTitle } from '../projects.ts'
import { assetRefsIn } from './asset-transfer.ts'
import {
  type AssetsRelay,
  auditedRoute,
  checkBrowserUploadGrant,
  checkUploadGrant,
  corsHeaders,
  type DirectTickets,
  parseDirectPath,
  RELAY_JSON_LIMIT,
  type RelayRoute,
  relayDevice,
  relayRoute,
} from './assets-relay.ts'
import { listDir, RemoteError, readFileRange, searchFiles } from './files.ts'
import type { RemoteGrantee } from './grantee.ts'
import type { Identity } from './identity.ts'
import { fixedToolScope, type PluginReader, REMOTE_STATUS_WAIT_SECONDS, type RendersPage } from './plugin-reader.ts'
import { checkRequest, compatiblePlugin, REMOTE_RENDER_STATUS, requestPlugin } from './plugin-versions.ts'
import { checkTask, projectAccess, type TaskAuthority, type TaskParty, unverifiedTask } from './project-access.ts'
import {
  type GrantedProjectMessage,
  type LinkMessage,
  REMOTE_OPS,
  REMOTE_WRITE_PROTOCOL,
  type RemoteOp,
} from './protocol.ts'
import { pathScrubber } from './scrub.ts'
import type { RemoteStore } from './store.ts'
import { delegatedPrefix } from './task-protocol.ts'
import { digestOf, pluginThreadKey, type RemoteTurnKey, type RemoteWrites } from './writes.ts'

const say = () => copyOf(remoteCopy)
const REPUSH_MS = 60_000
const RENDERS_PAGE_SESSION = 'page'
const taskRenderOwner = (taskId: string) => `task-${taskId}`
const directRenderOwner = ({ peerId, firstGeneration }: RemoteGrantView) =>
  firstGeneration === 1 ? peerId : `${peerId}~${firstGeneration}`
const RENDERS_PAGE_QUIET = new Set(['state', 'log', 'thumbnail', 'compositions'])

type ProjectRequest = Extract<LinkMessage, { t: 'req' }>
interface ProjectAccess {
  check(): RemoteScope[]
  owner: string
  initiator: TaskParty | null
  agent: TaskParty | null
}

export interface GrantorDeps {
  tasks?: TaskAuthority
  store: RemoteStore
  identity: Identity
  name: () => string
  projects: Pick<Projects, 'list' | 'resolve'>
  plugins?: PluginReader | null
  writes?: RemoteWrites | null
  remoteRead?: ((pluginId: string, body: RemotePluginRead) => Promise<unknown>) | null
  rendersPage?: RendersPage | null
  assetsRelay?: AssetsRelay | null
  cutVoiceover?:
    | ((
        args: Record<string, unknown>,
        context: { projectId: string; threadId: string; recheck: () => void },
      ) => Promise<unknown>)
    | null
  tickets?: DirectTickets | null
  directOrigins?: () => string[]
  publish: () => void
  now?: () => number
  grantee: RemoteGrantee
  version?: () => string
  writeProtocol?: number
}

function remoteReadTarget(plugin: string, request: unknown) {
  const fields = request && typeof request === 'object' ? (request as { op?: unknown; id?: unknown }) : {}
  const op = typeof fields.op === 'string' ? fields.op : ''
  return typeof fields.id === 'string' ? `${plugin}/${op} ${fields.id}` : `${plugin}/${op}`
}

type AuditResult = Pick<RemoteAuditEntry, 'ok' | 'detail'>

function auditResult(result: unknown, route: RelayRoute | null): AuditResult {
  const outcome = result as {
    isError?: boolean
    ok?: boolean
    status?: number
    body?: { ok?: boolean; cancelled?: unknown }
  } | null
  if (
    outcome?.isError === true ||
    outcome?.ok === false ||
    (route && (Number(outcome?.status) >= 400 || outcome?.body?.ok === false))
  )
    return { ok: false, detail: null }
  const body = outcome?.body
  if (route !== 'item-delete' || body?.ok !== true || typeof body.cancelled !== 'boolean')
    return { ok: true, detail: null }
  return { ok: true, detail: body.cancelled ? say().uploadCancelled : say().noUploadsCancelled }
}

function remoteReadResult(result: unknown): AuditResult {
  const answer = (result && typeof result === 'object' ? result : {}) as {
    error?: unknown
    preview?: { state?: unknown; reason?: unknown }
    result?: { isError?: unknown; content?: unknown }
  }
  const text = (value: unknown) => (typeof value === 'string' ? value : '')
  if (typeof answer.error === 'string') return { ok: false, detail: say().readRefused(answer.error).slice(0, 500) }
  if (answer.preview?.state === 'failed')
    return { ok: false, detail: say().readNothing(text(answer.preview.reason)).slice(0, 500) }
  if (answer.result?.isError === true) {
    const first = Array.isArray(answer.result.content) ? (answer.result.content[0] as { text?: unknown }) : null
    return { ok: false, detail: say().readNothing(text(first?.text)).slice(0, 500) }
  }
  return { ok: true, detail: null }
}

function auditError(executed: AuditResult | null, message: string): AuditResult {
  const problem = executed === null ? message : say().undelivered(message)
  const detail = executed?.detail ? `${executed.detail} · ${problem}` : problem
  return { ok: executed?.ok ?? false, detail: detail.slice(0, 500) }
}

export class RemoteGrantor {
  readonly #deps: GrantorDeps
  readonly #adoptions = new Map<
    string,
    {
      projectId: string
      pluginId: string
      thread: string
      check: (ids: string[]) => Promise<() => void>
    }
  >()
  readonly #listSequence = new WeakMap<WebSocket, number>()
  agentGrant?: (peerId: string) => string | null
  bindTasks(tasks: TaskAuthority, grant: (peerId: string) => string | null) {
    this.#deps.tasks = tasks
    this.agentGrant = grant
  }
  refreshAgent(peerId: string) {
    this.#push(peerId)
    this.#deps.publish()
  }

  #expiry: ReturnType<typeof setTimeout> | null = null
  #repush: ReturnType<typeof setInterval> | null = null

  constructor(deps: GrantorDeps) {
    this.#deps = deps
    this.#links.host = {
      push: (id) => this.#push(id),
      answer: (id, message, signal) => this.#answer(id, message, signal),
      forget: (id) => {
        this.#deps.tickets?.forgetPeer(id)
        this.#deps.writes?.forgetPeer(id)
      },
    }
  }

  get #links() {
    return this.#deps.grantee.links
  }
  get #now() {
    return (this.#deps.now ?? Date.now)()
  }

  start() {
    this.#links.start()
    this.#repush = setInterval(() => this.#pushAll(), REPUSH_MS)
    this.#repush.unref()
    this.#scheduleExpiry()
  }

  close() {
    if (this.#expiry) clearTimeout(this.#expiry)
    if (this.#repush) clearInterval(this.#repush)
    this.#repush = null
    this.#links.close()
  }

  connect(address: string, code: string) {
    return this.#links.connect(address, code)
  }
  confirm(peerId: string) {
    this.#links.confirm(this.#peer(peerId).id)
  }
  forget(peerId: string) {
    return this.#links.forget(this.#peer(peerId).id)
  }

  setGrant(peerId: string, input: { projectIds: string[]; scopes: RemoteScope[]; expiresAt: number }) {
    const peer = this.#peer(peerId)
    if (!input.projectIds.length) throw new RemoteError('no-projects', say().noProjects)
    if (!input.scopes.length || input.expiresAt <= this.#now) throw new RemoteError('bad-grant', say().badGrant)
    const relation = this.#deps.store.relationship(peer.id)
    if (!relation?.confirmed || relation.granteeId !== peer.id) throw new RemoteError('unconfirmed', say().notConfirmed)
    const known = new Set(this.#deps.projects.list().map((project) => project.id))
    if (input.projectIds.some((id) => !known.has(id))) throw new RemoteError('bad-grant', say().badGrant)
    const grant = this.#deps.store.setGrant(peer.id, input, this.#now)
    this.#push(peer.id)
    this.#scheduleExpiry()
    this.#deps.publish()
    return grant
  }

  async revoke(peerId: string, options: { stopRenders?: boolean; projectId?: string } = {}) {
    const peer = this.#peer(peerId)
    const grants = this.#deps.store
      .grants(peer.id, options.projectId)
      .filter((grant) => grant.revokedAt === null && grant.expiresAt > this.#now && grant.scopes.includes('render'))
    this.#deps.store.revokeGrant(peer.id, this.#now, options.projectId)
    this.#deps.tickets?.forgetPeer(peer.id, options.projectId)
    this.#push(peer.id)
    this.#scheduleExpiry()
    this.#deps.publish()
    const plugins = this.#deps.plugins
    if (options.stopRenders !== true || !plugins) return 0
    let stopped = 0
    for (const grant of grants) {
      const { projectId } = grant
      const tasks = this.#deps.tasks?.renderTasks?.(grant) ?? []
      const stillRevoked = () => {
        const current = this.#deps.store.grant(peer.id, projectId)
        if (!current || current.generation !== grant.generation || current.revokedAt === null) throw unverifiedTask()
      }
      for (const owner of [...tasks.map(taskRenderOwner), directRenderOwner(grant)]) {
        const result = (await plugins
          .call(
            projectId,
            'editor',
            'cancel_render',
            {},
            { thread: pluginThreadKey(owner, 'revoke'), turn: '' },
            stillRevoked,
          )
          .catch(() => null)) as { isError?: boolean } | null
        if (result && !result.isError) {
          stopped++
          break
        }
      }
    }
    return stopped
  }

  projectsChanged() {
    const listed = new Set(this.#deps.projects.list().map((project) => project.id))
    for (const grant of this.#deps.store.grants()) {
      if (!listed.has(grant.projectId) && grant.revokedAt === null)
        this.#deps.store.revokeGrant(grant.peerId, this.#now, grant.projectId)
    }
    this.#pushAll()
    this.#deps.publish()
  }

  view(): RemoteGrantorView {
    return {
      peers: this.#deps.store.peers('grantee').map((peer) => this.#links.view(peer)),
      grants: this.#deps.store.grants(),
      projects: this.#deps.projects
        .list()
        .map((project) => ({ id: project.id, name: project.name, title: project.title })),
    }
  }

  #peer(peerId: string) {
    const peer = this.#deps.store.peer(peerId)
    if (peer?.role !== 'grantee') throw new RemoteError('no-peer', say().noPeer)
    return peer
  }

  get #writeProtocol() {
    return this.#deps.writeProtocol ?? REMOTE_WRITE_PROTOCOL
  }

  get #version() {
    return this.#deps.version?.() || '0.0.0'
  }

  limited(peerId: string): string | null {
    const greeting = this.#links.link(peerId)?.greeting
    if (!greeting || greeting.write === this.#writeProtocol) return null
    const peerName = this.#deps.store.peer(peerId)?.name ?? ''
    return greeting.write < this.#writeProtocol
      ? say().upgradeNeeded(peerName, greeting.version, this.#version)
      : say().upgradeNeeded(this.#deps.name(), this.#version, greeting.version)
  }

  #grantedProjects(peerId: string): GrantedProjectMessage[] {
    const relationship = this.#deps.store.relationship(peerId)
    if (!relationship?.confirmed || relationship.granteeId !== peerId) return []
    const listed = new Map(this.#deps.projects.list().map((project) => [project.id, project]))
    const limited = this.limited(peerId)
    return this.#deps.store.grants(peerId).flatMap((grant) => {
      if (grant.revokedAt !== null || grant.expiresAt <= this.#now) return []
      const id = grant.projectId
      const project = listed.get(id)
      if (!project) return []
      return [
        {
          projectId: id,
          name: project.name,
          title: project.title,
          engine: project.problem ? null : projectEngineOf(project.dir),
          scopes: limited ? grant.scopes.filter((scope) => scope === 'read') : grant.scopes,
          expiresAt: grant.expiresAt,
          generation: grant.generation,
          firstGeneration: grant.firstGeneration,
          limited,
        },
      ]
    })
  }

  #push(peerId: string) {
    const link = this.#links.link(peerId)
    if (!link) return
    const projects = this.#grantedProjects(peerId)
    const sequence = (this.#listSequence.get(link.socket) ?? 0) + 1
    this.#listSequence.set(link.socket, sequence)
    link.socket.send(
      JSON.stringify({
        t: 'projects',
        sequence,
        pluginVersions: this.#deps.grantee.pluginVersions,
        agentGrant: this.agentGrant?.(peerId),
        agentOutcomes: true,
        agentQuestions: true,
        projects,
        direct:
          this.#deps.tickets &&
          projects.some((project) => project.expiresAt > this.#now && project.scopes.includes('edit'))
            ? (this.#deps.directOrigins?.() ?? [])
            : [],
      } satisfies LinkMessage),
    )
  }

  #scheduleExpiry() {
    if (!this.#repush) return
    if (this.#expiry) clearTimeout(this.#expiry)
    const now = this.#now
    let next = Infinity
    for (const grant of this.#deps.store.grants()) {
      if (grant.revokedAt === null && grant.expiresAt > now) next = Math.min(next, grant.expiresAt)
    }
    if (!Number.isFinite(next)) return
    this.#expiry = setTimeout(
      () => {
        this.#pushAll()
        this.#deps.publish()
        this.#scheduleExpiry()
      },
      Math.min(next - now, 2_147_483_647),
    )
    this.#expiry.unref()
  }

  #pushAll() {
    for (const peer of this.#deps.store.peers('grantee')) this.#push(peer.id)
  }

  #withoutLocalPaths(request: Extract<LinkMessage, { t: 'req' }>, result: unknown) {
    const args = request.args && typeof request.args === 'object' ? request.args : {}
    const tool =
      request.op === 'plugin.call' && typeof args.plugin === 'string' && typeof args.tool === 'string'
        ? fixedToolScope(args.plugin, args.tool)
        : null
    const scrub =
      (request.op === 'renders.page' && args.action !== 'thumbnail') ||
      request.op === 'ops.result' ||
      tool === 'check' ||
      tool === 'render'
    if (!scrub || typeof request.projectId !== 'string') return result
    try {
      return pathScrubber(this.#deps.projects.resolve(request.projectId).dir)(result)
    } catch {
      return result
    }
  }

  localAgent(request: ProjectRequest & { taskId: string }, gone: AbortSignal) {
    return this.#answer(null, request, gone)
  }

  async #answer(peerId: string | null, request: ProjectRequest, gone: AbortSignal): Promise<LinkMessage> {
    const { store } = this.#deps
    const peer = peerId === null ? { id: 'local', name: this.#deps.name() } : store.peer(peerId)
    const at = this.#now
    let initiator: { id: string; name: string } | null = null
    const target =
      request.op === 'plugin.call' && typeof request.args?.plugin === 'string' && typeof request.args.tool === 'string'
        ? `${request.args.plugin}/${request.args.tool}`
        : request.op === 'assets.cut'
          ? 'assets/cut_voiceover'
          : request.op === 'renders.page' && typeof request.args?.action === 'string'
            ? `renders/${request.args.action}`
            : request.op === 'plugin.remoteRead' && typeof request.args?.plugin === 'string'
              ? remoteReadTarget(request.args.plugin, request.args.request)
              : typeof request.args?.path === 'string'
                ? request.args.path
                : typeof request.args?.plugin === 'string'
                  ? request.args.plugin
                  : typeof request.args?.opId === 'string'
                    ? request.args.opId
                    : null
    let executed: AuditResult | null = null
    const record = ({ ok, detail }: AuditResult) =>
      store.audit({
        peerId: peer?.id ?? peerId ?? 'local',
        peerName: peer?.name ?? '',
        initiator,
        generation: typeof request.generation === 'number' ? request.generation : null,
        at,
        session: typeof request.session === 'string' ? request.session.slice(0, 200) : null,
        kind: typeof request.op === 'string' ? request.op.slice(0, 40) : '',
        projectId:
          request.op !== 'plugin.remoteRead' && typeof request.projectId === 'string'
            ? request.projectId.slice(0, 80)
            : null,
        target: target ? target.slice(0, 500) : null,
        ok,
        detail,
      })
    try {
      if (!peer || typeof request.projectId !== 'string' || !request.projectId || typeof request.op !== 'string')
        throw new RemoteError('bad-args', say().badArgs)
      if (request.session !== null && (typeof request.session !== 'string' || request.session.length > 200))
        throw new RemoteError('bad-args', say().badArgs)
      if (typeof request.taskId === 'string')
        await this.#deps.tasks?.verify?.(request.taskId, peerId, request.op === 'turn.changes')
      const access = this.#access(peerId, request)
      initiator =
        access.initiator === null ? { id: 'local', name: this.#deps.name() } : store.peer(access.initiator.peerId)
      const result = await this.#run(peer, request, access, gone)
      const route = request.op === 'assets.upload' ? relayRoute(request.args?.method, request.args?.path) : null
      executed = request.op === 'plugin.remoteRead' ? remoteReadResult(result) : auditResult(result, route)
      if (request.taskId) {
        await this.#deps.tasks?.verify?.(request.taskId, peerId, request.op === 'turn.changes')
        if (gone.aborted) throw unverifiedTask()
      }
      access.check()
      const safeResult = this.#withoutLocalPaths(request, result)
      const quiet =
        (request.op === 'renders.page' && RENDERS_PAGE_QUIET.has(String(request.args?.action))) ||
        (request.op === 'assets.upload' && !auditedRoute(route))
      if (!quiet) record(executed)
      return { t: 'res', id: request.id, ok: true, result: safeResult }
    } catch (error) {
      const known = error instanceof RemoteError
      const message = known ? error.message : say().pluginFailed((error as Error).message)
      record(auditError(executed, message))
      return { t: 'res', id: request.id, ok: false, code: known ? error.code : 'failed', error: message }
    }
  }

  #access(peerId: string | null, request: ProjectRequest) {
    const { store, tasks } = this.#deps
    const { projectId, taskId, session, generation } = request
    if (['initiator', 'initiatorId', 'agent', 'agentId', 'peerId', 'task'].some((key) => Object.hasOwn(request, key)))
      throw unverifiedTask()
    const parties = () => {
      if (taskId !== undefined) {
        if (typeof taskId !== 'string') throw unverifiedTask()
        return checkTask(tasks, taskId, peerId, request, 'accept')
      }
      if (
        peerId === null ||
        session?.startsWith(delegatedPrefix) ||
        (typeof request.args?.turn === 'string' && request.args.turn.startsWith('turn_delegated_')) ||
        (session && tasks?.bound(peerId, session))
      )
        throw unverifiedTask()
      const relation = store.relationship(peerId)
      if (!relation || relation.granteeId !== peerId) throw new RemoteError('no-grant', say().noGrant)
      const party = { peerId, publicKey: relation.publicKey, epoch: relation.epoch, generation }
      return { initiator: party, agent: party }
    }
    const trusted = parties()
    const owner = digestOf([projectId, session, trusted])
    const check = () => {
      if (taskId !== undefined) {
        const current = checkTask(tasks, taskId, peerId, request, 'continue')
        if (owner !== digestOf([projectId, session, current])) throw unverifiedTask()
      }
      if (taskId === undefined && session && tasks?.bound(peerId, session)) throw unverifiedTask()
      return projectAccess(store, projectId, trusted, this.#deps.name(), this.#now)
    }
    return { check, owner, initiator: trusted.initiator, agent: trusted.agent }
  }

  #readableGrants(peerId: string) {
    const listed = new Set(this.#deps.projects.list().map((project) => project.id))
    return this.#deps.store
      .grants(peerId)
      .filter(
        (grant) =>
          listed.has(grant.projectId) &&
          grant.revokedAt === null &&
          grant.expiresAt > this.#now &&
          grant.scopes.includes('read'),
      )
  }

  #checkReadGrants(grants: RemoteGrantView[]) {
    const listed = new Set(this.#deps.projects.list().map((project) => project.id))
    for (const grant of grants) {
      const current = this.#deps.store.grant(grant.peerId, grant.projectId)
      if (
        !listed.has(grant.projectId) ||
        !current ||
        current.revokedAt !== null ||
        current.generation !== grant.generation ||
        current.expiresAt <= this.#now ||
        !current.scopes.includes('read')
      )
        throw new RemoteError('stale-generation', say().staleGeneration)
    }
  }

  #assetCheck(access: ProjectAccess, stillGranted: (scope?: RemoteScope) => void) {
    const peers = new Set([access.initiator?.peerId, access.agent?.peerId])
    const initial = [...peers].flatMap((peer) => (peer ? [{ peer, grants: this.#readableGrants(peer) }] : []))
    return async (ids: string[]) => {
      const read = this.#deps.remoteRead
      if (!read || !ids.length || ids.some((id) => !AssetId.safeParse(id).success))
        throw new RemoteError('asset-not-shared', say().assetNotShared)
      const used: RemoteGrantView[] = []
      const recheck = () => {
        stillGranted('read')
        stillGranted('edit')
        this.#checkReadGrants(used)
      }
      recheck()
      for (const { peer, grants } of initial) {
        const active = new Map(this.#readableGrants(peer).map((grant) => [grant.projectId, grant.generation]))
        const valid = grants.filter((grant) => active.get(grant.projectId) === grant.generation)
        if (!valid.length) throw new RemoteError('asset-not-shared', say().assetNotShared)
        used.push(...valid)
        const projects = valid.map((grant) => grant.projectId)
        for (const id of new Set(ids)) {
          const result = await read('assets', { projects, machine: this.#deps.name(), request: { op: 'get', id } })
          recheck()
          if ((result as { asset?: { id?: unknown } } | null)?.asset?.id !== id)
            throw new RemoteError('asset-not-shared', say().assetNotShared)
        }
      }
      return recheck
    }
  }

  readonly remoteAdoption = async (caller: PluginCaller, key: string, thread: string, ids: string[]) => {
    const approval = this.#adoptions.get(key)
    if (
      !approval ||
      caller.projectId !== approval.projectId ||
      caller.pluginId !== approval.pluginId ||
      thread !== approval.thread
    )
      throw unverifiedTask()
    const recheck = await approval.check(ids)
    return () => {
      if (this.#adoptions.get(key) !== approval) throw unverifiedTask()
      recheck()
    }
  }

  #directProblem(ticket: { peerId: string; projectId: string; generation: number }) {
    const peer = this.#deps.store.peer(ticket.peerId)
    const relationship = this.#deps.store.relationship(ticket.peerId)
    const grant =
      relationship?.confirmed && relationship.granteeId === ticket.peerId
        ? this.#deps.store.grant(ticket.peerId, ticket.projectId)
        : null
    const name = this.#deps.name()
    if (!peer || !grant) return new RemoteError('no-grant', say().noGrant)
    if (grant.revokedAt !== null) return new RemoteError('revoked', say().revoked(name))
    if (grant.expiresAt <= this.#now) return new RemoteError('expired', say().expired(name))
    if (!grant.scopes.includes('edit')) return new RemoteError('scope', say().scopeMissing(say().scopeNames.edit))
    if (grant.generation !== ticket.generation) return new RemoteError('stale-generation', say().staleGeneration)
    const limited = this.limited(peer.id)
    if (limited) return new RemoteError('version', limited)
    try {
      this.#deps.projects.resolve(ticket.projectId)
    } catch {
      return new RemoteError('project-missing', say().projectMissing)
    }
    return { peer }
  }

  async direct(req: IncomingMessage, res: ServerResponse, pathname: string, query: string) {
    const cors = corsHeaders(typeof req.headers.origin === 'string' ? req.headers.origin : undefined)
    const reply = (status: number, body: unknown) => {
      const text = JSON.stringify(body)
      res.writeHead(status, { ...cors, 'content-type': 'application/json; charset=utf-8' })
      res.end(text)
    }
    if (req.method === 'OPTIONS') {
      res.writeHead(204, cors)
      res.end()
      return
    }
    const drain = () => req.resume()
    const parsed = parseDirectPath(pathname)
    const ticket = parsed ? this.#deps.tickets?.resolve(parsed.token) : null
    const relay = this.#deps.assetsRelay
    if (!parsed || !ticket || !relay) {
      drain()
      return reply(200, { error: say().noGrant, code: 'no-grant', unreachable: true })
    }
    const checked = this.#directProblem(ticket)
    if (checked instanceof RemoteError) {
      drain()
      return reply(200, { error: checked.message, code: checked.code, unreachable: true })
    }
    if (parsed.path === 'api/health') {
      drain()
      return reply(200, { ok: true, fingerprint: this.#deps.identity.fingerprint })
    }
    const route = relayRoute(req.method, parsed.path)
    if (!route) {
      drain()
      return reply(404, { error: say().unknownOp })
    }
    const context = {
      projectId: ticket.projectId,
      peerId: checked.peer.id,
      peerName: checked.peer.name,
      device: ticket.device,
    }
    const recheck = () => {
      const problem = this.#directProblem(ticket)
      if (problem instanceof RemoteError) throw problem
    }
    const audit = ({ ok, detail }: AuditResult) => {
      if (!auditedRoute(route)) return
      this.#deps.store.audit({
        peerId: checked.peer.id,
        peerName: checked.peer.name,
        generation: ticket.generation,
        at: this.#now,
        session: null,
        kind: 'assets.direct',
        projectId: ticket.projectId,
        target: `assets/${parsed.path}`.slice(0, 500),
        ok,
        detail,
      })
    }
    let executed: AuditResult | null = null
    try {
      checkBrowserUploadGrant(route, req.headers[UPLOAD_GRANT_HEADER], ticket.generation)
      if (route === 'patch') return await relay.stream(context, req, res, parsed.path, cors, recheck)
      const chunks: Buffer[] = []
      let size = 0
      for await (const chunk of req) {
        size += (chunk as Buffer).length
        if (size > RELAY_JSON_LIMIT) return reply(413, { error: say().badArgs })
        chunks.push(chunk as Buffer)
      }
      let json: unknown
      if (chunks.length) {
        try {
          json = JSON.parse(Buffer.concat(chunks).toString('utf8'))
        } catch {
          return reply(400, { error: say().badArgs })
        }
      }
      recheck()
      checkUploadGrant(route, json, ticket.generation)
      const answer = await relay.call(context, { method: req.method ?? 'GET', path: parsed.path, query, json }, recheck)
      executed = auditResult(answer, route)
      recheck()
      audit(executed)
      return reply(answer.status, answer.body)
    } catch (error) {
      const message = error instanceof RemoteError ? error.message : say().pluginFailed((error as Error).message)
      audit(auditError(executed, message))
      if (!res.headersSent) reply(error instanceof RemoteError ? 400 : 502, { error: message })
    }
  }

  async #run(peer: { id: string; name: string }, request: ProjectRequest, access: ProjectAccess, gone: AbortSignal) {
    const name = this.#deps.name()
    const allScopes = access.check()
    if (!Object.hasOwn(REMOTE_OPS, request.op)) throw new RemoteError('unknown-op', say().unknownOp)
    const op = request.op as RemoteOp
    const limited = this.limited(peer.id)
    const scopes = limited ? allScopes.filter((scope) => scope === 'read') : allScopes
    const need = (scope: RemoteScope) => {
      const restriction = this.limited(peer.id)
      if (scope !== 'read' && restriction) throw new RemoteError('version', restriction)
      if (!access.check().includes(scope)) throw new RemoteError('scope', say().scopeMissing(say().scopeNames[scope]))
    }
    if (op !== 'ops.result') need(REMOTE_OPS[op])
    const args = request.args && typeof request.args === 'object' ? request.args : {}
    if (request.taskId && ['assets.upload', 'renders.page', 'turn.undo'].includes(op)) throw unverifiedTask()
    if (op === 'plugin.remoteRead') {
      if (!this.#deps.remoteRead || args.plugin !== 'assets' || request.taskId !== undefined)
        throw new RemoteError('bad-args', say().badArgs)
      const generations = args.generations as Record<string, number> | undefined
      const grants = this.#readableGrants(peer.id).filter(
        (grant) => grant.projectId === request.projectId || generations?.[grant.projectId] === grant.generation,
      )
      if (!grants.length) throw new RemoteError('no-grant', say().noGrant)
      const result = await this.#deps.remoteRead(args.plugin, {
        projects: grants.map((grant) => grant.projectId),
        machine: name,
        request: args.request ?? null,
      })
      this.#checkReadGrants(grants)
      return result
    }
    let project: { id: string; name: string; dir: string }
    try {
      project = this.#deps.projects.resolve(request.projectId)
    } catch {
      throw new RemoteError('project-missing', say().projectMissing)
    }
    const pluginId = requestPlugin(op, args)
    const checkVersion = () =>
      pluginId && peer.id !== 'local'
        ? checkRequest(pluginId, op, args, this.#deps.grantee.pluginVersions[pluginId])
        : undefined
    const issue = checkVersion()
    const stillGranted = (scope: RemoteScope = 'edit') => {
      if (request.taskId && gone.aborted) throw unverifiedTask()
      need(scope)
      checkVersion()
      if (this.#deps.projects.resolve(request.projectId).dir !== project.dir)
        throw new RemoteError('project-missing', say().projectMissing)
    }
    const renderOwner = () => {
      if (request.taskId) return taskRenderOwner(request.taskId)
      const grant = this.#deps.store.grant(peer.id, project.id)
      if (!grant || grant.generation !== request.generation)
        throw new RemoteError('stale-generation', say().staleGeneration)
      return directRenderOwner(grant)
    }
    const operationOwner = () => digestOf([access.owner, args.turn ?? null])
    const revalidate = async () => {
      if (request.taskId) await this.#deps.tasks?.verify?.(request.taskId, peer.id === 'local' ? null : peer.id, false)
      if (gone.aborted) throw unverifiedTask()
    }
    const turnKey = (): RemoteTurnKey => {
      const turn = typeof args.turn === 'string' ? args.turn : ''
      if (!request.session || !turn || turn.length > 200) throw new RemoteError('bad-args', say().badArgs)
      const session = `${access.owner}:${request.session}`
      return { peerId: peer.id, projectId: project.id, session, turn }
    }
    const writes = () => {
      if (!this.#deps.writes) throw new RemoteError('unknown-op', say().unknownOp)
      return this.#deps.writes
    }
    const write = (run: () => unknown, plugin?: { plugin: string; tool: string }) => {
      const key = turnKey()
      const { opId, ...rest } = args
      return writes().once(
        peer.id,
        opId,
        digestOf([op, project.id, key.session, rest]),
        () =>
          writes().exclusive(
            project.id,
            say().remoteSession(peer.name, key.session),
            async () => {
              if (request.taskId) await revalidate()
              stillGranted()
              writes().assertOpen(key)
              return run()
            },
            gone,
            stillGranted,
          ),
        plugin
          ? { kind: 'plugin', ...plugin }
          : { kind: 'file', root: project.dir, projectId: project.id, session: key.session, turn: key.turn },
        operationOwner(),
      )
    }
    switch (op) {
      case 'project.info':
        return {
          projectId: project.id,
          name: project.name,
          title: projectTitle(project.dir),
          engine: projectEngineOf(project.dir),
          machine: name,
          scopes,
          limited,
        }
      case 'files.list':
        return listDir(project.dir, args.path ?? '')
      case 'files.read':
        return readFileRange(project.dir, args.path, { offset: args.offset, limit: args.limit })
      case 'files.search':
        return searchFiles(project.dir, { query: args.query, mode: args.mode, path: args.path })
      case 'files.write':
        return write(() => writes().write(project.dir, turnKey(), args))
      case 'files.patch':
        return write(() => writes().patch(project.dir, turnKey(), args))
      case 'ops.result': {
        if (typeof args.opId !== 'string') throw new RemoteError('bad-args', say().badArgs)
        const stored = writes().lookup(peer.id, args.opId, operationOwner(), need)
        if (!stored) need('read')
        return stored
      }
      case 'turn.changes':
        return writes().changes(turnKey())
      case 'turn.patch':
        return writes().patchOf(turnKey(), args.path)
      case 'turn.undo':
        return writes().exclusive(
          project.id,
          say().remoteSession(peer.name, turnKey().session),
          () => writes().undo(project.dir, turnKey(), args.confirmed === true, stillGranted),
          gone,
          stillGranted,
        )
      case 'plugin.tools': {
        if (!this.#deps.plugins || typeof args.plugin !== 'string') throw new RemoteError('bad-args', say().badArgs)
        const tools = await this.#deps.plugins.tools(project.id, args.plugin, scopes)
        return { tools: issue ? tools.filter((tool) => compatiblePlugin(issue, 'plugin.call', tool.name)) : tools }
      }
      case 'plugin.call': {
        const plugins = this.#deps.plugins
        if (!plugins || typeof args.plugin !== 'string' || typeof args.tool !== 'string')
          throw new RemoteError('bad-args', say().badArgs)
        const plugin = args.plugin
        const checkAssets = this.#assetCheck(access, stillGranted)
        const tool = await plugins.tool(project.id, plugin, args.tool, allScopes)
        const input =
          args.arguments && typeof args.arguments === 'object' ? { ...(args.arguments as Record<string, unknown>) } : {}
        if (request.taskId) {
          const refs = assetRefsIn(input, '')
          const allowed = this.#deps.tasks?.resolve(request.taskId)?.assets ?? []
          if (refs.elsewhere.size) throw unverifiedTask()
          for (const id of refs.local) {
            if (!allowed.includes(id)) throw unverifiedTask()
            const result = (await this.#deps.remoteRead?.('assets', {
              projects: [project.id],
              machine: name,
              request: { op: 'get', id },
            })) as { asset?: { id?: unknown } } | undefined
            if (result?.asset?.id !== id) throw unverifiedTask()
            stillGranted('read')
          }
        }
        const verify = request.taskId ? revalidate : undefined
        const full = `${plugin}/${tool.name}`
        if (full === REMOTE_RENDER_STATUS)
          input.wait_seconds = Math.min(REMOTE_STATUS_WAIT_SECONDS, Math.max(0, Number(input.wait_seconds) || 0))
        if (full === REMOTE_RENDER_STATUS) {
          stillGranted('read')
          const session = typeof request.session === 'string' ? request.session.slice(0, 200) : ''
          const thread = session ? { thread: pluginThreadKey(peer.id, session), turn: '', machine: name } : null
          return plugins.call(project.id, plugin, tool.name, input, thread, () => stillGranted('read'), verify)
        }
        if (request.taskId) await revalidate()
        stillGranted(tool.scope)
        if (tool.scope === 'read')
          return plugins.call(project.id, plugin, tool.name, input, null, () => stillGranted('read'), verify)
        const key = turnKey()
        const renderTask = tool.scope === 'render' ? request.taskId : undefined
        const turn = {
          thread: pluginThreadKey(tool.scope === 'render' ? renderOwner() : peer.id, key.session),
          turn: key.turn,
          machine: name,
        }
        if (tool.scope === 'edit')
          return write(
            async () => {
              if (full === 'editor/add_asset') {
                if (typeof input.asset_id !== 'string') throw new RemoteError('bad-args', say().badArgs)
                const recheck = await checkAssets([input.asset_id])
                recheck()
                return plugins.call(project.id, plugin, tool.name, input, turn, recheck, verify)
              }
              const adoption = randomUUID()
              this.#adoptions.set(adoption, {
                projectId: project.id,
                pluginId: plugin,
                thread: turn.thread,
                check: checkAssets,
              })
              try {
                return await plugins.call(
                  project.id,
                  plugin,
                  tool.name,
                  input,
                  { ...turn, adoption },
                  () => stillGranted(tool.scope),
                  verify,
                )
              } finally {
                this.#adoptions.delete(adoption)
              }
            },
            { plugin, tool: tool.name },
          )
        const { opId, ...rest } = args
        return writes().once(
          peer.id,
          opId,
          digestOf([op, project.id, key.session, rest]),
          () => {
            stillGranted(tool.scope)
            const dispatch = () => {
              stillGranted(tool.scope)
              if (renderTask && full === 'editor/render') {
                if (!this.#deps.tasks?.markRender) throw unverifiedTask()
                this.#deps.tasks.markRender(renderTask)
              }
            }
            return plugins.call(project.id, plugin, tool.name, input, turn, dispatch, verify)
          },
          { kind: 'plugin', plugin, tool: tool.name, scope: tool.scope },
          operationOwner(),
        )
      }
      case 'assets.upload': {
        const relay = this.#deps.assetsRelay
        if (!relay) throw new RemoteError('unknown-op', say().unknownOp)
        checkUploadGrant(relayRoute(args.method, args.path), args.json, request.generation)
        return relay.call(
          {
            projectId: project.id,
            peerId: peer.id,
            peerName: peer.name,
            device: relayDevice(peer.id, project.id, request.generation, args.device),
          },
          {
            method: String(args.method ?? ''),
            path: String(args.path ?? ''),
            query: typeof args.query === 'string' ? args.query : null,
            json: args.json,
            data: typeof args.data === 'string' ? args.data : null,
            offset: typeof args.offset === 'number' ? args.offset : null,
            sender: typeof args.sender === 'string' ? args.sender : null,
          },
          stillGranted,
        )
      }
      case 'assets.ticket': {
        const tickets = this.#deps.tickets
        if (request.taskId !== undefined || !tickets || !this.#deps.assetsRelay)
          throw new RemoteError('unknown-op', say().unknownOp)
        return tickets.issue({
          peerId: peer.id,
          projectId: project.id,
          device: relayDevice(peer.id, project.id, request.generation, args.device),
          generation: request.generation,
        })
      }
      case 'assets.cut': {
        const cut = this.#deps.cutVoiceover
        if (request.taskId !== undefined || !cut) throw new RemoteError('unknown-op', say().unknownOp)
        const input = args.arguments as Record<string, unknown> | null | undefined
        const id = input && typeof input === 'object' ? input.asset_id : null
        if (!input || typeof id !== 'string') throw new RemoteError('bad-args', say().badArgs)
        const checkAssets = this.#assetCheck(access, stillGranted)
        const threadId = pluginThreadKey(peer.id, turnKey().session)
        return write(
          async () => {
            const recheck = await checkAssets([id])
            recheck()
            return cut(input, { projectId: project.id, threadId, recheck })
          },
          { plugin: 'assets', tool: 'cut_voiceover' },
        )
      }
      case 'renders.page': {
        const page = this.#deps.rendersPage
        const action = args.action as RemoteRenderAction
        if (!page || !REMOTE_RENDER_ACTIONS.includes(action)) throw new RemoteError('bad-args', say().badArgs)
        const text = (value: unknown, max: number) => (typeof value === 'string' ? value.slice(0, max) : undefined)
        const call = {
          action,
          request: args.request,
          id: text(args.id, 80),
          engine: text(args.engine, 40),
          dir: text(args.dir, 500),
        }
        const turn = { thread: pluginThreadKey(renderOwner(), RENDERS_PAGE_SESSION), turn: '', machine: name }
        if (action !== 'start' && action !== 'cancel') return page(project.id, call, turn)
        const { opId, ...rest } = args
        return writes().once(
          peer.id,
          opId,
          digestOf([op, project.id, RENDERS_PAGE_SESSION, rest]),
          () => {
            stillGranted('render')
            return page(project.id, call, turn, () => stillGranted('render'))
          },
          { kind: 'plugin', plugin: 'editor', scope: 'render', tool: action === 'start' ? 'render' : 'cancel_render' },
          operationOwner(),
        )
      }
    }
  }
}
