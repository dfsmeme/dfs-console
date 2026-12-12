import type { IncomingMessage, ServerResponse } from 'node:http'
import { copyOf } from '@dfs/contracts'
import { isRemoteRequest } from '@dfs/plugin-server/routing'
import { compressionServeCopy } from '../copy/compression/serve.ts'
import { sendFile } from '../static.ts'
import type { Choice, ChooseOptions } from './manager.ts'

export const COMPRESSED_HEADER = 'X-Editor-Compressed'
export const NOT_READY = (): string => copyOf(compressionServeCopy).notReady
export const RETRY_AFTER_SECONDS = 10

export interface Chooser {
  choose(rel: string, options: ChooseOptions): Promise<Choice>
}

export function requestVersion(query: string) {
  const version = Number(new URLSearchParams(query).get('v') ?? 0)
  return Number.isFinite(version) ? version : 0
}

export interface PublicSource {
  rel: string
  file: string
}

export async function sendPublicFile(
  req: IncomingMessage,
  res: ServerResponse,
  source: PublicSource,
  options: { original: boolean; compression: Chooser | null; version: number; headers?: Record<string, string> },
) {
  const headers = options.headers ?? {}
  if (options.original || !options.compression) return sendFile(req, res, source.file, { headers })
  const gone = new AbortController()
  res.on('close', () => gone.abort())
  const choice = await options.compression.choose(source.rel, {
    remote: isRemoteRequest(req.headers),
    version: options.version,
    signal: gone.signal,
  })
  if (choice.kind === 'compressed') {
    return sendFile(req, res, choice.file, { etagPrefix: 'c', headers: { ...headers, [COMPRESSED_HEADER]: '1' } })
  }
  if (choice.kind === 'original') {
    return sendFile(req, res, source.file, {
      headers: choice.pending ? { ...headers, [COMPRESSED_HEADER]: 'pending' } : headers,
    })
  }
  if (res.destroyed || res.headersSent) return
  res.writeHead(503, {
    ...headers,
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store',
    'Retry-After': String(RETRY_AFTER_SECONDS),
    [COMPRESSED_HEADER]: 'pending',
  })
  res.end(NOT_READY())
}
