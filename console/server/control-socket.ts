import { createHash } from 'node:crypto'
import { chmodSync, mkdirSync, rmSync } from 'node:fs'
import { createServer, type IncomingMessage, request, type Server } from 'node:http'
import { join } from 'node:path'
import { CONTROL_SOCKET_DIR, CONTROL_SOCKET_FILE } from '@dfs/contracts/desktop'

const SOCKET_PATH_MAX = 100

const REQUEST_TIMEOUT_MS = 10_000

type Env = Record<string, string | undefined>

export function controlSocketPath(dataDir: string, env: Env = process.env) {
  const path = join(dataDir, CONTROL_SOCKET_DIR, CONTROL_SOCKET_FILE)
  if (Buffer.byteLength(path) <= SOCKET_PATH_MAX || !env.XDG_RUNTIME_DIR) return path
  const id = createHash('sha256').update(dataDir).digest('hex').slice(0, 16)
  return join(env.XDG_RUNTIME_DIR, `dfs-console-${id}.sock`)
}

export type ControlAction = (body: unknown) => unknown

export interface ControlHandlers {
  pair: () => { text: string }
  actions?: () => Record<string, ControlAction>
}

const MAX_BODY_BYTES = 64 * 1024

function readBody(req: IncomingMessage) {
  return new Promise<unknown>((resolve) => {
    const chunks: Buffer[] = []
    let size = 0
    req.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size <= MAX_BODY_BYTES) chunks.push(chunk)
    })
    req.on('end', () => {
      if (!chunks.length || size > MAX_BODY_BYTES) return resolve(null)
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
      } catch {
        resolve(null)
      }
    })
    req.on('error', () => resolve(null))
  })
}

export class ControlSocket {
  readonly path: string
  #server: Server | null = null
  #handlers: ControlHandlers

  #platform: NodeJS.Platform

  constructor(options: { dataDir: string; handlers: ControlHandlers; env?: Env; platform?: NodeJS.Platform }) {
    this.path = controlSocketPath(options.dataDir, options.env)
    this.#handlers = options.handlers
    this.#platform = options.platform ?? process.platform
  }

  async start() {
    if (this.#platform === 'win32') return false
    const dir = join(this.path, '..')
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    rmSync(this.path, { force: true })
    const server = createServer((req, res) => {
      const reply = (status: number, body: unknown) => {
        res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body))
      }
      if (req.method === 'POST' && req.url === '/ping') return reply(200, { ok: true })
      if (req.method === 'POST' && req.url === '/pair') {
        try {
          return reply(200, this.#handlers.pair())
        } catch (error) {
          return reply(500, { error: (error as Error).message })
        }
      }
      const action = req.method === 'POST' ? this.#handlers.actions?.()[(req.url ?? '').slice(1)] : undefined
      if (!action) return reply(404, { error: 'not found' })
      void readBody(req)
        .then((body) => action(body))
        .then(
          (value) => reply(200, value ?? { ok: true }),
          (error: Error) => reply(500, { error: error.message }),
        )
    })
    const previous = process.umask(0o077)
    try {
      await new Promise<void>((resolve, reject) => {
        server.once('error', reject)
        server.listen(this.path, () => resolve())
      })
    } finally {
      process.umask(previous)
    }
    chmodSync(this.path, 0o600)
    this.#server = server
    return true
  }

  close() {
    if (!this.#server) return
    this.#server.close()
    this.#server = null
    rmSync(this.path, { force: true })
  }
}

export type ControlReply<T> = { ok: true; value: T } | { ok: false; reason: 'absent' | 'failed'; message: string }

export function callControl<T>(
  socketPath: string,
  path: string,
  options: { body?: unknown; timeoutMs?: number } = {},
): Promise<ControlReply<T>> {
  return new Promise((resolve) => {
    const payload = options.body === undefined ? null : Buffer.from(JSON.stringify(options.body))
    const headers = payload ? { 'content-type': 'application/json', 'content-length': payload.length } : undefined
    const timeout = options.timeoutMs ?? REQUEST_TIMEOUT_MS
    const req = request({ socketPath, path, method: 'POST', timeout, ...(headers ? { headers } : {}) }, (res) => {
      const chunks: Buffer[] = []
      res.on('data', (chunk: Buffer) => chunks.push(chunk))
      res.on('end', () => {
        let body: { error?: string } & Record<string, unknown>
        try {
          body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
        } catch {
          return resolve({ ok: false, reason: 'failed', message: `HTTP ${res.statusCode}` })
        }
        if (res.statusCode === 200) return resolve({ ok: true, value: body as T })
        resolve({ ok: false, reason: 'failed', message: body.error ?? `HTTP ${res.statusCode}` })
      })
    })
    req.on('timeout', () => req.destroy(new Error('timeout')))
    req.on('error', (error: NodeJS.ErrnoException) => {
      const absent = error.code === 'ENOENT' || error.code === 'ECONNREFUSED'
      resolve({ ok: false, reason: absent ? 'absent' : 'failed', message: error.message })
    })
    req.end(payload ?? undefined)
  })
}
