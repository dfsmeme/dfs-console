import { createHash } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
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

export async function serveServiceWorker(
  req: IncomingMessage,
  res: ServerResponse,
  scope: string,
  read: () => Promise<string | null>,
) {
  const refuse = (status: number, text: string) => {
    res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' })
    res.end(text)
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') return refuse(405, 'method not allowed')
  const code = await read()
  if (code === null) return refuse(404, 'not found')
  const etag = `"${createHash('sha256').update(code).digest('base64url').slice(0, 22)}"`
  const headers = {
    'Content-Type': 'text/javascript; charset=utf-8',
    'Cache-Control': 'no-cache',
    'Service-Worker-Allowed': scope,
    ETag: etag,
  }
  if (req.headers['if-none-match'] === etag) {
    res.writeHead(304, headers)
    res.end()
    return
  }
  res.writeHead(200, { ...headers, 'Content-Length': Buffer.byteLength(code) })
  res.end(req.method === 'HEAD' ? undefined : code)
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
