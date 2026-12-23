import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import { createInterface } from 'node:readline'
import { copyOf } from '@dfs/contracts'
import { isWindows, killChildTree, spawnCommand } from '@dfs/contracts/process'
import { codexRpcCopy } from '../copy/agents/codex-rpc.ts'
import { ProcessExitedError } from './failure.ts'

export type RequestId = string | number

export interface RpcError {
  code: number
  message: string
  data?: unknown
}

export class CodexRpcError extends Error {
  readonly code: number
  readonly data: unknown

  constructor(error: RpcError) {
    super(error.message)
    this.code = error.code
    this.data = error.data
  }
}

export interface RpcHandlers {
  notification(method: string, params: unknown): void
  request(method: string, params: unknown, id: RequestId): Promise<unknown>
}

interface Pending {
  method: string
  resolve: (value: unknown) => void
  reject: (error: Error) => void
}

export const METHOD_NOT_FOUND = -32601

export class JsonLineRpc {
  readonly #write: (line: string) => void
  readonly #handlers: RpcHandlers
  readonly #pending = new Map<string, Pending>()
  readonly #envelope: Record<string, string>
  #nextId = 1
  #closed: Error | null = null

  constructor(write: (line: string) => void, handlers: RpcHandlers, options: { jsonrpc?: boolean } = {}) {
    this.#write = write
    this.#handlers = handlers
    this.#envelope = options.jsonrpc ? { jsonrpc: '2.0' } : {}
  }

  request<T>(method: string, params?: unknown, onResult?: (value: T) => void): Promise<T> {
    if (this.#closed) return Promise.reject(this.#closed)
    const id = this.#nextId++
    return new Promise<T>((resolve, reject) => {
      this.#pending.set(String(id), {
        method,
        resolve(value) {
          try {
            onResult?.(value as T)
            resolve(value as T)
          } catch (error) {
            reject(error)
          }
        },
        reject,
      })
      this.#send({ id, method, ...(params === undefined ? {} : { params }) })
    })
  }

  sampleThread(params: Record<string, unknown>) {
    const requestId = this.#nextId
    const result = this.request<{ sourceTurnId: string; text: string | null } | null>('thread/sample', params)
    const cancel = () => {
      const pending = this.#pending.get(String(requestId))
      if (!pending) return
      this.#pending.delete(String(requestId))
      pending.resolve(null)
      void this.request('thread/sample/cancel', { requestId }).catch(() => {})
    }
    return { result, cancel }
  }

  notify(method: string, params?: unknown) {
    if (this.#closed) return
    this.#send({ method, ...(params === undefined ? {} : { params }) })
  }

  #send(message: Record<string, unknown>) {
    this.#write(`${JSON.stringify({ ...this.#envelope, ...message })}\n`)
  }

  receive(line: string) {
    const trimmed = line.trim()
    if (!trimmed) return
    let message: Record<string, unknown>
    try {
      message = JSON.parse(trimmed) as Record<string, unknown>
    } catch {
      return
    }
    if (!message || typeof message !== 'object') return
    const id = message.id as RequestId | undefined
    const method = typeof message.method === 'string' ? message.method : undefined
    if (method && id !== undefined) {
      void this.#answer(id, method, message.params)
      return
    }
    if (method) {
      this.#handlers.notification(method, message.params)
      return
    }
    if (id === undefined) return
    const pending = this.#pending.get(String(id))
    if (!pending) return
    this.#pending.delete(String(id))
    if (message.error) pending.reject(new CodexRpcError(message.error as RpcError))
    else pending.resolve(message.result)
  }

  async #answer(id: RequestId, method: string, params: unknown) {
    try {
      const result = await this.#handlers.request(method, params, id)
      if (!this.#closed) this.#send({ id, result })
    } catch (error) {
      if (this.#closed) return
      const rpc = error instanceof CodexRpcError ? error : null
      this.#send({ id, error: { code: rpc?.code ?? -32603, message: (error as Error).message } })
    }
  }

  close(reason: Error) {
    if (this.#closed) return
    this.#closed = reason
    for (const pending of this.#pending.values()) pending.reject(reason)
    this.#pending.clear()
  }
}

export interface CodexProcess {
  rpc: JsonLineRpc
  exited: Promise<string>
  closed?: Promise<void>
  kill: () => void
  forceKill?: () => void
  tail?: (lines?: number) => string
  onOutput?: (listener: (chunk: string) => void) => () => void
  end?: () => void
  terminate?: () => void
}

export function processReleased(process: CodexProcess): Promise<unknown> {
  return process.closed ?? process.exited
}

export const STDERR_TAIL_LINES = 5

const ANSI_COLOR = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g')

export function stderrTail(chunks: readonly string[], lines = STDERR_TAIL_LINES) {
  return chunks
    .join('')
    .replace(ANSI_COLOR, '')
    .trim()
    .split('\n')
    .map((line) => line.trimEnd())
    .filter(Boolean)
    .slice(-lines)
    .join('\n')
}

export function spawnAppServer(
  executable: string,
  env: Record<string, string | undefined>,
  handlers: RpcHandlers,
  args: string[] = ['app-server'],
  cwd?: string,
): CodexProcess {
  return spawnJsonRpc(executable, env, handlers, args, { name: 'codex app-server', cwd })
}

export function spawnJsonRpc(
  executable: string,
  env: Record<string, string | undefined>,
  handlers: RpcHandlers,
  args: string[],
  options: { name: string; jsonrpc?: boolean; cwd?: string },
): CodexProcess {
  const child = spawnCommand(executable, args, {
    env,
    stdio: ['pipe', 'pipe', 'pipe'],
    cwd: options.cwd,
  }) as ChildProcessWithoutNullStreams
  const stderr: string[] = []
  const listeners = new Set<(chunk: string) => void>()
  const rpc = new JsonLineRpc(
    (line) => {
      if (child.stdin.writable) child.stdin.write(line)
    },
    handlers,
    { jsonrpc: options.jsonrpc },
  )
  createInterface({ input: child.stdout }).on('line', (line) => rpc.receive(line))
  child.stderr.setEncoding('utf8')
  child.stderr.on('data', (chunk: string) => {
    stderr.push(chunk)
    if (stderr.length > 40) stderr.splice(0, stderr.length - 40)
    for (const listener of listeners) listener(chunk)
  })
  child.stdin.on('error', () => {})
  const exited = new Promise<string>((resolve) => {
    const finish = (detail: string) => {
      const tail = stderrTail(stderr)
      rpc.close(new ProcessExitedError(tail ? `${detail}: ${tail}` : detail))
      resolve(tail)
    }
    child.once('error', (error) => finish(copyOf(codexRpcCopy).startFailed(options.name, error.message)))
    child.once('exit', (code, signal) => finish(copyOf(codexRpcCopy).exited(options.name, signal ?? code)))
  })
  const closed = new Promise<void>((resolve) => {
    child.once('error', () => child.pid === undefined && resolve())
    child.once('close', () => resolve())
  })
  return {
    rpc,
    exited,
    closed,
    kill: () => (isWindows() && killChildTree(child, 'SIGTERM')) || child.kill('SIGTERM'),
    forceKill: () => child.kill('SIGKILL'),
    tail: (lines) => stderrTail(stderr, lines),
    onOutput: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    end: () => {
      if (child.stdin.writable) child.stdin.end()
    },
    terminate: () => (isWindows() && killChildTree(child, 'SIGTERM', { force: false })) || child.kill('SIGTERM'),
  }
}
