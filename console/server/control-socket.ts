import { randomBytes, timingSafeEqual } from 'node:crypto'
import { chmodSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type Server } from 'node:http'
import { join } from 'node:path'
import type { Duplex } from 'node:stream'
import { CONTROL_TOKEN_HEADER, controlTarget, readToken, WINDOW_PROTOCOL } from '@dfs/contracts/local-control'

export {
  CONTROL_TOKEN_FILE,
  type ControlReply,
  type ControlTarget,
  callControl,
  controlSocketPath,
  controlTarget,
  controlTokenFile,
} from '@dfs/contracts/local-control'

type Env = Record<string, string | undefined>

export type ControlAction = (body: unknown, signal: AbortSignal) => unknown

export interface ControlHandlers {
  window?: (stream: Duplex) => void
  pair: () => { text: string; code?: string }
  actions?: () => Record<string, ControlAction>
}

const MAX_BODY_BYTES = 1024 * 1024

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

function isPipe(path: string) {
  return path.startsWith('\\\\')
}

function tokenMatches(given: string | string[] | undefined, token: string) {
  if (typeof given !== 'string') return false
  const a = Buffer.from(given)
  const b = Buffer.from(token)
  return a.length === b.length && timingSafeEqual(a, b)
}

export class ControlSocket {
  readonly path: string
  readonly tokenFile: string | null
  #server: Server | null = null
  #handlers: ControlHandlers
  #token: string | null = null

  constructor(options: {
    dataDir: string
    handlers: ControlHandlers
    env?: Env
    platform?: NodeJS.Platform
    path?: string
  }) {
    const target = controlTarget(options.dataDir, options.env, options.platform)
    this.path = options.path ?? target.path
    this.tokenFile = target.tokenFile
    this.#handlers = options.handlers
  }

  async start() {
    if (this.tokenFile) {
      mkdirSync(join(this.tokenFile, '..'), { recursive: true, mode: 0o700 })
      this.#token = randomBytes(32).toString('hex')
      rmSync(this.tokenFile, { force: true })
      writeFileSync(this.tokenFile, this.#token, { mode: 0o600, flag: 'wx' })
    }
    if (!isPipe(this.path)) {
      mkdirSync(join(this.path, '..'), { recursive: true, mode: 0o700 })
      rmSync(this.path, { force: true })
    }
    const server = createServer((req, res) => {
      const reply = (status: number, body: unknown) => {
        res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body))
      }
      if (this.#token && !tokenMatches(req.headers[CONTROL_TOKEN_HEADER], this.#token))
        return reply(403, { error: 'forbidden' })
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
      const controller = new AbortController()
      res.once('close', () => {
        if (!res.writableFinished) controller.abort()
      })
      void readBody(req)
        .then((body) => action(body, controller.signal))
        .then(
          (value) => reply(200, value ?? { ok: true }),
          (error: Error) => reply(500, { error: error.message }),
        )
    })
    server.on('upgrade', (req, stream) => {
      if (
        !this.#handlers.window ||
        req.method !== 'GET' ||
        req.url !== '/window' ||
        req.headers.upgrade !== WINDOW_PROTOCOL ||
        (this.#token && !tokenMatches(req.headers[CONTROL_TOKEN_HEADER], this.#token))
      ) {
        stream.destroy()
        return
      }
      stream.write(`HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: ${WINDOW_PROTOCOL}\r\n\r\n`)
      this.#handlers.window(stream)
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
    if (!isPipe(this.path)) chmodSync(this.path, 0o600)
    this.#server = server
    return true
  }

  close() {
    if (!this.#server) return
    this.#server.close()
    this.#server = null
    if (!isPipe(this.path)) rmSync(this.path, { force: true })
    if (this.tokenFile && this.#token && readToken(this.tokenFile) === this.#token)
      rmSync(this.tokenFile, { force: true })
  }
}
