import type { IncomingMessage, OutgoingHttpHeader, OutgoingHttpHeaders, ServerResponse } from 'node:http'
import { type BrotliCompress, constants, createBrotliCompress, createGzip, type Gzip } from 'node:zlib'

export const MIN_COMPRESS_BYTES = 1024
export const BROTLI_QUALITY = 3
export const GZIP_LEVEL = 5
export const COMPRESSED_ETAG_SUFFIX = '-z'
export const BATCH_BYTES = 8 * 1024 * 1024
export const FLUSH_DELAY_MS = 20
const CHUNK_BYTES = 256 * 1024

type Encoding = 'br' | 'gzip'
type Encoder = BrotliCompress | Gzip
type Listener = (...args: unknown[]) => void
type Loose = (...args: unknown[]) => unknown
type Callback = (error?: Error | null) => void
type HeadersArg = OutgoingHttpHeaders | OutgoingHttpHeader[] | readonly [string, OutgoingHttpHeader][]

const TEXT_TYPES = new Set([
  'application/json',
  'application/javascript',
  'application/x-javascript',
  'application/ecmascript',
  'application/xml',
  'image/svg+xml',
])
const MARKED_ETAG = new RegExp(`^W/"(.*)${COMPRESSED_ETAG_SUFFIX}"$`)

export function pickEncoding(acceptEncoding: string | undefined): Encoding | undefined {
  if (!acceptEncoding) return undefined
  const weights = new Map<string, number>()
  for (const part of acceptEncoding.toLowerCase().split(',')) {
    const [name, ...params] = part.split(';').map((piece) => piece.trim())
    const q = params.find((param) => param.startsWith('q='))
    const weight = q ? Number(q.slice(2)) : 1
    if (name) weights.set(name, Number.isFinite(weight) ? weight : 0)
  }
  const weightOf = (name: string) => weights.get(name) ?? weights.get('*') ?? 0
  if (weightOf('br') > 0) return 'br'
  if (weightOf('gzip') > 0) return 'gzip'
  return undefined
}

export function isCompressibleType(contentType: string | undefined) {
  const type = (contentType ?? '').split(';', 1)[0].trim().toLowerCase()
  if (type === 'text/event-stream') return false
  return type.startsWith('text/') || TEXT_TYPES.has(type) || type.endsWith('+json') || type.endsWith('+xml')
}

export function compressedEtag(etag: string) {
  if (!etag.startsWith('"') || !etag.endsWith('"') || etag.length < 2) return etag
  return `W/${etag.slice(0, -1)}${COMPRESSED_ETAG_SUFFIX}"`
}

export function restoreEtags(ifNoneMatch: string) {
  return ifNoneMatch
    .split(',')
    .map((tag) => {
      const trimmed = tag.trim()
      const marked = MARKED_ETAG.exec(trimmed)
      return marked ? `"${marked[1]}"` : trimmed
    })
    .join(', ')
}

function restoreIfNoneMatch(req: IncomingMessage) {
  const original = req.headers['if-none-match']
  if (!original) return false
  const restored = restoreEtags(original)
  if (restored === original) return false
  req.headers['if-none-match'] = restored
  for (let i = 0; i < req.rawHeaders.length; i += 2) {
    if (req.rawHeaders[i].toLowerCase() === 'if-none-match') req.rawHeaders[i + 1] = restored
  }
  return true
}

function headerText(value: OutgoingHttpHeader | undefined) {
  if (value === undefined) return undefined
  return Array.isArray(value) ? value.join(', ') : String(value)
}

function applyHeaders(res: ServerResponse, headers: HeadersArg) {
  if (!Array.isArray(headers)) {
    for (const [name, value] of Object.entries(headers)) if (value !== undefined) res.setHeader(name, value)
    return
  }
  const pairs: [string, OutgoingHttpHeader][] = Array.isArray(headers[0])
    ? (headers as [string, OutgoingHttpHeader][])
    : Array.from({ length: Math.floor(headers.length / 2) }, (_, i) => [
        String(headers[i * 2]),
        headers[i * 2 + 1] as OutgoingHttpHeader,
      ])
  const grouped = new Map<string, string[]>()
  for (const [name, value] of pairs) {
    const values = grouped.get(name.toLowerCase()) ?? []
    values.push(...(Array.isArray(value) ? value.map(String) : [String(value)]))
    grouped.set(name.toLowerCase(), values)
  }
  for (const [name, values] of grouped) res.setHeader(name, values.length === 1 ? values[0] : values)
}

function addVary(res: ServerResponse) {
  const vary = headerText(res.getHeader('vary'))
  if (!vary) return res.setHeader('vary', 'Accept-Encoding')
  const names = vary.split(',').map((name) => name.trim().toLowerCase())
  if (!names.includes('*') && !names.includes('accept-encoding')) res.setHeader('vary', `${vary}, Accept-Encoding`)
}

function knownLength(res: ServerResponse, endLength: number | undefined) {
  const header = headerText(res.getHeader('content-length'))
  if (header !== undefined) return Number(header)
  const internal = (res as unknown as { _contentLength?: number | null })._contentLength
  return typeof internal === 'number' ? internal : endLength
}

function createEncoder(encoding: Encoding, length: number | undefined): Encoder {
  if (encoding === 'gzip') return createGzip({ level: GZIP_LEVEL, chunkSize: CHUNK_BYTES })
  return createBrotliCompress({
    chunkSize: CHUNK_BYTES,
    params: {
      [constants.BROTLI_PARAM_QUALITY]: BROTLI_QUALITY,
      [constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_TEXT,
      ...(length !== undefined && Number.isFinite(length) ? { [constants.BROTLI_PARAM_SIZE_HINT]: length } : {}),
    },
  })
}

function toBuffer(chunk: unknown, encoding: BufferEncoding | undefined) {
  if (Buffer.isBuffer(chunk)) return chunk
  if (chunk instanceof Uint8Array) return Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength)
  return Buffer.from(String(chunk), encoding)
}

export function compressResponses(req: IncomingMessage, res: ServerResponse) {
  const restored = restoreIfNoneMatch(req)
  const encoding = req.method === 'HEAD' || req.headers.range ? undefined : pickEncoding(req.headers['accept-encoding'])
  if (!encoding && !restored) return

  const original = {
    writeHead: res.writeHead as Loose,
    write: res.write as Loose,
    end: res.end as Loose,
    on: res.on as Loose,
    once: res.once as Loose,
    removeListener: res.removeListener as Loose,
  }
  let encoder: Encoder | undefined
  let endLength: number | undefined
  let ended = false
  let batch: Buffer[] = []
  let batchBytes = 0
  let flushTimer: NodeJS.Timeout | undefined

  const shouldCompress = (status: number) => {
    if (!encoding || status < 200 || status === 204 || status === 206 || status === 304) return false
    const contentEncoding = headerText(res.getHeader('content-encoding'))
    if (contentEncoding && contentEncoding.toLowerCase() !== 'identity') return false
    if (!isCompressibleType(headerText(res.getHeader('content-type')))) return false
    if ((headerText(res.getHeader('cache-control')) ?? '').toLowerCase().includes('no-transform')) return false
    const length = knownLength(res, endLength)
    return length === undefined || length >= MIN_COMPRESS_BYTES
  }

  const startEncoder = (active: Encoding) => {
    const length = knownLength(res, endLength)
    res.removeHeader('content-length')
    ;(res as unknown as { _contentLength: number | null })._contentLength = null
    res.setHeader('content-encoding', active)
    addVary(res)
    const etag = headerText(res.getHeader('etag'))
    if (etag) res.setHeader('etag', compressedEtag(etag))
    const stream = createEncoder(active, length)
    stream.on('data', (chunk: Buffer) => {
      if (!original.write.call(res, chunk)) stream.pause()
    })
    original.on.call(res, 'drain', () => stream.resume())
    stream.on('end', () => original.end.call(res))
    stream.on('error', (error) => res.destroy(error))
    original.on.call(res, 'close', () => {
      clearTimeout(flushTimer)
      stream.destroy()
    })
    return stream
  }

  const takeBatch = () => {
    const taken = batch.length === 1 ? batch[0] : Buffer.concat(batch, batchBytes)
    batch = []
    batchBytes = 0
    return taken
  }

  const flushBatch = () => {
    flushTimer = undefined
    if (!encoder || encoder.destroyed || encoder.writableEnded) return
    if (batchBytes) encoder.write(takeBatch())
    encoder.flush(encoding === 'br' ? constants.BROTLI_OPERATION_FLUSH : constants.Z_SYNC_FLUSH)
  }

  const queue = (active: Encoder, chunk: Buffer, callback: Callback | undefined) => {
    batch.push(chunk)
    batchBytes += chunk.length
    flushTimer ??= setTimeout(flushBatch, FLUSH_DELAY_MS)
    if (batchBytes < BATCH_BYTES) {
      if (callback) process.nextTick(callback)
      return true
    }
    return active.write(takeBatch(), callback)
  }

  res.writeHead = function writeHead(this: ServerResponse, status: number, ...rest: unknown[]) {
    const reason = typeof rest[0] === 'string' ? rest[0] : undefined
    const headers = (reason === undefined ? rest[0] : rest[1]) as HeadersArg | undefined
    if (headers) applyHeaders(res, headers)
    if (status === 304 && restored) {
      const etag = headerText(res.getHeader('etag'))
      if (etag) res.setHeader('etag', compressedEtag(etag))
    }
    if (!res.headersSent && encoding && shouldCompress(status)) encoder = startEncoder(encoding)
    return (
      reason === undefined ? original.writeHead.call(res, status) : original.writeHead.call(res, status, reason)
    ) as ServerResponse
  } as typeof res.writeHead

  if (!encoding) return

  res.write = function write(this: ServerResponse, chunk: unknown, ...rest: unknown[]) {
    if (!res.headersSent) res.writeHead(res.statusCode)
    if (!encoder) return original.write.call(res, chunk, ...rest) as boolean
    const chunkEncoding = typeof rest[0] === 'string' ? (rest[0] as BufferEncoding) : undefined
    const callback = rest.find((arg): arg is Callback => typeof arg === 'function')
    return queue(encoder, toBuffer(chunk, chunkEncoding), callback)
  } as typeof res.write

  res.end = function end(this: ServerResponse, ...args: unknown[]) {
    const callback = args.find((arg): arg is Callback => typeof arg === 'function')
    const chunk = typeof args[0] === 'function' ? undefined : args[0]
    const chunkEncoding = typeof args[1] === 'string' ? (args[1] as BufferEncoding) : undefined
    if (ended) {
      if (callback) process.nextTick(callback)
      return res
    }
    ended = true
    if (!res.headersSent) {
      endLength = chunk === undefined || chunk === null ? 0 : toBuffer(chunk, chunkEncoding).length
      res.writeHead(res.statusCode)
    }
    if (!encoder) return original.end.call(res, ...args) as ServerResponse
    if (callback) original.once.call(res, 'finish', callback)
    clearTimeout(flushTimer)
    if (chunk !== undefined && chunk !== null) {
      batch.push(toBuffer(chunk, chunkEncoding))
      batchBytes += batch[batch.length - 1].length
    }
    if (batchBytes) encoder.end(takeBatch())
    else encoder.end()
    return res
  } as typeof res.end

  Object.defineProperty(res, 'writableEnded', { configurable: true, get: () => ended })

  const routeDrain = (method: 'on' | 'once' | 'removeListener') =>
    function routed(this: ServerResponse, event: string | symbol, listener: Listener) {
      if (event === 'drain' && encoder) {
        encoder[method]('drain', listener)
        return res
      }
      return original[method].call(res, event, listener) as ServerResponse
    } as typeof res.on
  res.on = routeDrain('on')
  res.addListener = res.on
  res.once = routeDrain('once')
  res.removeListener = routeDrain('removeListener')
  res.off = res.removeListener
}
