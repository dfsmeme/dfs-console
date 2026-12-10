import { createReadStream, createWriteStream, rmSync } from 'node:fs'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { copyOf } from '@dfs/contracts'
import { transferCopy } from './copy/transfer.ts'

export const FILE_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': 'sandbox',
}

export function parseRange(header: string | undefined, size: number): { start: number; end: number } | null | 'bad' {
  if (!header) return null
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim())
  if (!match || (!match[1] && !match[2]) || size === 0) return 'bad'
  if (!match[1]) {
    const tail = Math.min(Number(match[2]), size)
    return tail > 0 ? { start: size - tail, end: size - 1 } : 'bad'
  }
  const start = Number(match[1])
  const end = match[2] ? Math.min(Number(match[2]), size - 1) : size - 1
  return start < size && start <= end ? { start, end } : 'bad'
}

export interface SendFile {
  file: string
  size: number
  type: string
  etag: string
  range?: string
  ifNoneMatch?: string
  cache?: string
}

export function fileResponse({ file, size, type, etag, range, ifNoneMatch, cache }: SendFile) {
  const quoted = `"${etag}"`
  const headers: Record<string, string> = {
    ...FILE_HEADERS,
    ETag: quoted,
    'Cache-Control': cache ?? 'private, max-age=31536000, immutable',
    'Accept-Ranges': 'bytes',
    'Content-Type': type,
  }
  if (ifNoneMatch === quoted) return new Response(null, { status: 304, headers })
  const wanted = parseRange(range, size)
  if (wanted === 'bad') {
    return new Response(null, { status: 416, headers: { ...headers, 'Content-Range': `bytes */${size}` } })
  }
  const start = wanted?.start ?? 0
  const end = wanted?.end ?? size - 1
  const length = size === 0 ? 0 : end - start + 1
  const body =
    length === 0
      ? null
      : (Readable.toWeb(createReadStream(file, { start, end })) as unknown as ReadableStream<Uint8Array>)
  return new Response(body, {
    status: wanted ? 206 : 200,
    headers: {
      ...headers,
      'Content-Length': String(length),
      ...(wanted ? { 'Content-Range': `bytes ${start}-${end}/${size}` } : {}),
    },
  })
}

export class TooBig extends Error {}

export async function receiveFile(body: ReadableStream<Uint8Array> | null, file: string, limit: number) {
  if (!body) throw new Error(copyOf(transferCopy).noFile)
  let size = 0
  const counter = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      size += chunk.length
      if (size > limit) done(new TooBig())
      else done(null, chunk)
    },
  })
  try {
    await pipeline(Readable.fromWeb(body as never), counter, createWriteStream(file))
  } catch (error) {
    rmSync(file, { force: true })
    throw error
  }
  return size
}
