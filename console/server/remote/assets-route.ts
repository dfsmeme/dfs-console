import { copyOf, UPLOAD_GRANT_HEADER, UPLOAD_OFFSET_HEADER, UPLOAD_SENDER_HEADER } from '@dfs/contracts'
import { PAGE_API_HEADER, pageApiOf } from '@dfs/contracts/page-version'
import type { Hono } from 'hono'
import type { RemoteUploadRoute } from '../../shared/api.ts'
import { CONSOLE_API_VERSION } from '../../shared/build.ts'
import type { AppEnv } from '../app.ts'
import { remoteCopy } from '../copy/remote.ts'
import {
  checkBrowserUploadGrant,
  checkUploadGrant,
  RELAY_PIECE_BYTES,
  RELAY_PIECE_TIMEOUT_MS,
  type RelayReply,
  relayRoute,
} from './assets-relay.ts'
import { parseRemoteProjectId } from './bridge.ts'
import { RemoteError } from './files.ts'
import type { RemoteGrantee } from './grantee.ts'

const say = () => copyOf(remoteCopy)
const PREFIX = /^\/api\/remote\/projects\/([^/]+)\/assets\/(.+)$/

type Grantee = Pick<RemoteGrantee, 'call' | 'direct' | 'projects'>

function deviceOf(env: AppEnv['Bindings'] | undefined) {
  return env?.device?.id ?? 'host'
}

export function mountAssetsRelayRoutes(app: Hono<AppEnv>, grantee: Grantee | null) {
  const failure = (name: string, error: unknown) => {
    if (error instanceof RemoteError && (error.code === 'offline' || error.code === 'timeout'))
      return { status: 200 as const, body: { error: say().uploadOffline(name), code: error.code, unreachable: true } }
    if (error instanceof RemoteError)
      return { status: 200 as const, body: { error: error.message, code: error.code, refused: true } }
    throw error
  }

  app.get('/remote/projects/:rid/upload-route', async (c) => {
    const key = grantee ? parseRemoteProjectId(c.req.param('rid')) : null
    const project = key && grantee?.projects().find((p) => p.peerId === key.peerId && p.projectId === key.projectId)
    if (!grantee || !key || !project) return c.json({ error: say().projectNotGranted }, 404)
    const relay: RemoteUploadRoute = { machine: project.peerName, generation: project.generation, direct: null }
    const direct = grantee.direct(key.peerId)
    const page = pageApiOf(c.req.header(PAGE_API_HEADER)).get('console')
    if (page !== String(CONSOLE_API_VERSION) || c.env?.onHost === true || !direct?.origins.length) return c.json(relay)
    try {
      const ticket = (await grantee.call(key.peerId, key.projectId, 'assets.ticket', {
        device: deviceOf(c.env),
      })) as { token?: unknown }
      if (typeof ticket?.token !== 'string') return c.json(relay)
      return c.json({
        ...relay,
        direct: {
          bases: direct.origins.map((origin) => `${origin}/api/remote/direct/${ticket.token}/`),
          fingerprint: direct.fingerprint,
        },
      } satisfies RemoteUploadRoute)
    } catch {
      return c.json(relay)
    }
  })

  app.all('/remote/projects/:rid/assets/*', async (c) => {
    const key = grantee ? parseRemoteProjectId(c.req.param('rid')) : null
    const match = PREFIX.exec(c.req.path)
    const path = match?.[2] ?? ''
    const method = c.req.method
    const route = relayRoute(method, path)
    const project = key && grantee?.projects().find((p) => p.peerId === key.peerId && p.projectId === key.projectId)
    if (!grantee || !key || !project || !route) return c.json({ error: say().unknownOp }, 404)
    const query = new URL(c.req.url).search.slice(1)
    const device = deviceOf(c.env)
    const check = () => {
      const current = grantee.projects().find((p) => p.peerId === key.peerId && p.projectId === key.projectId)
      if (!current || current.generation !== project.generation)
        throw new RemoteError('stale-generation', say().staleGeneration)
      if (current.status === 'offline') throw new RemoteError('offline', say().offline(current.peerName))
      if (current.status === 'expired') throw new RemoteError('expired', say().expired(current.peerName))
      if (current.status !== 'online') throw new RemoteError('revoked', say().revoked(current.peerName))
      if (!current.scopes.includes('edit')) throw new RemoteError('scope', say().scopeMissing(say().scopeNames.edit))
    }
    const send = (args: Record<string, unknown>, timeoutMs?: number) => {
      check()
      return grantee.call(
        key.peerId,
        key.projectId,
        'assets.upload',
        { method, path, device, ...args },
        null,
        timeoutMs,
      ) as Promise<RelayReply>
    }
    try {
      checkBrowserUploadGrant(route, c.req.header(UPLOAD_GRANT_HEADER), project.generation)
      check()
      if (route !== 'patch') {
        const json = method === 'GET' || method === 'DELETE' ? undefined : await c.req.json().catch(() => undefined)
        checkUploadGrant(route, json, project.generation)
        const reply = await send({ query, json })
        return c.json(reply.body as object, reply.status as 200)
      }
      const start = Number(c.req.header(UPLOAD_OFFSET_HEADER))
      const sender = c.req.header(UPLOAD_SENDER_HEADER) ?? null
      const bytes = Buffer.from(await c.req.arrayBuffer())
      let offset = start
      let reply: RelayReply | null = null
      for (let at = 0; at < bytes.length || reply === null; at += RELAY_PIECE_BYTES) {
        if (reply && c.req.raw.signal.aborted) break
        const piece = bytes.subarray(at, at + RELAY_PIECE_BYTES)
        reply = await send({ offset, sender, data: piece.toString('base64') }, RELAY_PIECE_TIMEOUT_MS)
        const body = reply.body as { ok?: boolean; session?: { offset?: number; state?: string } | null }
        if (reply.status !== 200 || !body?.ok || body.session?.state === 'done') break
        const next = Number(body.session?.offset)
        if (next !== offset + piece.length) break
        offset = next
        if (at + RELAY_PIECE_BYTES >= bytes.length) break
      }
      return c.json((reply as RelayReply).body as object, (reply as RelayReply).status as 200)
    } catch (error) {
      const answer = failure(project.peerName, error)
      return c.json(answer.body, answer.status)
    }
  })
}
