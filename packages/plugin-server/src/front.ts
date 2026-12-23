import type { IncomingMessage, RequestListener, Server, ServerResponse } from 'node:http'
import type { WriteGuard } from '@dfs/contracts/write-guard'
import { type AuthConfig, checkRequest, gateRequestOf } from './auth.ts'
import type { serveDevPages } from './dev-pages.ts'
import { type EventSockets, routeUpgrade } from './event-socket.ts'
import { isUnder, stripBase } from './routing.ts'

const MCP_PATH = 'mcp'

export interface PluginFront {
  auth: AuthConfig
  base: string
  writes: Pick<WriteGuard, 'handle'>
  events: Pick<EventSockets<unknown>, 'upgrade'>
  api: RequestListener
  mcp: RequestListener | null
  toolsRefused: () => string
  page: RequestListener
  devPages: Pick<ReturnType<typeof serveDevPages>, 'handle' | 'upgrade'> | null
}

function sendText(res: ServerResponse, status: number, text: string) {
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' })
  res.end(text)
}

export function servePluginFront(server: Server, front: PluginFront) {
  const { auth, base, writes, events, api, mcp, toolsRefused, page, devPages } = front

  server.on('request', (req: IncomingMessage, res: ServerResponse) => {
    const decision = checkRequest(gateRequestOf(req), auth)
    if (decision.kind === 'deny') return sendText(res, decision.status, decision.message)
    if (decision.kind === 'redirect') {
      res.writeHead(302, { Location: decision.location, 'Set-Cookie': decision.setCookie, 'Cache-Control': 'no-store' })
      res.end()
      return
    }
    const inner = stripBase(req.url ?? '/', base)
    if (inner === null) return devPages ? devPages.handle(req, res) : sendText(res, 404, 'not found')
    if (isUnder(inner, 'api')) {
      req.url = inner
      writes.handle(req, res, () => api(req, res))
      return
    }
    if (isUnder(inner, MCP_PATH)) {
      if (!mcp) return sendText(res, 404, toolsRefused())
      req.url = inner
      mcp(req, res)
      return
    }
    if (devPages) devPages.handle(req, res)
    else page(req, res)
  })

  server.on('upgrade', (req, socket, head) =>
    routeUpgrade(req, socket, head, {
      auth,
      base,
      events,
      hmr: (hmrReq, hmrSocket, hmrHead) => {
        if (devPages) devPages.upgrade(hmrReq, hmrSocket, hmrHead)
        else hmrSocket.destroy()
      },
    }),
  )
}
