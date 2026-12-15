import { constants, type Stats } from 'node:fs'
import { type FileHandle, open, realpath, stat } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'

const MIME: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.mkv': 'video/x-matroska',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.flac': 'audio/flac',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.json': 'application/json',
  '.txt': 'text/plain; charset=utf-8',
  '.srt': 'text/plain; charset=utf-8',
  '.vtt': 'text/vtt; charset=utf-8',
  '.lottie': 'application/zip',
}

export function contentType(file: string) {
  return MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream'
}

export type PublicPathResult =
  | { ok: true; rel: string; file: string }
  | { ok: false; status: 400 | 404; reason: string }

export function decodeSegments(rawPath: string): string[] | null {
  const segments = rawPath.split('/')
  const decoded: string[] = []
  for (const segment of segments) {
    let value: string
    try {
      value = decodeURIComponent(segment)
    } catch {
      return null
    }
    if (value === '' || value === '.' || value === '..' || /[/\\\0]/.test(value)) return null
    decoded.push(value)
  }
  return decoded
}

function isInside(file: string, dir: string) {
  return file === dir || file.startsWith(dir + path.sep)
}

export async function resolvePublicPath(publicDir: string, rawPath: string): Promise<PublicPathResult> {
  const segments = decodeSegments(rawPath)
  if (!segments) return { ok: false, status: 400, reason: 'bad path' }
  const file = path.join(publicDir, ...segments)
  if (!isInside(file, publicDir) || file === publicDir) return { ok: false, status: 400, reason: 'bad path' }
  const real = await Promise.all([realpath(file), realpath(publicDir)]).catch(() => null)
  if (!real) return { ok: false, status: 404, reason: 'not found' }
  const [realFile, realDir] = real
  if (!isInside(realFile, realDir)) return { ok: false, status: 400, reason: 'outside public' }
  return { ok: true, rel: segments.join('/'), file: realFile }
}

export type PublicFileResult =
  | { ok: true; source: { rel: string; file: string; size: number; mtimeMs: number } }
  | { ok: false; status: 400 | 404; error: string }

export async function statPublicFile(publicDir: string, rawPath: string): Promise<PublicFileResult> {
  const resolved = await resolvePublicPath(publicDir, rawPath)
  if (!resolved.ok) return { ok: false, status: resolved.status, error: resolved.reason }
  const info = await stat(resolved.file).catch(() => null)
  if (!info?.isFile()) return { ok: false, status: 404, error: 'not found' }
  return { ok: true, source: { rel: resolved.rel, file: resolved.file, size: info.size, mtimeMs: info.mtimeMs } }
}

export type RangeResult = { kind: 'full' } | { kind: 'partial'; start: number; end: number } | { kind: 'unsatisfiable' }

export const OPEN_RANGE_CHUNK_BYTES = 512 * 1024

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

export interface SendOptions {
  matches?: (info: Stats) => boolean
  etagPrefix?: string
  headers?: Record<string, string>
}

export function sendMissing(res: ServerResponse) {
  res.writeHead(204, { 'Cache-Control': 'no-store' })
  res.end()
}

export async function sendFile(req: IncomingMessage, res: ServerResponse, file: string, options: SendOptions = {}) {
  const handle = await open(file, constants.O_RDONLY | constants.O_NONBLOCK).catch(() => null)
  if (!handle) return sendMissing(res)
  try {
    const info = await handle.stat()
    if (!info.isFile() || (options.matches && !options.matches(info))) return sendMissing(res)
    return await sendOpened(req, res, file, options, handle, info)
  } finally {
    await handle.close()
  }
}

async function sendOpened(
  req: IncomingMessage,
  res: ServerResponse,
  file: string,
  options: SendOptions,
  handle: FileHandle,
  info: Stats,
) {
  const suffix = options.etagPrefix === 'c' && contentType(file) === 'video/mp4' ? `-${info.ino}-${info.ctimeMs}` : ''
  const etag = `"${options.etagPrefix ?? ''}${info.size.toString(36)}-${Math.floor(info.mtimeMs).toString(36)}${suffix}"`
  const base: Record<string, string | number> = {
    'Content-Type': contentType(file),
    'Accept-Ranges': 'bytes',
    'Last-Modified': new Date(info.mtimeMs).toUTCString(),
    ETag: etag,
    'Cache-Control': 'no-cache',
    ...options.headers,
  }
  if (req.headers['if-none-match'] === etag) {
    res.writeHead(304, base)
    res.end()
    return
  }
  const ifRange = req.headers['if-range']
  const rangeHeader = ifRange && ifRange !== etag ? undefined : req.headers.range
  const range = parseRange(rangeHeader, info.size, OPEN_RANGE_CHUNK_BYTES)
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
      'Cache-Control': 'no-store',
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
    await pipeline(handle.createReadStream({ start, end }), res)
  } catch {
    res.destroy()
  }
}
