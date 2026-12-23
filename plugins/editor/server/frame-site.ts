import { readFile } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import path from 'node:path'
import { copyOf, type EngineProject, engineProjectSlug, WEB_ENTRY } from '@dfs/contracts'
import { splitUrl } from '@dfs/plugin-server/routing'
import { kindOf } from './compression/kinds.ts'
import { hyperframesCopy } from './copy/hyperframes.ts'
import { loadEdit } from './edit/store.ts'
import type { FrameMedia } from './frame-media.ts'
import {
  FRAME_ASSETS,
  framePolicy,
  frameSource,
  GUARD_FILE,
  GUARD_SCRIPT,
  preparePage,
  RUNTIME_FILE,
} from './frame-page.ts'
import { hyperframesRuntime } from './hyperframes-runtime.ts'
import { SANDBOX_PATH, type SandboxPasses } from './sandbox.ts'
import { contentType, decodeSegments, sendFile, statPublicFile } from './static.ts'
import { webDriverScript } from './web/driver.ts'

const WEB_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
}

export function frameContentType(file: string) {
  return WEB_TYPES[path.extname(file).toLowerCase()] ?? contentType(file)
}

export interface SandboxOptions {
  base: string
  repoDir: string
  passes: SandboxPasses
  find: (slug: string) => EngineProject | null
  media?: (slug: string) => FrameMedia | null
  modules?: string
  fps?: number | null
  variant?: (slug: string) => { root: string; project: EngineProject } | null
}

export function sandboxSlugBase(base: string, grant: string, pass: string, slug: string) {
  return `${base}${SANDBOX_PATH}/${grant}/${pass}/${slug}/`
}

export function sandboxBase(base: string, grant: string, pass: string, dir: string) {
  return sandboxSlugBase(base, grant, pass, engineProjectSlug(dir))
}

const CROSS_ORIGIN = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Accept-Ranges, ETag',
  'Cross-Origin-Resource-Policy': 'cross-origin',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'X-DNS-Prefetch-Control': 'off',
  'Connection-Allowlist': '(response-origin)',
}

function firstHeader(value: string | string[] | undefined) {
  return (Array.isArray(value) ? value[0] : value)?.split(',')[0]?.trim()
}

function refuse(res: ServerResponse, status: number, text: string) {
  res.writeHead(status, { ...CROSS_ORIGIN, 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' })
  res.end(text)
}

function sendBody(req: IncomingMessage, res: ServerResponse, body: string, headers: Record<string, string>) {
  res.writeHead(200, { ...headers, 'Cache-Control': 'no-cache', 'Content-Length': Buffer.byteLength(body) })
  res.end(req.method === 'HEAD' ? undefined : body)
}

export async function serveSandbox(req: IncomingMessage, res: ServerResponse, inner: string, options: SandboxOptions) {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, { ...CROSS_ORIGIN, 'Access-Control-Allow-Headers': 'Range', 'Access-Control-Max-Age': '600' })
    res.end()
    return
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') return refuse(res, 405, 'method not allowed')
  const { pathname, query } = splitUrl(inner)
  const [grant = '', pass = '', slug = '', ...rest] = pathname.slice(SANDBOX_PATH.length + 2).split('/')
  if (!options.passes.valid(pass, grant)) return refuse(res, 403, copyOf(hyperframesCopy).expired)
  const variant = options.variant?.(slug) ?? null
  const project = variant ? variant.project : options.find(slug)
  const segments = decodeSegments(rest.join('/'))
  if (!project || !segments || segments.some((segment) => segment.startsWith('.'))) return refuse(res, 404, 'not found')
  const assetBase = sandboxSlugBase(options.base, grant, pass, slug)
  const host = firstHeader(req.headers['x-forwarded-host']) ?? req.headers.host
  const policy = framePolicy(frameSource(host, firstHeader(req.headers['x-forwarded-proto']), assetBase))
  const file = segments.join('/')
  const shared = { ...CROSS_ORIGIN, 'Content-Security-Policy': policy }
  const headers = { ...shared, 'Content-Type': frameContentType(file) }
  if (file === GUARD_FILE) return sendBody(req, res, GUARD_SCRIPT, headers)
  if (file === RUNTIME_FILE) {
    if (project.engine === 'web') return sendBody(req, res, webDriverScript(), headers)
    return sendFile(req, res, hyperframesRuntime(), { headers })
  }
  if (segments[0] === FRAME_ASSETS) return refuse(res, 404, 'not found')
  const modules = segments[0] === 'node_modules' ? options.modules : undefined
  const root = modules ?? path.join(variant?.root ?? options.repoDir, project.dir)
  const found = await statPublicFile(root, rest.join('/'))
  if (!found.ok) return refuse(res, 404, 'not found')
  if (file === WEB_ENTRY) {
    const html = await readFile(found.source.file, 'utf8').catch(() => null)
    if (html === null) return refuse(res, 404, 'not found')
    const edit = project.engine === 'web' ? await loadEdit(root) : null
    const doc = edit?.ok ? edit.doc : null
    return sendBody(req, res, preparePage(html, assetBase, project.engine, options.fps, doc), headers)
  }
  const media = variant ? null : options.media?.(slug)
  if (!media) return sendFile(req, res, found.source.file, { headers })
  return media.serve(req, res, rest.join('/'), query, kindOf(file) ? shared : headers)
}
