import { createReadStream, statSync } from 'node:fs'
import { Readable } from 'node:stream'
import { fileURLToPath } from 'node:url'
import type { Fetch } from './download.ts'

function etagOf(size: number, mtimeMs: number) {
  return `"${size.toString(16)}-${Math.floor(mtimeMs).toString(16)}"`
}

function rangeStart(header: string | undefined) {
  const match = /^bytes=(\d+)-$/.exec((header ?? '').trim())
  return match ? Number(match[1]) : null
}

function headerOf(headers: Record<string, string>, name: string) {
  const key = Object.keys(headers).find((item) => item.toLowerCase() === name)
  return key === undefined ? undefined : headers[key]
}

export const fileFetch: Fetch = async (url, init) => {
  const parsed = new URL(url)
  if (parsed.protocol !== 'file:') throw new TypeError(url)
  if (init.signal.aborted) throw init.signal.reason
  const path = fileURLToPath(parsed)
  let stat: ReturnType<typeof statSync>
  try {
    stat = statSync(path)
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code === 'ENOENT' || code === 'ENOTDIR') return new Response(null, { status: 404 })
    if (code === 'EACCES' || code === 'EPERM') return new Response(null, { status: 403 })
    throw error
  }
  if (!stat.isFile()) return new Response(null, { status: 404 })
  const size = stat.size
  const etag = etagOf(size, stat.mtimeMs)
  const lastModified = stat.mtime.toUTCString()
  const validator = headerOf(init.headers, 'if-range')
  const asked = rangeStart(headerOf(init.headers, 'range'))
  const start =
    asked !== null && (validator === undefined || validator === etag || validator === lastModified) ? asked : 0
  if (start > 0 && start >= size)
    return new Response(null, { status: 416, headers: { 'content-range': `bytes */${size}` } })
  const stream = createReadStream(path, { start })
  const abort = () => stream.destroy(init.signal.reason)
  init.signal.addEventListener('abort', abort, { once: true })
  stream.once('close', () => init.signal.removeEventListener('abort', abort))
  const headers: Record<string, string> = {
    'content-length': String(size - start),
    etag,
    'last-modified': lastModified,
  }
  if (start > 0) headers['content-range'] = `bytes ${start}-${size - 1}/${size}`
  return new Response(Readable.toWeb(stream) as ReadableStream<Uint8Array>, { status: start > 0 ? 206 : 200, headers })
}
