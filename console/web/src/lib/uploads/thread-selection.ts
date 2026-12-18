import { batchTarget, type UploadSnapshot } from '@dfs/ui/lib/upload-center'
import {
  ACTIVE_PREFIX,
  CHOICES_KEY,
  choiceStorage,
  forgetChoice,
  holdRemoval,
  LEGACY_KEY,
  loadChoices,
  pendingRemovals,
  removalWorker,
  reserveChoices,
  selectionKey,
} from './choice-store'

export interface UploadChoice {
  batchId: string
  id: string
  selectionId?: string
}

export function threadChoices(snapshot: UploadSnapshot, threads: readonly string[]) {
  const result = new Map<string, string>()
  for (const batch of snapshot.batches) {
    const target = batchTarget(batch)
    if (target?.kind !== 'thread' || !target.selectionIds || !threads.includes(target.threadKey)) continue
    for (const item of snapshot.items[batch.id] ?? []) {
      const selectionId = target.selectionIds[item.ordinal]
      if (selectionId && item.batchId === batch.id) result.set(`${batch.id}:${item.id}`, selectionId)
    }
  }
  if (snapshot.held.length) {
    const held = new Set(
      snapshot.held
        .filter(({ target }) => target.kind === 'thread' && threads.includes(target.threadKey))
        .map(({ id }) => id),
    )
    for (const item of Object.values(snapshot.local))
      if (item.selectionId && held.has(item.batchId)) result.set(`${item.batchId}:${item.id}`, item.selectionId)
  }
  return result
}

type Removal = {
  project: string | null
  alias: string
  storage: ReturnType<typeof choiceStorage>
  writing?: Promise<void>
  failed: boolean
  release?: () => void
}

function receivedRemoval(key: string): Removal | undefined {
  try {
    const [project, batch, id] = JSON.parse(key)
    if (
      (project === null || typeof project === 'string') &&
      (batch === null || typeof batch === 'string') &&
      typeof id === 'string' &&
      selectionKey(project, batch, id) === key
    )
      return { project, alias: key, storage: batch === null ? choiceStorage(id) : null, failed: true }
  } catch {}
}

type Registration = { project: string | null; thread: string; known: Set<string> }

export class ThreadSelection {
  #choices?: Awaited<ReturnType<typeof loadChoices>>
  #removed = new Set<string>()
  #refresh: Promise<void> = Promise.resolve()
  #revision = 0
  #pending = new Map<string, Removal>()
  #channel?: BroadcastChannel
  #worker = removalWorker()

  #registering = new Set<Registration>()
  #listeners = new Set<() => void>()
  #removalListeners = new Set<(failed?: string | null) => void>()
  #current = this.includes.bind(this)

  constructor() {
    if (typeof window === 'undefined') return
    this.#channel = new BroadcastChannel(CHOICES_KEY)
    this.#channel.onmessage = ({ data }) => {
      if (data?.request) {
        for (const [removed, entry] of this.#pending) if (entry.failed) this.#channel?.postMessage({ removed })
      } else if (typeof data?.removed === 'string') {
        const key = data.removed
        if (!this.#receive(key)) return
        this.#removedChanged()
        void this.#refreshChoices(false).then(() => {
          if (this.#pending.has(key)) void this.sync()
        })
      } else void this.#refreshChoices(false)
    }
    this.#channel.postMessage({ request: true })
    if (this.#worker) void this.#refreshChoices(false)
    window.addEventListener('pageshow', ({ persisted }) => {
      if (!persisted) return
      this.#channel?.postMessage({ request: true })
      void this.sync()
    })
    window.addEventListener('focus', () => {
      if (this.#pending.size) void this.sync()
    })
    window.addEventListener('beforeunload', (event) => {
      if (!this.#pending.size) return
      void this.sync()
      event.preventDefault()
      event.returnValue = true
    })
    window.addEventListener('storage', ({ key }) => {
      if (key?.startsWith(ACTIVE_PREFIX)) {
        this.#removedChanged()
        if (this.#pending.size) void this.#refreshChoices(false)
      } else if (key === CHOICES_KEY || key === LEGACY_KEY || key === null) void this.#refreshChoices(false)
    })
  }

  subscribe = (listener: () => void) => {
    this.#listeners.add(listener)
    return () => this.#listeners.delete(listener)
  }

  onRemoval(listener: (failed?: string | null) => void) {
    this.#removalListeners.add(listener)
    return () => this.#removalListeners.delete(listener)
  }

  snapshot = () => this.#current

  unsaved(project: string | null) {
    for (const entry of this.#pending.values()) if (entry.failed && entry.project === project) return true
    return false
  }

  #receive(key: string, checked = false) {
    if (this.#pending.has(key)) return false
    const entry = receivedRemoval(key)
    if (!entry) return false
    if (checked && this.#storedStatus(key, entry.storage) === 'removed') {
      this.#worker?.set(key, false)
      return false
    }
    if (!checked) this.#worker?.set(key, true)
    entry.release = holdRemoval(key)
    this.#pending.set(key, entry)
    return true
  }

  #storedStatus(key: string, storage: Removal['storage']) {
    if (this.#choices?.removed.has(key)) return 'removed'
    if (storage === 'local') {
      try {
        const flag = localStorage.getItem(ACTIVE_PREFIX + key)
        if (flag == null) return 'removed'
        if (flag !== '1') return 'unknown'
      } catch {
        return 'unknown'
      }
    }
    if (storage === 'database' && this.#choices?.database && !this.#choices.active.has(key)) return 'removed'
    if (!this.#choices?.readable || (this.#choices.legacyIncomplete && !storage)) return 'unknown'
    return 'selected'
  }

  selectionStatus(project: string | null, selectionId: string) {
    const key = selectionKey(project, null, selectionId)
    if (this.#pending.has(key)) return 'removed'
    return this.#storedStatus(key, choiceStorage(selectionId))
  }

  status(project: string | null, { batchId, id, selectionId }: UploadChoice) {
    const item = selectionKey(project, batchId, id)
    if (this.#removed.has(item) || this.#pending.has(item) || this.#choices?.removed.has(item)) return 'removed'
    return selectionId ? this.selectionStatus(project, selectionId) : this.#storedStatus(item, null)
  }

  includes(
    project: string | null,
    threads: readonly string[],
    batchId: string | null,
    id: string,
    selectionId?: string,
  ) {
    if (!batchId || this.status(project, { batchId, id, selectionId }) === 'removed') return false
    for (const receipt of this.#registering)
      if (receipt.project === project && threads.includes(receipt.thread) && !receipt.known.has(batchId)) return false
    return true
  }

  #changed() {
    this.#current = this.includes.bind(this)
    for (const listener of this.#listeners) listener()
  }

  #removedChanged() {
    this.#changed()
    for (const listener of this.#removalListeners) listener()
  }

  sync() {
    return this.#refreshChoices(true)
  }

  #refreshChoices(retry: boolean) {
    if (retry) for (const [key, entry] of this.#pending) entry.writing ??= forgetChoice(key, entry.storage)
    this.#refresh = this.#load(++this.#revision)
    return this.#refresh
  }

  async #load(revision: number): Promise<void> {
    await Promise.resolve()
    if (revision !== this.#revision) return this.#refresh
    await Promise.allSettled([...this.#pending.values()].map((entry) => entry.writing))
    if (revision !== this.#revision) return this.#refresh
    const shared = await (this.#worker?.read() ?? pendingRemovals())
    const next = await loadChoices()
    if (revision !== this.#revision) return this.#refresh
    const previous = this.#choices
    this.#choices = next
    let updated = false
    let saved = false
    for (const [key, entry] of this.#pending) {
      if (this.#storedStatus(key, entry.storage) === 'removed') {
        entry.release?.()
        this.#removed.delete(entry.alias)
        this.#pending.delete(key)
        saved ||= !!entry.writing
        updated = true
      } else if (!entry.failed) {
        entry.failed = true
        entry.release = holdRemoval(key)
        updated = true
        this.#channel?.postMessage({ removed: key })
      }
      entry.writing = undefined
    }
    if (saved) this.#channel?.postMessage(null)
    let received = false
    for (const key of shared) if (this.#receive(key, true)) received = true
    const changed = (before: Set<string>, after: Set<string>) =>
      before.size !== after.size || [...before].some((key) => !after.has(key))
    if (
      updated ||
      received ||
      !previous ||
      previous.readable !== next.readable ||
      previous.legacyIncomplete !== next.legacyIncomplete ||
      previous.database !== next.database ||
      changed(previous.active, next.active) ||
      changed(previous.removed, next.removed)
    )
      this.#removedChanged()
    if (received) return this.sync()
  }

  async reserve(project: string | null, ids: string[]) {
    try {
      await reserveChoices(project, ids)
      await this.sync()
      this.#channel?.postMessage(null)
      return true
    } catch {
      for (const listener of this.#removalListeners) listener(project)
      return false
    }
  }

  registering(project: string | null, thread: string, known: string[]) {
    const registration = { project, thread, known: new Set(known) }
    this.#registering.add(registration)
    this.#changed()
    return (batchId?: string) => {
      this.#registering.delete(registration)
      if (batchId)
        for (const pending of this.#registering)
          if (pending.project === project && pending.thread === thread) pending.known.add(batchId)
      this.#changed()
    }
  }

  release(project: string | null, selectionId: string) {
    if (choiceStorage(selectionId)) this.remove(project, null, selectionId)
  }

  remove(project: string | null, batchId: string | null, id: string, selectionId?: string) {
    const key = selectionKey(project, batchId, id)
    const choice = batchId ? selectionId : id
    const storage = choiceStorage(choice)
    const saved = storage && choice ? selectionKey(project, null, choice) : key
    if (this.#pending.has(saved)) {
      void this.sync()
      return false
    }
    if (this.#removed.has(key)) return false
    this.#removed.add(key)
    if (storage || !batchId?.startsWith('held-')) {
      this.#worker?.set(saved, true)
      const writing = forgetChoice(saved, storage)
      this.#pending.set(saved, { project, alias: key, storage, failed: false, writing })
      void this.#refreshChoices(false)
    }
    this.#removedChanged()
    return true
  }
}

export const threadSelection = new ThreadSelection()
