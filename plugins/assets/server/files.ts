import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { pipeline } from 'node:stream/promises'
import { copyOf } from '@dfs/contracts'
import { filesCopy } from './copy/files.ts'
import type { OpenFile } from './open-file.ts'

export type RangeResult = { kind: 'full' } | { kind: 'partial'; start: number; end: number } | { kind: 'unsatisfiable' }

export const OPEN_RANGE_CHUNK_BYTES = 2 * 1024 * 1024

export function parseRange(
  header: string | undefined,
  size: number,
  openRangeChunk = Number.POSITIVE_INFINITY,
): RangeResult {
  if (!header) return { kind: 'full' }
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim())
  if (!match) return { kind: 'full' }
  const [, first, last] = match
  if (first === '' && last === '') return { kind: 'full' }
  if (first === '') {
    const suffix = Number(last)
    if (suffix === 0 || size === 0) return { kind: 'unsatisfiable' }
    return { kind: 'partial', start: Math.max(0, size - suffix), end: size - 1 }
  }
  const start = Number(first)
  const end = last === '' ? Math.min(size - 1, start + openRangeChunk - 1) : Math.min(Number(last), size - 1)
  if (start >= size || start > end) return { kind: 'unsatisfiable' }
  return { kind: 'partial', start, end }
}

export function contentDisposition(kind: 'inline' | 'attachment', name: string) {
  const ascii = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_')
  const encoded = encodeURIComponent(name).replace(/['()*]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`)
  return `${kind}; filename="${ascii}"; filename*=UTF-8''${encoded}`
}

export interface SendOptions {
  opened?: OpenFile
  mimeType: string
  etag: string
  downloadName?: string
  signal?: AbortSignal
  immutable?: boolean
}

function sendText(res: ServerResponse, status: number, text: string) {
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' })
  res.end(text)
}

export async function sendFile(req: IncomingMessage, res: ServerResponse, file: string, options: SendOptions) {
  const info = options.opened
    ? { size: Number(options.opened.opened.size), isFile: () => true }
    : await stat(file).catch(() => null)
  if (!info?.isFile()) return sendText(res, 404, copyOf(filesCopy).missing)
  const etag = `"${options.etag}"`
  const base: Record<string, string | number> = {
    'Content-Type': options.mimeType,
    'Accept-Ranges': 'bytes',
    ETag: etag,
    'Cache-Control': options.immutable ? 'private, max-age=31536000, immutable' : 'private, no-cache',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': 'sandbox',
  }
  if (options.downloadName) base['Content-Disposition'] = contentDisposition('attachment', options.downloadName)
  if (req.headers['if-none-match'] === etag) {
    res.writeHead(304, base)
    res.end()
    return
  }
  const ifRange = req.headers['if-range']
  const rangeHeader = ifRange && ifRange !== etag ? undefined : req.headers.range
  const range = parseRange(rangeHeader, info.size, options.downloadName ? undefined : OPEN_RANGE_CHUNK_BYTES)
  if (range.kind === 'unsatisfiable') {
    res.writeHead(416, { ...base, 'Content-Range': `bytes */${info.size}` })
    res.end()
    return
  }
  const start = range.kind === 'partial' ? range.start : 0
  const end = range.kind === 'partial' ? range.end : info.size - 1
  if (range.kind === 'partial') {
    res.writeHead(206, {
      ...base,
      'Content-Range': `bytes ${start}-${end}/${info.size}`,
      'Content-Length': end - start + 1,
    })
  } else {
    res.writeHead(200, { ...base, 'Content-Length': info.size })
  }
  if (req.method === 'HEAD' || info.size === 0) {
    res.end()
    return
  }
  try {
    await pipeline(options.opened?.stream(start, end) ?? createReadStream(file, { start, end }), res, {
      signal: options.signal,
    })
  } catch {
    res.destroy()
  }
}
