import path from 'node:path'
import {
  copyOf,
  localStorageRoot,
  type PluginStorage,
  type PluginStorageTask,
  type StorageConfig,
} from '@dfs/contracts'
import { storageCopy } from './copy/storage.ts'

export const STORAGE_MOVING = (): string => copyOf(storageCopy).moving
export const STORAGE_WRITE = (): string => copyOf(storageCopy).write

export class StorageMovingError extends Error {
  constructor() {
    super(STORAGE_MOVING())
    this.name = 'StorageMovingError'
  }
}

export function isMovingError(error: unknown) {
  return error instanceof StorageMovingError || (error as Error | undefined)?.name === 'StorageMovingError'
}

interface ActiveWrite {
  controller: AbortController
  done: Promise<void>
  abortable: boolean
  label: string | null
}

export interface WriteOptions {
  abortable?: boolean
  label?: string
}

function rootOf(config: StorageConfig) {
  return localStorageRoot(config)
}

export class StorageGate {
  #config: StorageConfig
  #moving: boolean
  readonly #active = new Set<ActiveWrite>()
  readonly #waiters = new Set<() => void>()
  readonly #listeners = new Set<(moving: boolean) => void>()
  #reads = new AbortController()

  constructor(initial: PluginStorage) {
    this.#config = initial.config
    this.#moving = initial.moving
  }

  get root() {
    return rootOf(this.#config)
  }

  get moving() {
    return this.#moving
  }

  get config() {
    return this.#config
  }

  path(key: string) {
    return path.join(this.root, ...key.split('/'))
  }

  onChange(listener: (moving: boolean) => void) {
    this.#listeners.add(listener)
    return () => this.#listeners.delete(listener)
  }

  #notify() {
    for (const listener of this.#listeners) listener(this.#moving)
  }

  async write<T>(run: (root: string, signal: AbortSignal) => Promise<T>, options: WriteOptions = {}): Promise<T> {
    if (this.#moving) throw new StorageMovingError()
    const controller = new AbortController()
    let finish = () => {}
    const entry: ActiveWrite = {
      controller,
      done: new Promise<void>((resolve) => {
        finish = resolve
      }),
      abortable: options.abortable ?? false,
      label: options.label ?? null,
    }
    this.#active.add(entry)
    try {
      return await run(this.root, controller.signal)
    } catch (error) {
      if (controller.signal.aborted) throw new StorageMovingError()
      throw error
    } finally {
      this.#active.delete(entry)
      finish()
    }
  }

  get tasks(): PluginStorageTask[] {
    return [...this.#active].map((entry) => ({
      label: entry.label ?? STORAGE_WRITE(),
      interruptible: entry.abortable,
    }))
  }

  readSignal() {
    return this.#reads.signal
  }

  whenWritable(signal?: AbortSignal) {
    if (!this.#moving) return Promise.resolve()
    return new Promise<void>((resolve, reject) => {
      const done = () => {
        this.#waiters.delete(done)
        signal?.removeEventListener('abort', aborted)
        resolve()
      }
      const aborted = () => {
        this.#waiters.delete(done)
        reject(signal?.reason ?? new Error('aborted'))
      }
      this.#waiters.add(done)
      signal?.addEventListener('abort', aborted, { once: true })
    })
  }

  async apply(next: PluginStorage) {
    this.#config = next.config
    if (next.moving) {
      const wasMoving = this.#moving
      this.#moving = true
      if (!wasMoving) this.#notify()
      this.#reads.abort(new StorageMovingError())
      for (const entry of this.#active) {
        if (entry.abortable) entry.controller.abort(new StorageMovingError())
      }
      await Promise.all([...this.#active].map((entry) => entry.done))
      return
    }
    const wasMoving = this.#moving
    this.#moving = false
    if (this.#reads.signal.aborted) this.#reads = new AbortController()
    if (wasMoving) this.#notify()
    for (const waiter of [...this.#waiters]) waiter()
  }
}
