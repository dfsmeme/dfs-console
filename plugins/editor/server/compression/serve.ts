import type { IncomingMessage, ServerResponse } from 'node:http'
import { copyOf } from '@dfs/contracts'
import { isRemoteRequest } from '@dfs/plugin-server/routing'
import { compressionServeCopy } from '../copy/compression/serve.ts'
import { sendFile, sendMissing } from '../static.ts'
import type { Choice, ChooseOptions } from './manager.ts'
import type { VideoPreviews } from './video-previews.ts'

export const COMPRESSED_HEADER = 'X-Editor-Compressed'
export const NOT_READY = (): string => copyOf(compressionServeCopy).notReady
export const RETRY_AFTER_SECONDS = 10

export interface Chooser {
  previews?: VideoPreviews
  choose(rel: string, options: ChooseOptions): Promise<Choice>
}

export function requestVersion(query: string) {
  const raw = new URLSearchParams(query).get('v')
  if (raw?.startsWith('asset-') || raw?.startsWith('editor-')) return raw
  const version = Number(raw ?? 0)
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
  options: {
    original: boolean
    compression: Chooser | null
    version: number | string
    headers?: Record<string, string>
  },
) {
  const headers = options.headers ?? {}
  if (options.original) return sendFile(req, res, source.file, { headers })
  if (typeof options.version === 'string') {
    if (!isRemoteRequest(req.headers)) return sendMissing(res)
    const video = await options.compression?.previews?.resolve(source.rel, source.file, options.version)
    if (!video) return sendMissing(res)
    return sendFile(req, res, video.file, {
      matches: video.matches,
      etagPrefix: video.borrowed ? options.version : 'c',
      headers: video.borrowed
        ? { ...headers, [COMPRESSED_HEADER]: 'borrowed', 'Cache-Control': 'no-store' }
        : { ...headers, [COMPRESSED_HEADER]: '1' },
    })
  }
  if (!options.compression) return sendFile(req, res, source.file, { headers })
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
