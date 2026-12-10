import { type ChildProcessWithoutNullStreams, spawn } from 'node:child_process'
import { StringDecoder } from 'node:string_decoder'
import { copyOf } from '@dfs/contracts'
import { piRpcCopy } from '../copy/agents/pi-rpc.ts'

type Env = Record<string, string | undefined>
export type PiRecord = Record<string, unknown>

export const PI_REQUEST_TIMEOUT_MS = 30_000
const KILL_GRACE_MS = 1_000
const STDERR_LINES = 40

export class PiRpcError extends Error {
  readonly command: string

  constructor(command: string, message: string) {
    super(message)
    this.command = command
  }
}

export interface PiHandlers {
  event(record: PiRecord): void
  ui(request: PiRecord): void
}

export interface PiProcess {
  request<T = unknown>(command: PiRecord, timeoutMs?: number): Promise<T>
  send(record: PiRecord): void
  exited: Promise<string>
  stop(): Promise<void>
}

interface Pending {
  command: string
  resolve: (value: unknown) => void
  reject: (error: Error) => void
  timer: NodeJS.Timeout | null
}

export function piLineSplitter(onLine: (line: string) => void) {
  let buffer = ''
  return (chunk: string) => {
    let start = 0
    for (;;) {
      const newline = chunk.indexOf('\n', start)
      if (newline < 0) {
        buffer += chunk.slice(start)
        return
      }
      const line = buffer + chunk.slice(start, newline)
      buffer = ''
      start = newline + 1
      const trimmed = line.endsWith('\r') ? line.slice(0, -1) : line
      if (trimmed) onLine(trimmed)
    }
  }
}

export class PiChannel {
  readonly #write: (line: string) => void
  readonly #handlers: PiHandlers
  readonly #pending = new Map<string, Pending>()
  #nextId = 1
  #closed: Error | null = null

  constructor(write: (line: string) => void, handlers: PiHandlers) {
    this.#write = write
    this.#handlers = handlers
  }

  request<T>(command: PiRecord, timeoutMs = PI_REQUEST_TIMEOUT_MS): Promise<T> {
    if (this.#closed) return Promise.reject(this.#closed)
    const id = `dfs-${this.#nextId++}`
    const name = typeof command.type === 'string' ? command.type : 'request'
    return new Promise<T>((resolve, reject) => {
      const pending: Pending = { command: name, resolve: resolve as (value: unknown) => void, reject, timer: null }
      if (timeoutMs > 0) {
        pending.timer = setTimeout(() => {
          this.#pending.delete(id)
          reject(new PiRpcError(name, copyOf(piRpcCopy).noResponse(name)))
        }, timeoutMs)
      }
      this.#pending.set(id, pending)
      this.send({ ...command, id })
    })
  }

  send(record: PiRecord) {
    if (this.#closed) return
    this.#write(`${JSON.stringify(record)}\n`)
  }

  receive(line: string) {
    let record: PiRecord
    try {
      record = JSON.parse(line) as PiRecord
    } catch {
      return
    }
    if (!record || typeof record !== 'object' || Array.isArray(record)) return
    if (record.type === 'response' && typeof record.id === 'string') {
      const pending = this.#pending.get(record.id)
      if (!pending) return
      this.#pending.delete(record.id)
      if (pending.timer) clearTimeout(pending.timer)
      if (record.success === true) pending.resolve(record.data)
      else
        pending.reject(
          new PiRpcError(pending.command, errorText(record.error) || copyOf(piRpcCopy).rejected(pending.command)),
        )
      return
    }
    if (record.type === 'extension_ui_request') {
      this.#handlers.ui(record)
      return
    }
    this.#handlers.event(record)
  }

  close(reason: Error) {
    if (this.#closed) return
    this.#closed = reason
    for (const pending of this.#pending.values()) {
      if (pending.timer) clearTimeout(pending.timer)
      pending.reject(reason)
    }
    this.#pending.clear()
  }
}

function errorText(value: unknown) {
  if (typeof value === 'string') return value
  if (value && typeof value === 'object' && typeof (value as PiRecord).message === 'string') {
    return (value as PiRecord).message as string
  }
  return ''
}

function signalGroup(pid: number | undefined, signal: NodeJS.Signals | 0) {
  if (!pid) return false
  try {
    process.kill(-pid, signal)
    return true
  } catch {
    return false
  }
}

export interface SpawnPiOptions {
  cwd: string
  env: Env
  handlers: PiHandlers
}

export function spawnPi(executable: string, args: string[], options: SpawnPiOptions): PiProcess {
  const child: ChildProcessWithoutNullStreams = spawn(executable, args, {
    cwd: options.cwd,
    env: options.env,
    stdio: ['pipe', 'pipe', 'pipe'],
    detached: true,
    windowsHide: true,
  })
  const stderr: string[] = []
  const channel = new PiChannel((line) => {
    if (child.stdin.writable) child.stdin.write(line)
  }, options.handlers)
  const decoder = new StringDecoder('utf8')
  const split = piLineSplitter((line) => channel.receive(line))
  child.stdout.on('data', (chunk: Buffer) => split(decoder.write(chunk)))
  child.stderr.setEncoding('utf8')
  child.stderr.on('data', (chunk: string) => {
    stderr.push(chunk)
    if (stderr.length > STDERR_LINES) stderr.splice(0, stderr.length - STDERR_LINES)
  })
  child.stdin.on('error', () => {})
  let gone = false
  const exited = new Promise<string>((resolve) => {
    const finish = (detail: string) => {
      gone = true
      const tail = stderr.join('').trim().split('\n').slice(-5).join('\n')
      channel.close(new Error(tail ? `${detail}: ${tail}` : detail))
      resolve(tail ? `${detail}: ${tail}` : detail)
    }
    child.once('error', (error) => finish(copyOf(piRpcCopy).startFailed(error.message)))
    child.once('exit', (code, signal) => finish(copyOf(piRpcCopy).exited(signal ?? code)))
  })
  const stop = async () => {
    if (gone) {
      signalGroup(child.pid, 'SIGKILL')
      return
    }
    if (!signalGroup(child.pid, 'SIGTERM')) child.kill('SIGTERM')
    const timer = new Promise<void>((resolve) => setTimeout(resolve, KILL_GRACE_MS).unref())
    await Promise.race([exited, timer])
    if (signalGroup(child.pid, 0)) signalGroup(child.pid, 'SIGKILL')
    if (!gone) child.kill('SIGKILL')
  }
  return {
    request: (command, timeoutMs) => channel.request(command, timeoutMs),
    send: (record) => channel.send(record),
    exited,
    stop,
  }
}
