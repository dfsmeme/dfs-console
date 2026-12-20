import { readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { createRequire } from 'node:module'
import path from 'node:path'
import { copyOf, type EngineProject, engineProjectSlug, HYPERFRAMES_ENTRY } from '@dfs/contracts'
import { splitUrl } from '@dfs/plugin-server/routing'
import type { HyperframesInfo } from '../shared/api.ts'
import { kindOf } from './compression/kinds.ts'
import { hyperframesCopy } from './copy/hyperframes.ts'
import type { FrameMedia } from './frame-media.ts'
import { checkHyperframes } from './hyperframes-check.ts'
import {
  FRAME_ASSETS,
  framePolicy,
  frameSource,
  GUARD_FILE,
  GUARD_SCRIPT,
  preparePage,
  RUNTIME_FILE,
} from './hyperframes-page.ts'
import { projectId } from './project.ts'
import { SANDBOX_PATH, type SandboxPasses } from './sandbox.ts'
import { contentType, decodeSegments, sendFile, statPublicFile } from './static.ts'

const PINNED = /(?<![\w@/.-])hyperframes@(\d+\.\d+\.\d+[\w.+-]*)/g
const EXACT = /^[\^~]?(\d+\.\d+\.\d+[\w.+-]*)$/
const require = createRequire(import.meta.url)
const RUNTIME_SCRIPT = require.resolve('@hyperframes/core/runtime')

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

export function pinnedVersions(packageText: string | null): string[] {
  let pkg: Record<string, unknown>
  try {
    pkg = JSON.parse(packageText ?? '{}') as Record<string, unknown>
    if (!pkg || typeof pkg !== 'object') return []
  } catch {
    return []
  }
  const versions = new Set<string>()
  for (const field of ['dependencies', 'devDependencies']) {
    for (const [name, range] of Object.entries((pkg[field] ?? {}) as Record<string, unknown>)) {
      if (name !== 'hyperframes' && !name.startsWith('@hyperframes/')) continue
      const exact = typeof range === 'string' ? EXACT.exec(range) : null
      if (exact?.[1]) versions.add(exact[1])
    }
  }
  for (const script of Object.values((pkg.scripts ?? {}) as Record<string, unknown>)) {
    if (typeof script !== 'string') continue
    for (const match of script.matchAll(PINNED)) if (match[1]) versions.add(match[1])
  }
  return [...versions].sort()
}

export function bundledVersion() {
  for (let dir = path.dirname(RUNTIME_SCRIPT); dir !== path.dirname(dir); dir = path.dirname(dir)) {
    try {
      const pkg = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8')) as {
        name?: string
        version?: string
      }
      if (pkg.name === '@hyperframes/core') return pkg.version ?? '?'
    } catch {}
  }
  return '?'
}

export async function hyperframesInfo(repoDir: string, project: EngineProject): Promise<HyperframesInfo> {
  const dir = path.join(repoDir, project.dir)
  const packageText = await readFile(path.join(dir, 'package.json'), 'utf8').catch(() => null)
  return {
    id: projectId(`${repoDir}${path.sep}${project.engine}:${project.dir}`),
    name: path.basename(repoDir),
    dir: project.dir,
    repoDir,
    versions: { project: pinnedVersions(packageText), editor: bundledVersion() },
    issues: await checkHyperframes(dir),
  }
}

export interface SandboxOptions {
  base: string
  repoDir: string
  passes: SandboxPasses
  find: (slug: string) => EngineProject | null
  media?: (slug: string) => FrameMedia | null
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
  if (file === RUNTIME_FILE) return sendFile(req, res, RUNTIME_SCRIPT, { headers })
  if (segments[0] === FRAME_ASSETS) return refuse(res, 404, 'not found')
  const found = await statPublicFile(path.join(variant?.root ?? options.repoDir, project.dir), rest.join('/'))
  if (!found.ok) return refuse(res, 404, 'not found')
  if (file === HYPERFRAMES_ENTRY) {
    const html = await readFile(found.source.file, 'utf8').catch(() => null)
    return html === null ? refuse(res, 404, 'not found') : sendBody(req, res, preparePage(html, assetBase), headers)
  }
  const media = variant ? null : options.media?.(slug)
  if (!media) return sendFile(req, res, found.source.file, { headers })
  return media.serve(req, res, rest.join('/'), query, kindOf(file) ? shared : headers)
}
