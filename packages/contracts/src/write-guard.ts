import type { IncomingMessage, OutgoingHttpHeaders, ServerResponse } from 'node:http'
import { PAGE_VERSION_COPY } from './copy.ts'
import { copyOf } from './i18n.ts'
import {
  MAINTENANCE_CODE,
  MAINTENANCE_STATUS,
  type MaintenanceBody,
  PAGE_API_HEADER,
  pageApiOf,
  STALE_PAGE_CODE,
  STALE_PAGE_STATUS,
  type StalePageBody,
  WRITE_DONE_CODE,
  WRITE_ID_HEADER,
  WRITE_ID_PATTERN,
  WRITE_KEEP_MAX,
  WRITE_KEEP_MS,
  WRITE_REPLAY_MAX_BYTES,
} from './page-version.ts'

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])
const STALL_MS = 60_000

interface Kept {
  status: number
  type: string | null
  body: Buffer | null
  at: number
}

function headerOf(req: Pick<IncomingMessage, 'headers'>, name: string) {
  const value = req.headers[name]
  return typeof value === 'string' ? value : null
}

function typeOf(headers: OutgoingHttpHeaders | readonly unknown[] | undefined) {
  if (!headers) return null
  if (Array.isArray(headers)) {
    for (let i = 0; i + 1 < headers.length; i += 2)
      if (String(headers[i]).toLowerCase() === 'content-type') return String(headers[i + 1])
    return null
  }
  for (const [name, value] of Object.entries(headers))
    if (name.toLowerCase() === 'content-type' && value !== undefined) return String(value)
  return null
}

function sendJson(res: ServerResponse, status: number, body: unknown) {
  const text = JSON.stringify(body)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(text),
  })
  res.end(text)
}

export const maintenanceText = (stopping = false): string =>
  stopping ? copyOf(PAGE_VERSION_COPY).stopping : copyOf(PAGE_VERSION_COPY).maintenance

export function sendMaintenance(res: ServerResponse, stopping = false) {
  sendJson(res, MAINTENANCE_STATUS, {
    error: maintenanceText(stopping),
    code: MAINTENANCE_CODE,
  } satisfies MaintenanceBody)
}

export interface WriteGuardOptions {
  name: string
  api: number
  keepMs?: number
  max?: number
  now?: () => number
}

export class WriteGuard {
  readonly name: string
  readonly api: number
  readonly #keepMs: number
  readonly #max: number
  readonly #now: () => number
  readonly #done = new Map<string, Kept>()
  readonly #running = new Map<string, Promise<void>>()

  constructor({ name, api, keepMs = WRITE_KEEP_MS, max = WRITE_KEEP_MAX, now = Date.now }: WriteGuardOptions) {
    this.name = name
    this.api = api
    this.#keepMs = keepMs
    this.#max = max
    this.#now = now
  }

  handle<T>(req: IncomingMessage, res: ServerResponse, run: () => T): T | undefined {
    if (SAFE_METHODS.has(req.method ?? 'GET')) return run()
    const page = pageApiOf(headerOf(req, PAGE_API_HEADER)).get(this.name)
    if (page !== undefined && page !== String(this.api)) {
      req.resume()
      sendJson(res, STALE_PAGE_STATUS, {
        error: copyOf(PAGE_VERSION_COPY).stalePage,
        code: STALE_PAGE_CODE,
      } satisfies StalePageBody)
      return undefined
    }
    const id = headerOf(req, WRITE_ID_HEADER)
    if (id === null || !WRITE_ID_PATTERN.test(id)) return run()
    this.#prune()
    const kept = this.#done.get(id)
    if (kept) {
      req.resume()
      this.#replay(res, kept)
      return undefined
    }
    const running = this.#running.get(id)
    if (running) {
      req.resume()
      void running.then(() => {
        const after = this.#done.get(id)
        if (after) this.#replay(res, after)
        else this.#sendDone(res)
      })
      return undefined
    }
    this.#running.set(id, this.#capture(id, res))
    return run()
  }

  get size() {
    return this.#done.size
  }

  #capture(id: string, res: ServerResponse) {
    let status: number | null = null
    let type: string | null = null
    const chunks: Buffer[] = []
    let size = 0
    let tooLarge = false
    const take = (chunk: unknown, encoding?: unknown) => {
      if (chunk === undefined || chunk === null || typeof chunk === 'function' || tooLarge) return
      const buffer = Buffer.isBuffer(chunk)
        ? chunk
        : chunk instanceof Uint8Array
          ? Buffer.from(chunk)
          : Buffer.from(String(chunk), typeof encoding === 'string' ? (encoding as BufferEncoding) : 'utf8')
      size += buffer.length
      if (size > WRITE_REPLAY_MAX_BYTES) {
        tooLarge = true
        chunks.length = 0
      } else chunks.push(buffer)
    }
    return new Promise<void>((resolve) => {
      let settled = false
      const settle = (kept: Kept | null) => {
        if (settled) return
        settled = true
        clearTimeout(stall)
        if (kept) this.#done.set(id, kept)
        this.#running.delete(id)
        resolve()
      }
      const stall = setTimeout(() => settle(null), STALL_MS)
      stall.unref?.()
      const writeHead = res.writeHead.bind(res) as (...args: unknown[]) => ServerResponse
      res.writeHead = ((code: number, ...rest: unknown[]) => {
        status = code
        const headers = rest.find((arg) => arg && typeof arg === 'object') as OutgoingHttpHeaders | undefined
        type = typeOf(headers) ?? type
        return writeHead(code, ...rest)
      }) as ServerResponse['writeHead']
      const write = res.write.bind(res) as (...args: unknown[]) => boolean
      res.write = ((chunk: unknown, ...rest: unknown[]) => {
        take(chunk, rest[0])
        return write(chunk, ...rest)
      }) as ServerResponse['write']
      const end = res.end.bind(res) as (...args: unknown[]) => ServerResponse
      res.end = ((...args: unknown[]) => {
        take(args[0], args[1])
        const header = res.getHeader('content-type')
        settle({
          status: status ?? res.statusCode,
          type: type ?? (header === undefined ? null : String(header)),
          body: tooLarge ? null : Buffer.concat(chunks),
          at: this.#now(),
        })
        return end(...args)
      }) as ServerResponse['end']
    })
  }

  #replay(res: ServerResponse, kept: Kept) {
    if (!kept.body) return this.#sendDone(res)
    res.writeHead(kept.status, {
      ...(kept.type ? { 'content-type': kept.type } : {}),
      'cache-control': 'no-store',
      'content-length': kept.body.length,
    })
    res.end(kept.body)
  }

  #sendDone(res: ServerResponse) {
    sendJson(res, STALE_PAGE_STATUS, {
      error: copyOf(PAGE_VERSION_COPY).writeDone,
      code: WRITE_DONE_CODE,
    } satisfies StalePageBody)
  }

  #prune() {
    const cutoff = this.#now() - this.#keepMs
    for (const [id, kept] of this.#done) {
      if (kept.at >= cutoff && this.#done.size <= this.#max) break
      this.#done.delete(id)
    }
  }
}
