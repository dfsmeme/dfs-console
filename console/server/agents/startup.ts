import { readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { AgentFailure } from '../../shared/api.ts'
import type { CodexProcess } from './codex-rpc.ts'

export interface StartupTiming {
  quietMs: number
  maxMs: number
  preparingMs: number
  pollMs: number
  respawnMs: number
}

export const STARTUP_TIMING: StartupTiming = {
  quietMs: 60_000,
  maxMs: 600_000,
  preparingMs: 5_000,
  pollMs: 2_000,
  respawnMs: 5_000,
}

export type StartupCause = 'quiet' | 'tooLong' | 'exited'

export class StartupError extends Error {
  readonly tail: string
  readonly why: StartupCause
  readonly settled: Promise<void>
  failure?: AgentFailure

  constructor(message: string, tail: string, cause: StartupCause, settled: Promise<void>) {
    super(message)
    this.tail = tail
    this.why = cause
    this.settled = settled
  }
}

export interface HandshakeOptions<P extends CodexProcess, T> {
  spawn: () => P
  request: (process: P) => Promise<T>
  activity?: () => string | null
  preparing?: (chunk: string) => boolean
  again?: (tail: string) => boolean
  onPreparing?: () => void
  timing?: Partial<StartupTiming>
  now?: () => number
}

type Attempt<T> =
  | { ok: true; result: T }
  | { ok: false; cause: StartupCause; tail: string; settled: Promise<void> }
  | { ok: false; error: Error; settled: Promise<void> }

function sleep(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, ms))
}

export async function handshake<P extends CodexProcess, T>(
  options: HandshakeOptions<P, T>,
): Promise<{ process: P; result: T }> {
  const timing = { ...STARTUP_TIMING, ...options.timing }
  const now = options.now ?? Date.now
  const begun = now()
  let preparing = false
  const markPreparing = () => {
    if (preparing) return
    preparing = true
    options.onPreparing?.()
  }
  for (;;) {
    const process = options.spawn()
    const outcome = await attempt(process, options, timing, now, begun, markPreparing)
    if (outcome.ok) return { process, result: outcome.result }
    if ('error' in outcome) throw outcome.error
    if (
      outcome.cause === 'exited' &&
      options.again?.(outcome.tail) &&
      now() - begun + timing.respawnMs < timing.maxMs
    ) {
      markPreparing()
      await sleep(timing.respawnMs)
      continue
    }
    throw new StartupError(outcome.tail, outcome.tail, outcome.cause, outcome.settled)
  }
}

function attempt<P extends CodexProcess, T>(
  process: P,
  options: HandshakeOptions<P, T>,
  timing: StartupTiming,
  now: () => number,
  begun: number,
  markPreparing: () => void,
): Promise<Attempt<T>> {
  return new Promise((resolve) => {
    let done = false
    let last = now()
    let stamp = options.activity?.() ?? null
    const tail = () => process.tail?.() ?? ''
    const exited = process.exited.then(() => undefined)
    const unsubscribe = process.onOutput?.((chunk) => {
      last = now()
      if (options.preparing?.(chunk)) markPreparing()
    })
    const finish = (value: Attempt<T>) => {
      if (done) return
      done = true
      clearInterval(timer)
      unsubscribe?.()
      resolve(value)
    }
    const timer = setInterval(() => {
      const next = options.activity?.() ?? null
      if (next !== stamp) {
        stamp = next
        last = now()
      }
      const at = now()
      if (at - begun >= timing.preparingMs) markPreparing()
      if (at - last >= timing.quietMs) finish({ ok: false, cause: 'quiet', tail: tail(), settled: abandon() })
      else if (at - begun >= timing.maxMs) finish({ ok: false, cause: 'tooLong', tail: tail(), settled: abandon() })
    }, timing.pollMs)
    const abandon = () => letGo(process, options, timing, exited)
    void process.exited.then(() => finish({ ok: false, cause: 'exited', tail: tail(), settled: Promise.resolve() }))
    options.request(process).then(
      (result) => finish({ ok: true, result }),
      (error: Error) => {
        setTimeout(() => {
          if (done) return
          finish({ ok: false, error, settled: abandon() })
        }, 50)
      },
    )
  })
}

function letGo<P extends CodexProcess, T>(
  process: P,
  options: HandshakeOptions<P, T>,
  timing: StartupTiming,
  exited: Promise<void>,
): Promise<void> {
  if (!process.end) {
    process.kill()
    return exited
  }
  process.end()
  return new Promise<void>((resolve) => {
    let last = Date.now()
    let stamp = options.activity?.() ?? null
    let stopped = false
    const unsubscribe = process.onOutput?.(() => {
      last = Date.now()
    })
    const timer = setInterval(() => {
      const next = options.activity?.() ?? null
      if (next !== stamp) {
        stamp = next
        last = Date.now()
      }
      if (Date.now() - last < timing.quietMs) return
      if (!stopped) {
        stopped = true
        last = Date.now()
        ;(process.terminate ?? process.kill)()
        return
      }
      finish()
    }, timing.pollMs)
    const finish = () => {
      clearInterval(timer)
      unsubscribe?.()
      resolve()
    }
    void exited.then(finish)
  })
}

export function folderStamp(dir: string): string | null {
  try {
    return readdirSync(dir)
      .sort()
      .map((name) => {
        try {
          const stat = statSync(join(dir, name))
          return `${name}:${stat.size}:${stat.mtimeMs}`
        } catch {
          return name
        }
      })
      .join('|')
  } catch {
    return null
  }
}
