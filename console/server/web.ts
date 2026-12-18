import { createHash } from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { join } from 'node:path'
import { copyOf } from '@dfs/contracts'
import { BUILD_META, PLUGIN_API_META } from '../shared/build.ts'
import { webCopy } from './copy/web.ts'
import { watchDevelopmentUi } from './dev-version.ts'
import type { WebHandler } from './http-server.ts'

export interface ConsoleWeb extends WebHandler {
  build: () => string | null
  close: () => Promise<void>
}

const TYPES: Record<string, string> = {
  js: 'text/javascript; charset=utf-8',
  mjs: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
  json: 'application/json; charset=utf-8',
  map: 'application/json; charset=utf-8',
  svg: 'image/svg+xml',
  png: 'image/png',
  webp: 'image/webp',
  ico: 'image/x-icon',
  woff2: 'font/woff2',
  woff: 'font/woff',
  txt: 'text/plain; charset=utf-8',
}

const FILE_NAME = /^[\w.-]+$/
const INDEX = 'index.html'
const ASSET_CACHE = 'public, max-age=31536000, immutable'

export const MISSING_BUILD_WARNING = (): string => copyOf(webCopy).devMode

export function hasBuiltWeb(distDir: string) {
  return existsSync(join(distDir, INDEX))
}

export function buildIdOf(html: string) {
  return createHash('sha256').update(html).digest('hex').slice(0, 16)
}

export function withBuildMeta(html: string, build: string, pluginApi = '') {
  const api = pluginApi ? `<meta name="${PLUGIN_API_META}" content="${pluginApi}">` : ''
  return html.replace('<head>', () => `<head><meta name="${BUILD_META}" content="${build}">${api}`)
}

function typeOf(file: string) {
  const ext = file.slice(file.lastIndexOf('.') + 1)
  return Object.hasOwn(TYPES, ext) ? TYPES[ext] : 'application/octet-stream'
}

function wantsPage(req: IncomingMessage) {
  const dest = req.headers['sec-fetch-dest']
  if (dest) return dest === 'document' || dest === 'iframe'
  return (req.headers.accept ?? '').includes('text/html')
}

function pathnameOf(req: IncomingMessage) {
  try {
    return decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname)
  } catch {
    return null
  }
}

function fileOf(pathname: string) {
  const parts = pathname.split('/').slice(1)
  if (parts.length === 1 && FILE_NAME.test(parts[0]) && parts[0] !== INDEX && !parts[0].startsWith('.')) {
    return { path: parts[0], hashed: false }
  }
  if (parts.length === 2 && parts[0] === 'assets' && FILE_NAME.test(parts[1]) && !parts[1].startsWith('.')) {
    return { path: `assets/${parts[1]}`, hashed: true }
  }
  return null
}

function sendText(res: ServerResponse, status: number, body: string) {
  res.writeHead(status, {
    'content-type': 'text/plain; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(body),
  })
  res.end(body)
}

export function builtWeb(distDir: string, pluginApi = ''): ConsoleWeb {
  let index: { mtimeMs: number; html: string; build: string } | null = null

  const readIndex = () => {
    const { mtimeMs } = statSync(join(distDir, INDEX))
    if (index?.mtimeMs !== mtimeMs) {
      const raw = readFileSync(join(distDir, INDEX), 'utf8')
      const build = buildIdOf(raw)
      index = { mtimeMs, build, html: withBuildMeta(raw, build, pluginApi) }
    }
    return index
  }

  const servePage = (req: IncomingMessage, res: ServerResponse) => {
    let html: string
    try {
      html = readIndex().html
    } catch {
      return sendText(res, 503, MISSING_BUILD_WARNING())
    }
    res.writeHead(200, {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'content-length': Buffer.byteLength(html),
      'x-content-type-options': 'nosniff',
    })
    res.end(req.method === 'HEAD' ? undefined : html)
  }

  const serveFile = async (req: IncomingMessage, res: ServerResponse, file: { path: string; hashed: boolean }) => {
    let bytes: Buffer
    try {
      bytes = await readFile(join(distDir, file.path))
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (code !== 'ENOENT' && code !== 'EISDIR') throw error
      if (!file.hashed && wantsPage(req)) return servePage(req, res)
      return sendText(res, 404, copyOf(webCopy).notFound)
    }
    res.writeHead(200, {
      'content-type': typeOf(file.path),
      'cache-control': file.hashed ? ASSET_CACHE : 'no-cache',
      'content-length': bytes.length,
      'x-content-type-options': 'nosniff',
    })
    res.end(req.method === 'HEAD' ? undefined : bytes)
  }

  return {
    handle: (req, res) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405, { allow: 'GET, HEAD' })
        return res.end()
      }
      const pathname = pathnameOf(req)
      const file = pathname === null ? null : fileOf(pathname)
      if (file) {
        serveFile(req, res, file).catch(() => {
          if (!res.headersSent) sendText(res, 500, copyOf(webCopy).readFailed)
          else res.destroy()
        })
        return
      }
      if (pathname !== null && !pathname.startsWith('/assets/') && wantsPage(req)) return servePage(req, res)
      sendText(res, 404, copyOf(webCopy).notFound)
    },
    upgrade: (_req, socket) => socket.destroy(),
    close: async () => {},
    build: () => {
      try {
        return readIndex().build
      } catch {
        return null
      }
    },
  }
}

export async function viteWeb(configFile: string, isolated?: { repo: string; cache: string }): Promise<ConsoleWeb> {
  const { createServer: createViteServer } = await import('vite')
  const hmrGate = createServer()
  const vite = await createViteServer({
    configFile,
    cacheDir: isolated?.cache,
    appType: 'spa',
    server: { middlewareMode: true, ws: { server: hmrGate }, allowedHosts: true },
  })
  if (isolated) watchDevelopmentUi(vite.watcher, isolated.repo)
  return {
    handle: (req, res) => vite.middlewares(req, res),
    upgrade: (req, socket, head) => hmrGate.emit('upgrade', req, socket, head),
    build: () => null,
    close: () => vite.close(),
  }
}
