import { createHash } from 'node:crypto'
import { stat } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import path from 'node:path'
import { build, type Rollup } from 'vite'
import {
  LOCAL_CACHE_CHECK_LIMIT,
  type LocalCacheCheckRequest,
  type LocalCacheCheckResponse,
  staticRel,
} from '../shared/local-cache.ts'
import { decodeSegments } from './static.ts'

const PROBE_CONCURRENCY = 8
const PROBE_TIMEOUT_MS = 10_000
const MAX_PATH_LENGTH = 2048

interface BuiltScript {
  code: string
  etag: string
  inputs: Map<string, number>
}

async function mtimeOf(file: string) {
  return (await stat(file).catch(() => null))?.mtimeMs ?? -1
}

export async function bundleServiceWorker(entry: string, root: string): Promise<BuiltScript> {
  const output = await build({
    configFile: false,
    root,
    logLevel: 'silent',
    publicDir: false,
    build: {
      write: false,
      minify: true,
      target: 'es2022',
      copyPublicDir: false,
      rollupOptions: { input: entry, output: { format: 'iife', entryFileNames: 'sw.js' } },
    },
  })
  const results = (Array.isArray(output) ? output : [output]) as Rollup.RollupOutput[]
  const chunk = results.flatMap((result) => result.output).find((item) => item.type === 'chunk')
  if (chunk?.type !== 'chunk') throw new Error("Service Worker wasn't built")
  const sources = chunk.moduleIds.filter(
    (id) => path.isAbsolute(id) && !id.includes(`${path.sep}node_modules${path.sep}`),
  )
  const inputs = new Map<string, number>()
  for (const file of sources) inputs.set(file, await mtimeOf(file))
  const etag = `"${createHash('sha256').update(chunk.code).digest('base64url').slice(0, 22)}"`
  return { code: chunk.code, etag, inputs }
}

export class ServiceWorkerScript {
  private built: Promise<BuiltScript> | null = null
  private readonly entry: string
  private readonly root: string

  constructor(entry: string, root: string) {
    this.entry = entry
    this.root = root
  }

  async script() {
    if (this.built) {
      const current = await this.built.catch(() => null)
      if (current && (await this.unchanged(current))) return current
    }
    this.built = bundleServiceWorker(this.entry, this.root)
    return this.built
  }

  async serve(req: IncomingMessage, res: ServerResponse, scope: string) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' })
      res.end('method not allowed')
      return
    }
    const script = await this.script()
    const headers = {
      'Content-Type': 'text/javascript; charset=utf-8',
      'Cache-Control': 'no-cache',
      'Service-Worker-Allowed': scope,
      ETag: script.etag,
    }
    if (req.headers['if-none-match'] === script.etag) {
      res.writeHead(304, headers)
      res.end()
      return
    }
    res.writeHead(200, { ...headers, 'Content-Length': Buffer.byteLength(script.code) })
    res.end(req.method === 'HEAD' ? undefined : script.code)
  }

  private async unchanged(script: BuiltScript) {
    for (const [file, mtime] of script.inputs) {
      if ((await mtimeOf(file)) !== mtime) return false
    }
    return true
  }
}

export type StaticProbe = (path: string) => Promise<string | null>

export function loopbackStaticProbe(
  origin: string,
  base: string,
  headers: Record<string, string>,
  version: () => number,
): StaticProbe {
  return async (publicPath) => {
    const response = await fetch(`${origin}${base}${staticRel(publicPath)}?v=${version()}`, {
      method: 'HEAD',
      headers,
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    }).catch(() => null)
    return response?.ok ? response.headers.get('ETag') : null
  }
}

export function parseCheckRequest(body: unknown): LocalCacheCheckRequest | null {
  const paths = (body as Partial<LocalCacheCheckRequest> | null)?.paths
  if (!Array.isArray(paths) || paths.length > LOCAL_CACHE_CHECK_LIMIT) return null
  const valid = paths.every(
    (entry) =>
      typeof entry === 'string' && entry.length <= MAX_PATH_LENGTH && !/[?#]/.test(entry) && decodeSegments(entry),
  )
  return valid ? { paths: [...new Set(paths as string[])] } : null
}

export async function checkStaticVersions(
  paths: readonly string[],
  probe: StaticProbe,
): Promise<LocalCacheCheckResponse> {
  const etags: Record<string, string | null> = {}
  let next = 0
  const worker = async () => {
    while (next < paths.length) {
      const entry = paths[next++] as string
      etags[entry] = await probe(entry)
    }
  }
  await Promise.all(Array.from({ length: Math.min(PROBE_CONCURRENCY, paths.length) }, worker))
  return { etags }
}
