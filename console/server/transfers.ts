import { randomBytes } from 'node:crypto'
import type { AssetTransferView } from '../shared/api.ts'

const KEEP_DONE_MS = 3000
const KEEP_ENDED_MS = 60_000
const PUBLISH_MS = 500

interface Entry {
  view: AssetTransferView
  stop: (() => void) | null
  timer: ReturnType<typeof setTimeout> | null
}

export interface TransferHandle {
  id: string
  progress(bytes: number): void
  done(): void
  fail(error: string): void
  stopped(): void
  readonly stopRequested: boolean
}

export class Transfers {
  readonly #entries = new Map<string, Entry>()
  readonly #publish: (threadId: string, transfers: AssetTransferView[]) => void
  readonly #pending = new Map<string, ReturnType<typeof setTimeout>>()
  readonly #now: () => number

  constructor(publish: (threadId: string, transfers: AssetTransferView[]) => void, now: () => number = Date.now) {
    this.#publish = publish
    this.#now = now
  }

  list(threadId: string): AssetTransferView[] {
    return [...this.#entries.values()].filter((entry) => entry.view.threadId === threadId).map((entry) => entry.view)
  }

  #changed(threadId: string, now = false) {
    if (this.#pending.has(threadId) && !now) return
    const existing = this.#pending.get(threadId)
    if (existing) clearTimeout(existing)
    const fire = () => {
      this.#pending.delete(threadId)
      this.#publish(threadId, this.list(threadId))
    }
    if (now) return fire()
    const timer = setTimeout(fire, PUBLISH_MS)
    timer.unref?.()
    this.#pending.set(threadId, timer)
  }

  #end(entry: Entry, state: AssetTransferView['state'], error: string | null) {
    if (entry.view.state !== 'running') return
    entry.view = { ...entry.view, state, error, at: this.#now() }
    entry.stop = null
    entry.timer = setTimeout(
      () => {
        this.#entries.delete(entry.view.id)
        this.#changed(entry.view.threadId, true)
      },
      state === 'done' ? KEEP_DONE_MS : KEEP_ENDED_MS,
    )
    entry.timer.unref?.()
    this.#changed(entry.view.threadId, true)
  }

  start(input: {
    threadId: string
    name: string
    kind: AssetTransferView['kind']
    to: string
    total: number
    bytes?: number
    stop: () => void
  }): TransferHandle {
    const id = `trf_${randomBytes(9).toString('base64url')}`
    const entry: Entry = {
      view: {
        id,
        threadId: input.threadId,
        name: input.name,
        kind: input.kind,
        to: input.to,
        bytes: input.bytes ?? 0,
        total: input.total,
        state: 'running',
        error: null,
        at: this.#now(),
      },
      stop: input.stop,
      timer: null,
    }
    this.#entries.set(id, entry)
    this.#changed(input.threadId, true)
    let stopRequested = false
    entry.stop = () => {
      stopRequested = true
      input.stop()
    }
    return {
      id,
      progress: (bytes) => {
        if (entry.view.state !== 'running') return
        entry.view = { ...entry.view, bytes: Math.min(entry.view.total, Math.max(0, bytes)) }
        this.#changed(input.threadId)
      },
      done: () => this.#end(entry, 'done', null),
      fail: (error) => this.#end(entry, 'failed', error),
      stopped: () => this.#end(entry, 'stopped', null),
      get stopRequested() {
        return stopRequested
      },
    }
  }

  stop(id: string, allowed?: (threadId: string) => boolean) {
    const entry = this.#entries.get(id)
    if (!entry?.stop || (allowed && !allowed(entry.view.threadId))) return false
    entry.stop()
    return true
  }

  running() {
    return [...this.#entries.values()].filter((entry) => entry.view.state === 'running').length
  }
}

const REPORT_SILENCE_MS = 30_000

export interface ReportedTransfer {
  threadId: string
  id?: string | undefined
  name: string
  total: number
  bytes: number
  state: AssetTransferView['state']
  error: string | null
}

export function reportedTransfers(transfers: Pick<Transfers, 'start'>, silenceMs = REPORT_SILENCE_MS) {
  interface Open {
    owner: string
    handle: TransferHandle
    timer: ReturnType<typeof setTimeout> | null
  }
  const open = new Map<string, Open>()
  const close = (id: string) => {
    const entry = open.get(id)
    if (entry?.timer) clearTimeout(entry.timer)
    open.delete(id)
  }
  return (owner: string, report: ReportedTransfer): { id: string; stop: boolean } | null => {
    let entry = report.id ? open.get(report.id) : undefined
    if (report.id && (!entry || entry.owner !== owner)) return null
    if (!entry) {
      if (report.state !== 'running') return null
      const handle = transfers.start({
        threadId: report.threadId,
        name: report.name,
        kind: 'project',
        to: '',
        total: report.total,
        bytes: report.bytes,
        stop: () => {},
      })
      const created: Open = { owner, handle, timer: null }
      entry = created
      open.set(handle.id, created)
    }
    const { handle } = entry
    if (entry.timer) clearTimeout(entry.timer)
    entry.timer = null
    if (report.state === 'running') {
      handle.progress(report.bytes)
      entry.timer = setTimeout(() => {
        handle.fail('')
        open.delete(handle.id)
      }, silenceMs)
      entry.timer.unref?.()
      return { id: handle.id, stop: handle.stopRequested }
    }
    if (report.state === 'done') handle.done()
    else if (report.state === 'stopped') handle.stopped()
    else handle.fail(report.error ?? '')
    close(handle.id)
    return { id: handle.id, stop: handle.stopRequested }
  }
}
