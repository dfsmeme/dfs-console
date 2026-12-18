import { isDeepStrictEqual } from 'node:util'
import type { ToolFileWrite } from '@dfs/contracts'
import type { PluginRef, ThreadItem } from '../../shared/api.ts'

export type IntervalKind = 'agent' | 'owner'
export type PluginWriter = PluginRef & { writes?: readonly ToolFileWrite[] }

export interface Recording {
  points: string[]
  kinds: IntervalKind[]
  plugins: (PluginWriter | null)[]
  named: string[]
}

export type PluginOf = (item: ThreadItem) => PluginRef | null

interface ForwardedCall {
  plugin: PluginRef
  name: string
  args: unknown
  interval: { index: number; writes: readonly ToolFileWrite[] } | null
  matched: boolean
}

function matches(call: ForwardedCall, item: ThreadItem) {
  if (item.type !== 'tool' || item.status !== 'completed' || item.name !== call.name) return false
  try {
    return isDeepStrictEqual(JSON.parse(item.input || '{}'), call.args ?? {})
  } catch {
    return false
  }
}

export interface RecorderOptions {
  before: string
  snapshot: () => Promise<string>
  pluginOf?: PluginOf
  idleIntervalMs?: number
  marginMs?: number
  now?: () => number
}

export const IDLE_SNAPSHOT_MS = 1500
export const BUSY_MARGIN_MS = 1000
const KEPT_CANDIDATES = 3
const WRITER_TYPES: ReadonlySet<ThreadItem['type']> = new Set(['command', 'file_change', 'tool'])

export function isWriterItem(item: ThreadItem) {
  return WRITER_TYPES.has(item.type)
}

export function namedPaths(item: ThreadItem) {
  if (item.type !== 'file_change' || item.status === 'declined') return []
  return item.changes.flatMap((change) => [change.path, change.movePath ?? '']).filter(Boolean)
}

export class TurnRecorder {
  readonly #snapshot: () => Promise<string>
  readonly #idleMs: number
  readonly #marginMs: number
  readonly #now: () => number
  readonly #points: string[]
  readonly #kinds: IntervalKind[] = []
  readonly #plugins: Recording['plugins'] = []
  readonly #pluginOf: PluginOf
  readonly #writers = new Map<string, PluginRef | null>()
  readonly #forwarded = new Map<string, ForwardedCall>()
  readonly #conflicts = new Set<string>()
  #periodWriters: (PluginRef | null)[] = []
  readonly #running = new Set<string>()
  readonly #held = new Set<string>()
  readonly #named = new Map<string, string[]>()
  readonly #pending = new Set<Promise<void>>()
  #candidates: { tree: string; at: number }[] = []
  #busy = false
  #period = 0
  #timer: NodeJS.Timeout | null = null
  #degraded = false
  #finished = false

  constructor(options: RecorderOptions) {
    this.#snapshot = options.snapshot
    this.#idleMs = options.idleIntervalMs ?? IDLE_SNAPSHOT_MS
    this.#marginMs = options.marginMs ?? BUSY_MARGIN_MS
    this.#now = options.now ?? Date.now
    this.#pluginOf = options.pluginOf ?? (() => null)
    this.#points = [options.before]
    this.#scheduleIdle(this.#period)
  }

  get busy() {
    return this.#busy
  }

  item(itemId: string, item: ThreadItem, passive = false) {
    if (this.#finished) return
    const call = this.#forwarded.get(itemId)
    if (call) call.matched = matches(call, item)
    const writer = !passive && isWriterItem(item)
    if (!writer && !this.#running.has(itemId)) return
    if (item.type === 'file_change' && !this.#conflicts.has(itemId)) this.#named.set(itemId, namedPaths(item))
    if (!this.#writers.has(itemId)) this.#writers.set(itemId, this.#pluginOf(item))
    if (writer && 'status' in item && item.status === 'running') this.#running.add(itemId)
    else this.#running.delete(itemId)
    this.#update()
    if (this.#busy) this.#noteWriters()
  }

  toolConflict(itemId: string) {
    this.#conflicts.add(itemId)
    this.#named.delete(itemId)
  }

  overlap() {
    for (const id of this.#running) if (this.#forwarded.has(id)) this.toolConflict(id)
  }

  async trackToolCall(name: string, args: unknown, plugin: PluginRef, canWrite?: () => Promise<boolean>) {
    const running = [...this.#running].filter((id) => !this.#held.has(id))
    const id = running[0]
    if (this.#finished || !id || running.length !== 1 || this.#conflicts.has(id)) return null
    if (this.#forwarded.has(id)) {
      this.toolConflict(id)
      return null
    }
    const period = this.#period
    const call: ForwardedCall = { plugin, name, args, interval: null, matched: false }
    this.#forwarded.set(id, call)
    if (canWrite && !(await canWrite().catch(() => false))) return null
    if (this.#finished || this.#period !== period || this.#conflicts.has(id)) return null
    const before = await this.#snapshot().catch(() => null)
    if (!before || this.#finished || this.#period !== period || this.#conflicts.has(id)) return null
    this.#push(before, 'agent')
    return async (writes: readonly ToolFileWrite[]) => {
      if (!writes.length || this.#finished || this.#period !== period || this.#conflicts.has(id)) return
      await this.#track(
        this.#snapshot().then((tree) => {
          call.interval = { index: this.#plugins.length, writes }
          this.#push(tree, 'agent')
        }),
      )
    }
  }

  hold(itemId: string, held: boolean) {
    if (this.#finished) return
    if (held) this.#held.add(itemId)
    else this.#held.delete(itemId)
    this.#update()
    if (this.#busy) this.#noteWriters()
  }

  #noteWriters() {
    let count = 0
    for (const itemId of this.#running) {
      if (this.#held.has(itemId)) continue
      count++
      const writer = this.#writers.get(itemId) ?? null
      if (!this.#periodWriters.some((known) => known?.id === writer?.id)) this.#periodWriters.push(writer)
    }
    if (count > 1) this.overlap()
  }

  #periodPlugin() {
    const [only, ...rest] = this.#periodWriters
    return only && !rest.length ? only : null
  }

  #isBusy() {
    for (const itemId of this.#running) if (!this.#held.has(itemId)) return true
    return false
  }

  #update() {
    const busy = this.#isBusy()
    if (busy === this.#busy) return
    this.#busy = busy
    this.#period++
    this.#clearTimer()
    if (busy) {
      const limit = this.#now() - this.#marginMs
      const chosen = this.#candidates.findLast((candidate) => candidate.at <= limit)
      if (chosen) this.#push(chosen.tree, 'owner')
      this.#candidates = []
      this.#periodWriters = []
      return
    }
    const period = this.#period
    const plugin = this.#periodPlugin()
    this.#track(
      this.#snapshot().then((tree) => {
        this.#push(tree, 'agent', plugin)
        if (period === this.#period && !this.#finished) this.#scheduleIdle(period)
      }),
    )
  }

  #push(tree: string, kind: IntervalKind, plugin: PluginRef | null = null) {
    this.#points.push(tree)
    this.#kinds.push(kind)
    this.#plugins.push(plugin)
  }

  #track(work: Promise<void>) {
    const tracked: Promise<void> = work
      .catch(() => {
        this.#degraded = true
      })
      .finally(() => this.#pending.delete(tracked))
    this.#pending.add(tracked)
    return tracked
  }

  #clearTimer() {
    if (this.#timer) clearTimeout(this.#timer)
    this.#timer = null
  }

  #scheduleIdle(period: number) {
    this.#timer = setTimeout(() => {
      this.#timer = null
      if (period !== this.#period || this.#finished) return
      this.#track(
        this.#snapshot().then((tree) => {
          if (period !== this.#period || this.#finished) return
          this.#candidates.push({ tree, at: this.#now() })
          if (this.#candidates.length > KEPT_CANDIDATES) this.#candidates.shift()
          this.#scheduleIdle(period)
        }),
      )
    }, this.#idleMs)
    this.#timer.unref()
  }

  async settle() {
    while (this.#pending.size) await Promise.all([...this.#pending])
  }

  async finish(): Promise<Recording> {
    const lastKind: IntervalKind = this.#busy ? 'agent' : 'owner'
    const lastPlugin = this.#busy ? this.#periodPlugin() : null
    this.#finished = true
    this.#period++
    this.#clearTimer()
    await this.settle()
    const after = await this.#snapshot()
    const named = [...new Set([...this.#named.values()].flat())]
    if (this.#degraded) return { points: [this.#points[0], after], kinds: ['agent'], plugins: [null], named }
    for (const [id, call] of this.#forwarded) {
      if (call.interval && call.matched && !this.#conflicts.has(id))
        this.#plugins[call.interval.index] = { ...call.plugin, writes: call.interval.writes }
    }
    this.#push(after, lastKind, lastPlugin)
    return { points: [...this.#points], kinds: [...this.#kinds], plugins: [...this.#plugins], named }
  }

  cancel() {
    this.#finished = true
    this.#period++
    this.#clearTimer()
  }
}
