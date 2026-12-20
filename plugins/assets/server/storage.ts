import { constants } from 'node:fs'
import { access, copyFile, link, lstat, mkdir, realpath, statfs, unlink } from 'node:fs/promises'
import path from 'node:path'
import {
  copyOf,
  localStorageRoot,
  type PluginStorage,
  type PluginStorageTask,
  type StorageConfig,
} from '@dfs/contracts'
import { formatBytes } from '../shared/bytes.ts'
import { storageCopy } from './copy/storage.ts'
import { uploadsCopy } from './copy/uploads.ts'
import { sha256File } from './hash.ts'
import { fingerprint, sameContent } from './open-file.ts'

export const STORAGE_MOVING = (): string => copyOf(storageCopy).moving
export const STORAGE_WRITE = (): string => copyOf(storageCopy).write

export async function freeBytes(dir: string): Promise<number | null> {
  const info = await statfs(dir).catch(() => null)
  if (info) return info.bavail * info.bsize
  return dir === path.dirname(dir) ? null : freeBytes(path.dirname(dir))
}

export class PlacementError extends Error {
  constructor(code?: string, copying?: number) {
    const text = copyOf(storageCopy)
    super(
      code === 'ENOSPC'
        ? copying
          ? text.copySpace(formatBytes(copying))
          : copyOf(uploadsCopy).diskFull
        : code === 'EEXIST'
          ? text.occupied
          : text.unsupported,
    )
  }
}

function placementError(error: unknown) {
  return error instanceof PlacementError ? error : new PlacementError((error as NodeJS.ErrnoException).code)
}

export async function checkDestination(dest: string) {
  try {
    const dir = path.dirname(dest)
    for (const folder of [path.dirname(dir), dir]) {
      await mkdir(folder, { recursive: true })
      if ((await realpath(folder)) !== folder) throw new PlacementError()
    }
    await access(dir, constants.W_OK)
    const taken = await lstat(dest).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error
      return null
    })
    if (taken) throw new PlacementError('EEXIST')
  } catch (error) {
    throw placementError(error)
  }
}

export async function placeNewFile(temp: string, dest: string, hash: string, free = freeBytes) {
  await checkDestination(dest)
  try {
    const before = await lstat(temp, { bigint: true })
    if (!before.isFile() || before.nlink !== 1n || (await realpath(temp)) !== temp) throw new PlacementError()
    try {
      await link(temp, dest)
      if (!sameContent(before, await lstat(dest, { bigint: true }))) throw new PlacementError()
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (!code || !['EOPNOTSUPP', 'ENOTSUP', 'EPERM', 'EXDEV', 'ENOSYS', 'EMLINK', 'EINVAL', 'EACCES'].includes(code))
        throw error
      const available = await free(path.dirname(dest))
      if (available === null || available < Number(before.size)) throw new PlacementError('ENOSPC', Number(before.size))
      await copyFile(temp, dest, constants.COPYFILE_EXCL)
      const target = await lstat(dest, { bigint: true })
      if (
        !target.isFile() ||
        target.nlink !== 1n ||
        target.size !== before.size ||
        (await realpath(dest)) !== dest ||
        (await sha256File(dest)) !== hash ||
        fingerprint(await lstat(dest, { bigint: true })) !== fingerprint(target)
      )
        throw new PlacementError()
    }
    await unlink(temp)
  } catch (error) {
    throw placementError(error)
  }
}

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
