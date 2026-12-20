import { type IncomingMessage, type OutgoingHttpHeaders, request, type ServerResponse } from 'node:http'
import type { Duplex, Readable } from 'node:stream'
import {
  copyOf,
  PLUGIN_CALLER_HEADER,
  PLUGIN_DEVICE_HEADER,
  PLUGIN_PROJECT_HEADER,
  PLUGIN_TOKEN_HEADER,
  PROJECT_DELETE_HEADER,
  REMOTE_ADOPTION_HEADER,
  SANDBOX_GRANT_HEADER,
  TOOL_WRITES_HEADER,
  TURN_ID_HEADER,
  TURN_THREAD_HEADER,
} from '@dfs/contracts'
import { forwardedProto, isSessionCookie, SESSION_COOKIE, withoutCookie } from '../cookies.ts'
import { proxyCopy } from '../copy/plugins/proxy.ts'
import type { PluginTarget } from './host.ts'

const HOP_BY_HOP = [
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'proxy-connection',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
]

const PLUGIN_PATH = /^\/projects\/([^/]+)\/plugins\/([^/]+)(?:\/|$)/
const GLOBAL_PLUGIN_PATH = /^\/plugins\/([^/]+)(?:\/|$)/
const CONSOLE_ONLY_HEADERS = [
  PLUGIN_TOKEN_HEADER,
  PLUGIN_PROJECT_HEADER,
  PLUGIN_DEVICE_HEADER,
  PLUGIN_CALLER_HEADER,
  SANDBOX_GRANT_HEADER,
  TOOL_WRITES_HEADER,
  TURN_THREAD_HEADER,
  TURN_ID_HEADER,
  PROJECT_DELETE_HEADER,
  REMOTE_ADOPTION_HEADER,
]

export function parsePluginPath(pathname: string): { projectId: string | null; pluginId: string } | undefined {
  try {
    const global = GLOBAL_PLUGIN_PATH.exec(pathname)
    if (global) return { projectId: null, pluginId: decodeURIComponent(global[1]) }
    const match = PLUGIN_PATH.exec(pathname)
    if (!match) return undefined
    return { projectId: decodeURIComponent(match[1]), pluginId: decodeURIComponent(match[2]) }
  } catch {
    return undefined
  }
}

export function isPluginPath(pathname: string) {
  return (
    pathname === '/projects' ||
    pathname.startsWith('/projects/') ||
    pathname === '/plugins' ||
    pathname.startsWith('/plugins/')
  )
}

export interface ProxyOptions {
  path?: string
  dropHeaders?: readonly string[]
  setHeaders?: Record<string, string>
  onResponse?: (response: IncomingMessage) => Readable | undefined
  onCommitSettled?: () => void
  body?: Buffer
  rewrite?: (body: string, contentType: string) => string
}

export function forwardRequestHeaders(
  req: IncomingMessage,
  target: PluginTarget,
  upgrade: boolean,
  dropHeaders: readonly string[] = [],
  setHeaders: Record<string, string> = {},
) {
  const headers: OutgoingHttpHeaders = {}
  for (const [name, value] of Object.entries(req.headers)) {
    if (value === undefined || CONSOLE_ONLY_HEADERS.includes(name) || dropHeaders.includes(name)) continue
    if (!upgrade && HOP_BY_HOP.includes(name)) continue
    headers[name] = value
  }
  const cookie = withoutCookie(req.headers.cookie, SESSION_COOKIE)
  if (cookie && !dropHeaders.includes('cookie')) headers.cookie = cookie
  else delete headers.cookie
  headers['x-forwarded-host'] = req.headers['x-forwarded-host'] ?? req.headers.host ?? ''
  headers['x-forwarded-proto'] = forwardedProto(req.headers)
  headers.host = `127.0.0.1:${target.port}`
  Object.assign(headers, setHeaders)
  headers[PLUGIN_TOKEN_HEADER] = target.token
  return headers
}

function responseHeaders(res: IncomingMessage) {
  const headers: OutgoingHttpHeaders = {}
  for (const [name, value] of Object.entries(res.headers)) {
    if (value === undefined || HOP_BY_HOP.includes(name) || name === TOOL_WRITES_HEADER) continue
    if (name === 'set-cookie') {
      const kept = (value as string[]).filter((cookie) => !isSessionCookie(cookie))
      if (kept.length) headers[name] = kept
      continue
    }
    headers[name] = value
  }
  return headers
}

export function proxyHttp(req: IncomingMessage, res: ServerResponse, target: PluginTarget, options: ProxyOptions = {}) {
  const upstream = request({
    host: '127.0.0.1',
    port: target.port,
    method: req.method,
    path: options.path ?? req.url,
    headers: forwardRequestHeaders(req, target, false, options.dropHeaders, options.setHeaders),
  })
  if (options.onCommitSettled) upstream.once('close', options.onCommitSettled)
  upstream.on('response', (upstreamRes) => {
    if (options.onCommitSettled && res.destroyed) return upstreamRes.resume()
    const rewrite = options.rewrite
    if (rewrite && (upstreamRes.statusCode ?? 0) < 400) return rewritten(upstreamRes, res, rewrite)
    res.writeHead(upstreamRes.statusCode ?? 502, upstreamRes.statusMessage, responseHeaders(upstreamRes))
    const output = options.onResponse?.(upstreamRes) ?? upstreamRes
    output.on('error', () => res.destroy())
    output.pipe(res)
  })
  upstream.on('error', () => {
    if (!res.headersSent) {
      res.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' })
      res.end(copyOf(proxyCopy).noResponse)
    } else {
      res.destroy()
    }
  })
  res.on('close', () => {
    if (options.onCommitSettled && upstream.writableEnded && !res.headersSent) return
    if (!res.writableFinished) upstream.destroy()
  })
  if (options.body) upstream.end(options.body)
  else req.pipe(upstream)
}

function rewritten(
  upstreamRes: IncomingMessage,
  res: ServerResponse,
  rewrite: (body: string, contentType: string) => string,
) {
  const chunks: Buffer[] = []
  upstreamRes.on('data', (chunk: Buffer) => chunks.push(chunk))
  upstreamRes.on('error', () => res.destroy())
  upstreamRes.on('end', () => {
    const contentType = String(upstreamRes.headers['content-type'] ?? '')
    const body = Buffer.from(rewrite(Buffer.concat(chunks).toString('utf8'), contentType), 'utf8')
    const headers = responseHeaders(upstreamRes)
    delete headers['content-encoding']
    headers['content-length'] = body.length
    res.writeHead(upstreamRes.statusCode ?? 502, upstreamRes.statusMessage, headers)
    res.end(body)
  })
}

function rawHeaderBlock(statusLine: string, rawHeaders: string[]) {
  const lines = [statusLine]
  for (let i = 0; i < rawHeaders.length; i += 2) {
    const name = rawHeaders[i]
    if (name.toLowerCase() === 'set-cookie' && isSessionCookie(rawHeaders[i + 1])) continue
    lines.push(`${name}: ${rawHeaders[i + 1]}`)
  }
  return `${lines.join('\r\n')}\r\n\r\n`
}

export function proxyUpgrade(
  req: IncomingMessage,
  socket: Duplex,
  head: Buffer,
  target: PluginTarget,
  setHeaders: Record<string, string> = {},
) {
  if (head.length) socket.unshift(head)
  const upstream = request({
    host: '127.0.0.1',
    port: target.port,
    method: req.method,
    path: req.url,
    headers: forwardRequestHeaders(req, target, true, [], setHeaders),
  })
  upstream.on('upgrade', (upstreamRes, upstreamSocket, upstreamHead) => {
    upstreamSocket.on('error', () => socket.destroy())
    socket.on('error', () => upstreamSocket.destroy())
    upstreamSocket.on('close', () => socket.destroy())
    socket.on('close', () => upstreamSocket.destroy())
    if (upstreamHead.length) upstreamSocket.unshift(upstreamHead)
    socket.write(rawHeaderBlock('HTTP/1.1 101 Switching Protocols', upstreamRes.rawHeaders))
    upstreamSocket.pipe(socket)
    socket.pipe(upstreamSocket)
  })
  upstream.on('response', (upstreamRes) => {
    const chunks: Buffer[] = []
    upstreamRes.on('data', (chunk: Buffer) => chunks.push(chunk))
    upstreamRes.on('end', () => {
      const body = Buffer.concat(chunks)
      const status = `HTTP/1.1 ${upstreamRes.statusCode} ${upstreamRes.statusMessage}`
      socket.write(`${status}\r\nConnection: close\r\nContent-Length: ${body.length}\r\n\r\n`)
      socket.end(body)
    })
  })
  upstream.on('error', () => socket.destroy())
  socket.on('close', () => upstream.destroy())
  upstream.end()
}
