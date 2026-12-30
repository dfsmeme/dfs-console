import { isDeepStrictEqual } from 'node:util'
import { copyOf, withDetail } from '@dfs/contracts'
import { tailnetCopy } from './copy/tailnet.ts'
import type { Database } from './db.ts'
import { httpsPort, type localPorts } from './serve-ports.ts'
import {
  inspectTailscale,
  removeTailscaleServe,
  SERVE_PORT,
  setupTailscaleServe,
  spawnTailscale,
  TailscaleCommandError,
  type TailscaleProblem,
  type TailscaleResult,
  type TailscaleRunner,
  type UnserveOutcome,
} from './tailscale.ts'

export type TailnetProblem = TailscaleProblem | 'failed' | 'not-published' | 'still-served'

export type TailnetState =
  | { kind: 'off' }
  | { kind: 'busy'; enabling: boolean }
  | { kind: 'on'; url: string }
  | { kind: 'problem'; reason: TailnetProblem; message: string; suggestion?: number }

export function refuseTailscale(): TailscaleRunner {
  return async () => {
    throw new TailscaleCommandError('spawn', copyOf(tailnetCopy).envOff)
  }
}

export type ServeMark = 'published' | 'removing' | 'checking'

interface PortState {
  port: number
  pending: number | null
}

export function savedPorts(db: Database): PortState {
  const row = db.prepare("SELECT value FROM preferences WHERE key='tailnetPorts'").get() as
    | { value: string }
    | undefined
  if (!row) return { port: SERVE_PORT, pending: null }
  const { port, pending } = JSON.parse(row.value)
  if (
    !httpsPort.safeParse(port).success ||
    !(pending === null || (httpsPort.safeParse(pending).success && pending !== port))
  )
    throw new Error(copyOf(tailnetCopy).invalid)
  return { port, pending }
}

export interface ServeMarkStore {
  ports?: () => PortState
  savePorts?: (state: PortState) => void
  read(): ServeMark | null
  write(mark: ServeMark | null): void
}

const SERVE_MARK_KEY = 'tailnetServe'
const SERVE_MARKS: readonly unknown[] = ['published', 'removing', 'checking'] satisfies ServeMark[]

export function serveMarkStore(db: Database): ServeMarkStore {
  return {
    ports: () => savedPorts(db),
    savePorts: (state) =>
      db
        .prepare(
          "INSERT INTO preferences (key,value) VALUES ('tailnetPorts',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        )
        .run(JSON.stringify(state)),
    read: () => {
      const row = db.prepare('SELECT value FROM preferences WHERE key = ?').get(SERVE_MARK_KEY) as
        | { value: string }
        | undefined
      return SERVE_MARKS.includes(row?.value) ? (row?.value as ServeMark) : null
    },
    write: (mark) => {
      if (mark === null) db.prepare('DELETE FROM preferences WHERE key = ?').run(SERVE_MARK_KEY)
      else
        db.prepare(
          'INSERT INTO preferences (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
        ).run(SERVE_MARK_KEY, mark)
    },
  }
}

export interface TailnetOptions {
  run: TailscaleRunner
  ports?: typeof localPorts
  localPort: number
  allowed?: boolean
  marks?: ServeMarkStore
  platform?: NodeJS.Platform
}

export const FIRST_CHECK_MS = 5_000
export const SLOWEST_CHECK_MS = 5 * 60_000
export const ADDRESS_WATCH_MS = 10_000

const NOT_READY = new Set<TailscaleProblem>(['missing', 'not-running', 'no-dns-name', 'https-disabled'])

export class Tailnet {
  readonly #options: TailnetOptions
  readonly #listeners = new Set<(state: TailnetState) => void>()
  #state: TailnetState = { kind: 'off' }
  #ports: PortState
  #desired = false
  #applied: boolean | null = false
  #mark: ServeMark | null
  #applyWanted = false
  #checkWanted = false
  #serveWhenReady = false
  #draining: Promise<void> | null = null
  #timer: NodeJS.Timeout | undefined
  #nextCheckMs = FIRST_CHECK_MS
  #lastLookAt = 0

  constructor(options: TailnetOptions) {
    this.#options = options
    this.#ports = options.marks?.ports?.() ?? { port: SERVE_PORT, pending: null }
    this.#mark = options.marks?.read() ?? null
  }

  get state() {
    return this.#state
  }

  get portInfo() {
    const { port, pending } = this.#ports
    return {
      port,
      locked: this.#options.allowed === false,
      suggestion: this.#state.kind === 'problem' ? this.#state.suggestion : undefined,
      warning: pending ? copyOf(tailnetCopy).pending(pending) : undefined,
    }
  }

  #save(port: number, pending: number | null) {
    this.#options.marks?.savePorts?.({ port, pending })
    this.#ports = { port, pending }
  }

  async #cleanup() {
    const { port, pending } = this.#ports
    if (pending === null) return
    if ((await removeTailscaleServe({ ...this.#options, port: pending })) === 'gone') {
      this.#save(port, null)
      this.#set(this.#state)
    }
  }

  async changePort(port: number, expected: number) {
    const copy = copyOf(tailnetCopy)
    if (!httpsPort.safeParse(port).success) return { error: copy.invalid }
    if (this.#options.allowed === false) return { error: copy.envOff }
    if (this.#draining || expected !== this.#ports.port || this.#removing) return { error: copy.changed }
    let result: { error?: string; suggestion?: number } = {}
    this.#draining = this.#drainLater(async () => {
      try {
        result = await this.#switchPort(port, expected)
      } catch {
        result = { error: copy.failed }
      }
    })
    await this.#draining
    return result
  }

  async #switchPort(port: number, expected: number) {
    const copy = copyOf(tailnetCopy)
    await this.#cleanup()
    if (this.#ports.pending) return { error: copy.pending(this.#ports.pending) }
    if (this.#removing) return { error: copy.changed }
    if (!this.#desired) {
      this.#save(port, null)
      this.#set(this.#state)
      return {}
    }
    const next = await setupTailscaleServe(
      {
        ...this.#options,
        port,
        beforeWrite: () => {
          if (port !== expected) this.#save(expected, port)
        },
      },
      () => this.#desired,
    )
    if (!next.ok || !next.published || !this.#desired) {
      await this.#cleanup()
      this.#checkWanted = true
      return next.ok ? { error: copy.changed } : { error: next.message, suggestion: next.suggestion }
    }
    const retire = port !== expected && this.#mark === 'published'
    this.#save(port, retire ? expected : null)
    this.#remember('published')
    this.#serveWhenReady = false
    this.#applied = true
    this.#set(tailnetStateOf(next))
    await this.#cleanup()
    return {}
  }

  onChange(listener: (state: TailnetState) => void) {
    this.#listeners.add(listener)
    return () => {
      this.#listeners.delete(listener)
    }
  }

  apply(enabled: boolean) {
    this.#desired = enabled
    const served = this.#mark === 'published' || this.#mark === 'removing'
    if (enabled) this.#remember(served ? 'published' : null)
    else if (this.#applied !== false || this.#mark) {
      this.#remember(served ? 'removing' : 'checking')
      this.#applied = null
    }
    if (this.#options.allowed === false) {
      if (this.#removing) this.#set(stillServed(copyOf(tailnetCopy).removeEnvOff, this.#ports.port))
      return Promise.resolve()
    }
    this.#applyWanted = true
    return this.#startDraining()
  }

  get #removing() {
    return this.#mark === 'removing' || this.#mark === 'checking'
  }

  get #watching() {
    return this.#desired || this.#removing || this.#ports.pending !== null
  }

  #remember(mark: ServeMark | null) {
    if (mark === this.#mark) return
    this.#mark = mark
    this.#options.marks?.write(mark)
  }

  check() {
    if (!this.#watching || this.#options.allowed === false) return
    this.#nextCheckMs = FIRST_CHECK_MS
    if (this.#draining) return
    if (performance.now() - this.#lastLookAt < FIRST_CHECK_MS) this.#scheduleCheck()
    else this.#checkNow()
  }

  #checkNow() {
    this.#checkWanted = true
    void this.#startDraining()
  }

  #scheduleCheck() {
    clearTimeout(this.#timer)
    if (!this.#watching) return
    this.#timer = setTimeout(() => this.#checkNow(), this.#nextCheckMs)
    this.#timer.unref()
    this.#nextCheckMs = Math.min(this.#nextCheckMs * 2, SLOWEST_CHECK_MS)
  }

  #startDraining() {
    this.#draining ??= this.#drainLater()
    return this.#draining
  }

  async #drainLater(change?: () => Promise<void>) {
    clearTimeout(this.#timer)
    await null
    try {
      if (change) await change()
      await this.#drain()
    } finally {
      this.#draining = null
      this.#lastLookAt = performance.now()
      this.#scheduleCheck()
    }
  }

  #set(state: TailnetState) {
    this.#state = state
    this.#nextCheckMs = FIRST_CHECK_MS
    for (const listener of this.#listeners) listener(state)
  }

  async #drain() {
    while (this.#applyWanted || this.#checkWanted) {
      const switching = this.#applyWanted && this.#applied !== this.#desired
      const checking = this.#checkWanted && this.#watching
      this.#applyWanted = false
      this.#checkWanted = false
      if (this.#ports.pending) await this.#cleanup()
      if (switching) await this.#switch(this.#desired)
      else if (checking) await this.#recheck()
    }
  }

  async #switch(target: boolean) {
    this.#set({ kind: 'busy', enabling: target })
    this.#serveWhenReady = target
    this.#applied = null
    const next = await this.#attempt(target)
    this.#applied = next.kind === 'problem' ? null : target
    this.#set(next)
    if (this.#desired === target) this.#applyWanted = false
  }

  async #recheck() {
    const target = this.#desired
    const next = await this.#attempt(target)
    if (this.#desired !== target) return
    this.#applied = next.kind === 'problem' ? null : target
    if (!isDeepStrictEqual(next, this.#state)) this.#set(next)
  }

  async #attempt(target: boolean): Promise<TailnetState> {
    try {
      return await (target ? this.#publish() : this.#unpublish())
    } catch (error) {
      const copy = copyOf(tailnetCopy)
      const detail = (error as Error).message
      if (!target) return stillServed(withDetail(copy.removeUnreadable, detail), this.#ports.port)
      return { kind: 'problem', reason: 'failed', message: withDetail(copy.failed, detail) }
    }
  }

  async #publish(): Promise<TailnetState> {
    const result = await setupTailscaleServe(
      { ...this.#options, port: this.#ports.port },
      () => this.#desired && this.#serveWhenReady,
    )
    if (result.ok || result.problem === 'port-occupied') {
      this.#serveWhenReady = false
      if (this.#desired) this.#remember(result.ok && result.published ? 'published' : null)
    } else if (NOT_READY.has(result.problem)) this.#serveWhenReady = true
    return tailnetStateOf(result)
  }

  async #unpublish(): Promise<TailnetState> {
    const outcome = await removeTailscaleServe({ ...this.#options, port: this.#ports.port })
    if (outcome === 'gone' || (outcome === 'missing' && this.#mark === 'checking')) {
      this.#remember(null)
      return { kind: 'off' }
    }
    return stillServed(removalReason(outcome), this.#ports.port)
  }
}

function removalReason(outcome: Exclude<UnserveOutcome, 'gone'>) {
  const copy = copyOf(tailnetCopy)
  switch (outcome) {
    case 'missing':
      return copy.removeMissing
    case 'not-running':
      return copy.removeNotRunning
    case 'unreadable':
      return copy.removeUnreadable
    case 'failed':
      return copy.removeFailed
  }
}

function stillServed(reason: string, port: number): TailnetState {
  return { kind: 'problem', reason: 'still-served', message: copyOf(tailnetCopy).stillServed(reason, port) }
}

export function watchAddresses(
  read: () => { lan: string[]; tailnet: string[] },
  changed: (tailnetChanged: boolean) => void,
) {
  let known = read()
  const timer = setInterval(() => {
    const now = read()
    const tailnetChanged = !isDeepStrictEqual(now.tailnet, known.tailnet)
    if (!tailnetChanged && isDeepStrictEqual(now.lan, known.lan)) return
    known = now
    changed(tailnetChanged)
  }, ADDRESS_WATCH_MS)
  timer.unref()
  return () => clearInterval(timer)
}

export function tailnetStateOf(result: TailscaleResult | undefined): TailnetState {
  if (!result) return { kind: 'off' }
  if (!result.ok)
    return { kind: 'problem', reason: result.problem, message: result.message, suggestion: result.suggestion }
  if (!result.published) return { kind: 'problem', reason: 'not-published', message: copyOf(tailnetCopy).notPublished }
  return { kind: 'on', url: result.url }
}

export async function readTailnet(enabled: boolean, localPort: number, port = SERVE_PORT): Promise<TailnetState> {
  if (!enabled) return { kind: 'off' }
  return tailnetStateOf(await inspectTailscale({ run: spawnTailscale(), localPort, port }))
}
