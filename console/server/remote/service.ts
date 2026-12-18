import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Duplex } from 'node:stream'
import { copyOf } from '@dfs/contracts'
import type { Hono } from 'hono'
import { z } from 'zod'
import {
  REMOTE_SCOPES,
  type RemoteAuditEntry,
  type RemoteConnectResponse,
  type RemoteInviteResponse,
  type RemoteView,
} from '../../shared/api.ts'
import type { AppEnv } from '../app.ts'
import { remoteCopy } from '../copy/remote.ts'
import type { Delegation } from './delegation.ts'
import { RemoteError } from './files.ts'
import type { RemoteGrantee } from './grantee.ts'
import type { RemoteGrantor } from './grantor.ts'
import { fingerprintOf, type Identity } from './identity.ts'
import { identify, validNonce } from './peer-handshake.ts'
import { REMOTE_HANDSHAKE_PATH, REMOTE_LINK_PATH } from './protocol.ts'
import type { RemoteStore } from './store.ts'
import { Selection, Submission } from './task-protocol.ts'

const HANDSHAKE_BODY_LIMIT = 16 * 1024

export interface RemoteService {
  delegation?: Delegation
  store: RemoteStore
  identity: Identity
  name: () => string
  grantor: RemoteGrantor
  grantee: RemoteGrantee
}

export function isRemotePeerPath(pathname: string) {
  return pathname === REMOTE_HANDSHAKE_PATH || pathname === REMOTE_LINK_PATH
}

function sendJson(res: ServerResponse, status: number, body: unknown) {
  const text = JSON.stringify(body)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(text),
  })
  res.end(text)
}

export async function handleRemotePeerHttp(service: RemoteService, req: IncomingMessage, res: ServerResponse) {
  if (req.headers.origin || !(await service.grantee.links.trusted(req.socket.remoteAddress)))
    return sendJson(res, 403, { error: 'forbidden' })
  if (req.method === 'HEAD' && req.url === REMOTE_HANDSHAKE_PATH) {
    const challenge = req.headers['x-dfs-challenge']
    if (!validNonce(challenge)) return res.writeHead(400).end()
    return res.writeHead(204, { 'cache-control': 'no-store', ...identify(service.identity, challenge) }).end()
  }
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'POST only' })
  const chunks: Buffer[] = []
  let size = 0
  req.on('data', (chunk: Buffer) => {
    size += chunk.length
    if (size > HANDSHAKE_BODY_LIMIT) {
      sendJson(res, 413, { error: 'too large' })
      req.destroy()
      return
    }
    chunks.push(chunk)
  })
  req.on('end', () => {
    if (res.headersSent) return
    let body: unknown = null
    try {
      body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    } catch {}
    sendJson(res, 200, service.grantee.handshake(body))
  })
}

export function upgradeRemotePeer(service: RemoteService, req: IncomingMessage, socket: Duplex, head: Buffer) {
  void service.grantee.links
    .trusted(req.socket.remoteAddress)
    .then((ok) => {
      if (!ok || req.headers.origin) socket.destroy()
      else service.grantee.links.upgrade(req, socket, head)
    })
    .catch(() => socket.destroy())
}

const ConnectBody = z.object({ address: z.string().min(1).max(500), code: z.string().min(1).max(64) })
const GrantBody = z.object({
  projectIds: z.array(z.string().min(1).max(80)).max(500),
  scopes: z.array(z.enum(REMOTE_SCOPES)).max(REMOTE_SCOPES.length),
  expiresAt: z.number().int().positive(),
})

function auditCsv(entries: RemoteAuditEntry[]) {
  const cell = (value: unknown) => {
    const raw = value === null || value === undefined ? '' : String(value)
    const text = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
  }
  const head = [
    'id',
    'at',
    'initiator',
    'initiator_id',
    'agent',
    'agent_id',
    'generation',
    'session',
    'kind',
    'project',
    'target',
    'ok',
    'detail',
  ]
  const rows = entries.map((entry) =>
    [
      entry.id,
      new Date(entry.at).toISOString(),
      entry.initiatorName,
      entry.initiatorId,
      entry.peerName,
      entry.peerId,
      entry.generation,
      entry.session,
      entry.kind,
      entry.projectId,
      entry.target,
      entry.ok,
      entry.detail,
    ]
      .map(cell)
      .join(','),
  )
  return [head.join(','), ...rows].join('\n')
}

export function mountRemoteRoutes(app: Hono<AppEnv>, service: RemoteService | null) {
  const say = () => copyOf(remoteCopy)
  const failure = (error: unknown) => {
    if (error instanceof RemoteError) return { error: error.message, code: error.code }
    throw error
  }
  const hostOnly = (onHost: boolean | undefined) => onHost !== true

  app.get('/remote', (c) => {
    if (!service) return c.json({ error: 'remote off' }, 404)
    return c.json({
      identity: { name: service.name(), fingerprint: service.identity.fingerprint },
      grantors: service.grantee.peers(),
      pendingRemovals:
        c.env?.onHost === true
          ? [...new Set(service.store.removals().map((peer) => fingerprintOf(peer.publicKey)))]
          : undefined,
      projects: service.grantee.projects(),
      agentSyncPending:
        c.env?.onHost && service.delegation
          ? service.grantee
              .peers()
              .filter((peer) => peer.online && peer.confirmed && !service.grantee.offers.has(peer.id))
              .map((peer) => peer.id)
          : undefined,
      agents:
        c.env?.onHost && service.delegation
          ? [...service.grantee.offers].flatMap(([peerId, grant]) => (grant ? [{ peerId, grant }] : []))
          : undefined,
      grantor:
        c.env?.onHost === true
          ? {
              ...service.grantor.view(),
              agentPeers: service.delegation
                ? service.store
                    .peers('grantee')
                    .filter((peer) => service.delegation?.agent.grant(peer.id))
                    .map((peer) => peer.id)
                : undefined,
            }
          : null,
    } satisfies RemoteView)
  })

  app.put('/remote/agents/:id/codex', async (c) => {
    if (!service?.delegation || hostOnly(c.env?.onHost)) return c.json({ error: say().hostOnly }, 403)
    const body = z.strictObject({ allowed: z.boolean() }).safeParse(await c.req.json().catch(() => null))
    if (!body.success) return c.json({ error: say().badArgs }, 400)
    try {
      service.delegation.agent.allow(c.req.param('id'), body.data.allowed)
      return c.json({ ok: true })
    } catch (error) {
      return c.json(failure(error), 400)
    }
  })

  app.post('/remote/agents/local', async (c) => {
    if (!service?.delegation || hostOnly(c.env?.onHost)) return c.json({ error: say().hostOnly }, 403)
    const body = z.strictObject({ project: z.string().min(1).max(200) }).safeParse(await c.req.json().catch(() => null))
    if (!body.success) return c.json({ error: say().badArgs }, 400)
    return c.json({ problem: await service.delegation.localProblem(body.data.project) })
  })

  for (const action of ['inspect', 'submit'] as const) {
    app.post(`/remote/agents/${action}`, async (c) => {
      if (!service?.delegation || hostOnly(c.env?.onHost)) return c.json({ error: say().hostOnly }, 403)
      const raw: unknown = await c.req.json().catch(() => null)
      try {
        if (action === 'inspect') {
          const parsed = Selection.safeParse(raw)
          if (!parsed.success) return c.json({ error: say().badArgs }, 400)
          return c.json(await service.delegation.inspect(parsed.data))
        }
        const parsed = Submission.safeParse(raw)
        if (!parsed.success) return c.json({ error: say().badArgs }, 400)
        return c.json(await service.delegation.submit(parsed.data))
      } catch (error) {
        return c.json(failure(error), error instanceof RemoteError && error.code === 'uncertain' ? 504 : 409)
      }
    })
  }

  app.post('/remote/invites', (c) => {
    if (!service) return c.json({ error: 'remote off' }, 404)
    if (hostOnly(c.env?.onHost)) return c.json({ error: say().hostOnly }, 403)
    const invite = service.grantee.invite()
    return c.json({
      ...invite,
      identity: { name: service.name(), fingerprint: service.identity.fingerprint },
    } satisfies RemoteInviteResponse)
  })

  app.post('/remote/grantors/:id/confirm', (c) => {
    if (!service) return c.json({ error: 'remote off' }, 404)
    if (hostOnly(c.env?.onHost)) return c.json({ error: say().hostOnly }, 403)
    try {
      service.grantee.confirm(c.req.param('id'))
      return c.json({ ok: true })
    } catch (error) {
      const body = failure(error)
      return c.json(body, body.code === 'handshake-pending' ? 409 : 404)
    }
  })

  app.delete('/remote/grantors/:id', (c) => {
    if (!service) return c.json({ error: 'remote off' }, 404)
    if (hostOnly(c.env?.onHost)) return c.json({ error: say().hostOnly }, 403)
    try {
      return c.json({ ok: true, ...service.grantee.forget(c.req.param('id')) })
    } catch (error) {
      return c.json(failure(error), 404)
    }
  })

  app.post('/remote/connect', async (c) => {
    if (!service) return c.json({ error: 'remote off' }, 404)
    if (hostOnly(c.env?.onHost)) return c.json({ error: say().hostOnly }, 403)
    const body = ConnectBody.safeParse(await c.req.json().catch(() => null))
    if (!body.success) return c.json({ ok: false, error: say().badArgs } satisfies RemoteConnectResponse, 400)
    try {
      const peer = await service.grantor.connect(body.data.address, body.data.code)
      const view = service.grantor.view().peers.find((candidate) => candidate.id === peer.id)
      return c.json({ ok: true, peer: view } satisfies RemoteConnectResponse)
    } catch (error) {
      return c.json({ ok: false, ...failure(error) } satisfies RemoteConnectResponse)
    }
  })

  app.post('/remote/grantees/:id/confirm', (c) => {
    if (!service) return c.json({ error: 'remote off' }, 404)
    if (hostOnly(c.env?.onHost)) return c.json({ error: say().hostOnly }, 403)
    try {
      service.grantor.confirm(c.req.param('id'))
      return c.json({ ok: true })
    } catch (error) {
      const body = failure(error)
      return c.json(body, body.code === 'handshake-pending' ? 409 : 404)
    }
  })

  app.delete('/remote/grantees/:id', (c) => {
    if (!service) return c.json({ error: 'remote off' }, 404)
    if (hostOnly(c.env?.onHost)) return c.json({ error: say().hostOnly }, 403)
    try {
      return c.json({ ok: true, ...service.grantor.forget(c.req.param('id')) })
    } catch (error) {
      return c.json(failure(error), 404)
    }
  })

  app.put('/remote/grants/:peerId', async (c) => {
    if (!service) return c.json({ error: 'remote off' }, 404)
    if (hostOnly(c.env?.onHost)) return c.json({ error: say().hostOnly }, 403)
    const body = GrantBody.safeParse(await c.req.json().catch(() => null))
    if (!body.success) return c.json({ error: say().badGrant }, 400)
    try {
      return c.json(service.grantor.setGrant(c.req.param('peerId'), body.data))
    } catch (error) {
      return c.json(failure(error), 400)
    }
  })

  app.post('/remote/grants/:peerId/revoke', async (c) => {
    if (!service) return c.json({ error: 'remote off' }, 404)
    if (hostOnly(c.env?.onHost)) return c.json({ error: say().hostOnly }, 403)
    const body = z
      .strictObject({ stopRenders: z.boolean().optional(), projectId: z.string().min(1).max(80) })
      .safeParse(await c.req.json().catch(() => null))
    if (!body.success) return c.json({ error: say().badGrant }, 400)
    try {
      const stopped = await service.grantor.revoke(c.req.param('peerId'), body.data)
      return c.json({ ok: true, stopped })
    } catch (error) {
      return c.json(failure(error), 404)
    }
  })

  app.get('/remote/audit', (c) => {
    if (!service) return c.json({ error: 'remote off' }, 404)
    if (hostOnly(c.env?.onHost)) return c.json({ error: say().hostOnly }, 403)
    const before = Number(c.req.query('before'))
    const csv = c.req.query('format') === 'csv'
    const entries = service.store.auditLog({
      peerId: c.req.query('peer') ?? null,
      before: Number.isFinite(before) && before > 0 ? before : null,
      limit: csv ? 5000 : 200,
    })
    if (!csv) return c.json(entries)
    let csvText = auditCsv(entries)
    let page = entries
    while (page.length === 5000) {
      page = service.store.auditLog({ peerId: c.req.query('peer'), before: page[page.length - 1].id, limit: 5000 })
      if (page.length) csvText += auditCsv(page).slice(auditCsv([]).length)
    }
    return c.body(csvText, 200, {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': 'attachment; filename="dfs-remote-audit.csv"',
    })
  })
}
