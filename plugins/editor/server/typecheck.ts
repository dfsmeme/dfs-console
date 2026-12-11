import { existsSync } from 'node:fs'
import { setPriority } from 'node:os'
import path from 'node:path'
import { copyOf } from '@dfs/contracts'
import { spawnCommand } from '@dfs/contracts/process'
import type { TypecheckResult, TypecheckStatus, TypeDiagnostic } from '../shared/api.ts'
import { typecheckCopy } from './copy/typecheck.ts'

export const TYPECHECK_DEBOUNCE_MS = 1000
export const MAX_DIAGNOSTICS = 500
export const TSC_ARGS = ['--noEmit', '--pretty', 'false']
const OUTPUT_LIMIT = 4_000_000
const CRASH_TAIL = 4000
const LOCATED = /^(.+?)\((\d+),(\d+)\): error (TS\d+): (.*)$/
const GLOBAL = /^error (TS\d+): (.*)$/
const ANSI_PATTERN = new RegExp(`${String.fromCharCode(27)}\\[[0-9;?]*[ -/]*[@-~]`, 'g')

export function parseTscOutput(output: string): TypeDiagnostic[] {
  const diagnostics: TypeDiagnostic[] = []
  for (const raw of output.split(/\r?\n/)) {
    const line = raw.replace(ANSI_PATTERN, '').trimEnd()
    const located = LOCATED.exec(line)
    if (located) {
      const [, file, row, column, code, message] = located
      diagnostics.push({ file, line: Number(row), column: Number(column), code, message })
      continue
    }
    const global = GLOBAL.exec(line)
    if (global) {
      diagnostics.push({ file: null, line: null, column: null, code: global[1], message: global[2] })
      continue
    }
    const last = diagnostics[diagnostics.length - 1]
    if (last && /^\s+\S/.test(line)) last.message += `\n${line.replace(/^ {2}/, '')}`
  }
  return diagnostics
}

export interface RunOutput {
  exitCode: number | null
  output: string
}

export type TscRunner = (tsc: string, cwd: string, signal: AbortSignal) => Promise<RunOutput>

export function classify(run: RunOutput): TypecheckResult['outcome'] {
  const diagnostics = parseTscOutput(run.output)
  if (diagnostics.length > 0) {
    return { kind: 'errors', total: diagnostics.length, diagnostics: diagnostics.slice(0, MAX_DIAGNOSTICS) }
  }
  if (run.exitCode === 0) return { kind: 'passed' }
  const tail = run.output.trim().slice(-CRASH_TAIL)
  return { kind: 'crashed', message: tail || copyOf(typecheckCopy).exitCode(run.exitCode) }
}

export const spawnTsc: TscRunner = (tsc, cwd, signal) =>
  new Promise((resolve) => {
    const child = spawnCommand(tsc, TSC_ARGS, { cwd, stdio: ['ignore', 'pipe', 'pipe'], signal })
    if (child.pid) {
      try {
        setPriority(child.pid, 10)
      } catch {}
    }
    let output = ''
    const collect = (chunk: Buffer) => {
      if (output.length < OUTPUT_LIMIT) output += chunk.toString('utf8')
    }
    child.stdout?.on('data', collect)
    child.stderr?.on('data', collect)
    child.on('error', (error) => resolve({ exitCode: null, output: `${output}\n${error.message}`.trim() }))
    child.on('close', (code) => resolve({ exitCode: code, output }))
  })

export function projectTsc(remotionDir: string) {
  const tsc = path.join(remotionDir, 'node_modules', '.bin', 'tsc')
  return existsSync(tsc) ? tsc : null
}

export const NO_TSC = (): string => copyOf(typecheckCopy).noTsc

export interface TypeCheckerOptions {
  cwd: string
  locate: () => string | null
  run?: TscRunner
  debounceMs?: number
  now?: () => number
  onStatus?: (status: TypecheckStatus) => void
}

export class TypeChecker {
  readonly #options: Required<Omit<TypeCheckerOptions, 'onStatus'>> & Pick<TypeCheckerOptions, 'onStatus'>
  #timer: ReturnType<typeof setTimeout> | null = null
  #running: Promise<void> | null = null
  #controller: AbortController | null = null
  #rerun = false
  #available = true
  #last: TypecheckResult | null = null
  #closed = false
  #idleWaiters: (() => void)[] = []

  constructor(options: TypeCheckerOptions) {
    this.#options = { run: spawnTsc, debounceMs: TYPECHECK_DEBOUNCE_MS, now: Date.now, ...options }
  }

  status(): TypecheckStatus {
    return {
      available: this.#available,
      unavailableReason: this.#available ? null : NO_TSC(),
      running: this.#running !== null,
      last: this.#last,
    }
  }

  schedule() {
    if (this.#closed) return
    if (this.#timer) clearTimeout(this.#timer)
    this.#timer = setTimeout(() => {
      this.#timer = null
      this.check()
    }, this.#options.debounceMs)
  }

  check() {
    if (this.#closed) return
    if (this.#running) {
      this.#rerun = true
      return
    }
    const tsc = this.#options.locate()
    this.#available = tsc !== null
    if (!tsc) {
      this.#emit()
      this.#settle()
      return
    }
    const controller = new AbortController()
    this.#controller = controller
    const startedAt = this.#options.now()
    this.#running = this.#options
      .run(tsc, this.#options.cwd, controller.signal)
      .catch((error: Error): RunOutput => ({ exitCode: null, output: error.message }))
      .then((output) => {
        if (controller.signal.aborted) return
        const finishedAt = this.#options.now()
        this.#last = { outcome: classify(output), finishedAt, durationMs: finishedAt - startedAt }
      })
      .finally(() => {
        this.#running = null
        this.#controller = null
        if (this.#rerun && !this.#closed) {
          this.#rerun = false
          this.check()
          return
        }
        this.#emit()
        this.#settle()
      })
    this.#emit()
  }

  whenIdle(): Promise<void> {
    if (this.#isIdle()) return Promise.resolve()
    return new Promise((resolve) => this.#idleWaiters.push(resolve))
  }

  close() {
    this.#closed = true
    if (this.#timer) clearTimeout(this.#timer)
    this.#timer = null
    this.#rerun = false
    this.#controller?.abort()
  }

  #isIdle() {
    return this.#running === null && this.#timer === null && !this.#rerun
  }

  #settle() {
    if (!this.#isIdle()) return
    const waiters = this.#idleWaiters
    this.#idleWaiters = []
    for (const resolve of waiters) resolve()
  }

  #emit() {
    this.#options.onStatus?.(this.status())
  }
}
