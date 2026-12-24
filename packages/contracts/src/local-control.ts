import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { request } from 'node:http'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import type { Duplex } from 'node:stream'
import { CONTROL_SOCKET_DIR, CONTROL_SOCKET_FILE } from './desktop.ts'

const SOCKET_PATH_MAX = 100

const REQUEST_TIMEOUT_MS = 10_000

export const CONTROL_TOKEN_FILE = 'control-token'

export const CONTROL_TOKEN_HEADER = 'x-dfs-control-token'

type Env = Record<string, string | undefined>

export interface ControlTarget {
  path: string
  tokenFile: string | null
}

export function controlTokenFile(dataDir: string) {
  return join(dataDir, CONTROL_SOCKET_DIR, CONTROL_TOKEN_FILE)
}

export function controlTarget(dataDir: string, env: Env = process.env, platform: string = process.platform) {
  return {
    path: controlSocketPath(dataDir, env, platform),
    tokenFile: platform === 'win32' ? controlTokenFile(dataDir) : null,
  }
}

export function controlSocketPath(dataDir: string, env: Env = process.env, platform: string = process.platform) {
  if (platform === 'win32') {
    const id = createHash('sha256').update(dataDir.toLowerCase()).digest('hex').slice(0, 16)
    return `\\\\.\\pipe\\dfs-console-${id}`
  }
  const path = join(dataDir, CONTROL_SOCKET_DIR, CONTROL_SOCKET_FILE)
  if (Buffer.byteLength(path) <= SOCKET_PATH_MAX || !env.XDG_RUNTIME_DIR) return path
  const id = createHash('sha256').update(dataDir).digest('hex').slice(0, 16)
  return join(env.XDG_RUNTIME_DIR, `dfs-console-${id}.sock`)
}

export type ControlReply<T> = { ok: true; value: T } | { ok: false; reason: 'absent' | 'failed'; message: string }

export function readToken(file: string) {
  try {
    return readFileSync(file, 'utf8').trim()
  } catch {
    return null
  }
}

export function callControl<T>(
  target: string | ControlTarget,
  path: string,
  options: { body?: unknown; timeoutMs?: number; signal?: AbortSignal } = {},
): Promise<ControlReply<T>> {
  const socketPath = typeof target === 'string' ? target : target.path
  const tokenFile = typeof target === 'string' ? null : target.tokenFile
  const token = tokenFile ? readToken(tokenFile) : null
  if (tokenFile && !token)
    return Promise.resolve({ ok: false, reason: 'absent', message: `ENOENT ${tokenFile}` } as const)
  return new Promise((resolve) => {
    const payload = options.body === undefined ? null : Buffer.from(JSON.stringify(options.body))
    const headers = {
      ...(payload ? { 'content-type': 'application/json', 'content-length': payload.length } : {}),
      ...(token ? { [CONTROL_TOKEN_HEADER]: token } : {}),
    }
    const timeout = options.timeoutMs ?? REQUEST_TIMEOUT_MS
    const { signal } = options
    const req = request({ socketPath, path, method: 'POST', timeout, headers, signal }, (res) => {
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

export const WINDOW_PROTOCOL = 'dfs-window-v1'

export function windowStream(stream: Duplex, receive: (message: unknown) => void, ended: () => void) {
  stream.on('error', () => stream.destroy())
  stream.once('close', ended)
  const lines = createInterface({ input: stream })
  lines.on('error', () => stream.destroy())
  lines.on('line', (line) => {
    try {
      receive(JSON.parse(line))
    } catch {
      stream.destroy()
    }
  })
  return {
    send(message: unknown) {
      if (!stream.destroyed) stream.write(`${JSON.stringify(message)}\n`)
    },
    close() {
      stream.destroy()
    },
  }
}

export function connectWindow(target: ControlTarget, receive: (message: unknown) => void, ended: () => void) {
  return new Promise<ReturnType<typeof windowStream>>((done, fail) => {
    const token = target.tokenFile && readToken(target.tokenFile)
    const req = request({
      socketPath: target.path,
      path: '/window',
      method: 'GET',
      timeout: 10000,
      headers: { Connection: 'Upgrade', Upgrade: WINDOW_PROTOCOL, ...(token ? { [CONTROL_TOKEN_HEADER]: token } : {}) },
    })
    req.once('upgrade', (_res, stream, head) => {
      stream.setTimeout(0)
      const port = windowStream(stream, receive, ended)
      if (head.length) stream.unshift(head)
      done(port)
    })
    req.once('response', (res) => {
      res.resume()
      fail(new Error(`HTTP ${res.statusCode}`))
    })
    req.once('timeout', () => req.destroy(new Error('timeout')))
    req.once('error', fail)
    req.end()
  })
}

export interface LocalWorkspace {
  instanceId?: string
  launchId?: string
  parentPid?: number
  pid: number
  port: number
  version: string
  executable: string | null
  prefix: string | null
  name: string
  fingerprint: string
  projects: string[]
  peers: string[]
}
