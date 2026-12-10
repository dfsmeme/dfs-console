import { createReadStream } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { copyOf, HOST_CLIMBS_PATH, type HostClimbsResponse } from '@dfs/contracts'
import { climbHostRoutesCopy } from '../copy/climbs/host-routes.ts'
import type { PluginCaller } from '../plugins/host.ts'
import type { Climbs } from './climbs.ts'

const CHECKOUT_PATH = /^\/host\/climbs\/(climb_[A-Za-z0-9-]+)\/rounds\/(\d+)\/checkout$/
const MEDIA_PATH = /^\/host\/climbs\/media\/([a-f0-9]{64})$/

export type HostClimbSource = Pick<Climbs, 'host' | 'checkout' | 'store' | 'targets'>

function sendJson(res: ServerResponse, status: number, body: unknown) {
  const text = JSON.stringify(body)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(text),
  })
  res.end(text)
}

export function isHostClimbPath(pathname: string) {
  return pathname === HOST_CLIMBS_PATH || pathname.startsWith(`${HOST_CLIMBS_PATH}/`)
}

function targetsOf(climbs: HostClimbSource, caller: PluginCaller) {
  return new Set(
    climbs
      .targets()
      .filter((target) => target.plugin === caller.pluginId)
      .map((target) => target.declaration.target),
  )
}

function ownClimb(climbs: HostClimbSource, caller: PluginCaller, id: string) {
  const climb = climbs.store.get(id)
  if (!climb || climb.projectId !== caller.projectId || !targetsOf(climbs, caller).has(climb.target)) return null
  return climb
}

async function route(
  climbs: HostClimbSource,
  caller: PluginCaller,
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
  mediaPath: (image: { hash: string; mimeType: string }) => string | null,
) {
  if (caller.projectId === null) return sendJson(res, 400, { error: copyOf(climbHostRoutesCopy).projectOnly })
  const projectId = caller.projectId
  if (pathname === HOST_CLIMBS_PATH) {
    if (req.method !== 'GET') return sendJson(res, 405, { error: 'GET only' })
    const targets = targetsOf(climbs, caller)
    const body: HostClimbsResponse = {
      climbs: (await climbs.host(projectId)).filter((climb) => targets.has(climb.target)),
    }
    return sendJson(res, 200, body)
  }
  const checkout = CHECKOUT_PATH.exec(pathname)
  if (checkout) {
    if (req.method !== 'POST') return sendJson(res, 405, { error: 'POST only' })
    const climb = ownClimb(climbs, caller, checkout[1] as string)
    if (!climb) return sendJson(res, 404, { error: copyOf(climbHostRoutesCopy).notFound })
    try {
      return sendJson(res, 200, await climbs.checkout(climb.id, Number(checkout[2])))
    } catch (error) {
      return sendJson(res, 409, { error: (error as Error).message })
    }
  }
  const media = MEDIA_PATH.exec(pathname)
  if (media) {
    if (req.method !== 'GET') return sendJson(res, 405, { error: 'GET only' })
    const hash = media[1] as string
    const targets = targetsOf(climbs, caller)
    const frame = climbs.store
      .list(projectId)
      .filter((climb) => targets.has(climb.target))
      .flatMap((climb) => climbs.store.rounds(climb.id))
      .flatMap((round) => round.frames)
      .find((each) => each.hash === hash)
    const file = frame ? mediaPath(frame) : null
    if (!frame || !file) return sendJson(res, 404, { error: copyOf(climbHostRoutesCopy).noImage })
    res.writeHead(200, {
      'content-type': frame.mimeType,
      'cache-control': 'private, max-age=31536000, immutable',
      'x-content-type-options': 'nosniff',
    })
    createReadStream(file)
      .on('error', () => res.destroy())
      .pipe(res)
    return
  }
  sendJson(res, 404, { error: 'No such endpoint' })
}

export function handleHostClimbs(
  climbs: HostClimbSource,
  caller: PluginCaller,
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
  mediaPath: (image: { hash: string; mimeType: string }) => string | null,
) {
  route(climbs, caller, req, res, pathname, mediaPath).catch((error: Error) => {
    if (!res.headersSent) sendJson(res, 500, { error: error.message })
    else res.destroy()
  })
}
