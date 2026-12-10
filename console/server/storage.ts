import { randomBytes } from 'node:crypto'
import { accessSync, constants, existsSync, mkdirSync, realpathSync, rmSync, statfsSync, writeFileSync } from 'node:fs'
import { lstat, readdir, rename, rm } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { copyOf, type PluginStorage, storagePrefix } from '@dfs/contracts'
import type { ConsoleEvent, StorageChangeResponse, StorageMove, StorageStatus } from '../shared/api.ts'
import { tildePath } from '../shared/home-path.ts'
import { storageCopy } from './copy/storage.ts'
import type { Database } from './db.ts'
import { absolutePath, dirProblem, NOT_ABSOLUTE } from './paths.ts'
import type { StorageDeliveryFailure } from './plugins/host.ts'
import type { LoadedPlugin } from './plugins/manifests.ts'
import { isInside, isVideoRepo } from './projects.ts'
import {
  conflictingPrefixes,
  describeFsError,
  type MoveOptions,
  type MoveProgress,
  moveStorage,
  prefixesToMove,
} from './storage-move.ts'

export const STORAGE_DIR_KEY = 'console.storageDir'
export const STORAGE_MOVE_KEY = 'console.storageMove'
export const STORAGE_DIR_NAME = 'storage'
export const MOVE_BUSY = (): string => copyOf(storageCopy).moving
const PUBLISH_INTERVAL_MS = 200

export type DirCheck = { ok: true; dir: string } | { ok: false; error: string }

export interface StorageOptions {
  db: Database
  home: string
  consoleRepo: string
  plugins: () => LoadedPlugin[]
  projectDirs: () => string[]
  sync: () => Promise<StorageDeliveryFailure[]>
  restart?: (failure: StorageDeliveryFailure) => void
  publish?: (event: ConsoleEvent) => void
  userHome?: string
  now?: () => number
  moveOptions?: Pick<MoveOptions, 'sameDevice' | 'renameDir' | 'hashFile'>
  publishIntervalMs?: number
}

interface MoveMarker {
  from: string
  to: string
  prefixes: string[]
}

function realpathOrSelf(path: string) {
  let current = path
  const rest: string[] = []
  while (!existsSync(current)) {
    const parent = dirname(current)
    if (parent === current) return path
    rest.unshift(basename(current))
    current = parent
  }
  try {
    return join(realpathSync(current), ...rest)
  } catch {
    return path
  }
}

function nearestExisting(path: string) {
  let current = path
  while (!existsSync(current)) {
    const parent = dirname(current)
    if (parent === current) return current
    current = parent
  }
  return current
}

export function freeSpace(dir: string) {
  try {
    const info = statfsSync(nearestExisting(dir))
    return Number(info.bavail) * Number(info.bsize)
  } catch {
    return null
  }
}

export function formatBytes(bytes: number) {
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let value = bytes
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit++
  }
  return `${unit === 0 ? value : value.toFixed(1)} ${units[unit]}`
}

function videoRepoAround(dir: string, projectDirs: string[]) {
  for (let current = dir; ; current = dirname(current)) {
    if (isVideoRepo(current)) return current
    if (dirname(current) === current) break
  }
  for (const projectDir of projectDirs) {
    const real = realpathOrSelf(projectDir)
    if (isInside(dir, real)) return real
  }
  return null
}

async function totalSize(path: string): Promise<number> {
  const info = await lstat(path)
  if (!info.isDirectory()) return info.isFile() ? info.size : 0
  let sum = 0
  for (const name of await readdir(path)) sum += await totalSize(join(path, name))
  return sum
}

export function createDir(dir: string): string | undefined {
  const missing: string[] = []
  let current = dir
  while (!existsSync(current)) {
    missing.unshift(current)
    const parent = dirname(current)
    if (parent === current) break
    current = parent
  }
  if (missing.length === 0) return undefined
  accessSync(current, constants.W_OK | constants.X_OK)
  for (const segment of missing) mkdirSync(segment)
  return missing[0]
}

function writeProbe(dir: string) {
  const file = join(dir, `.dfs-write-test-${randomBytes(6).toString('hex')}`)
  writeFileSync(file, '')
  rmSync(file, { force: true })
}

export class Storage {
  readonly #options: StorageOptions
  readonly #userHome: string
  readonly #now: () => number
  #moving = false
  #move: StorageMove | null = null
  #running: Promise<void> | null = null
  #lastPublish = 0
  #publishTimer: NodeJS.Timeout | null = null

  constructor(options: StorageOptions) {
    this.#options = options
    this.#userHome = options.userHome ?? homedir()
    this.#now = options.now ?? Date.now
    try {
      createDir(this.dir())
    } catch {}
  }

  get defaultDir() {
    return join(this.#options.home, STORAGE_DIR_NAME)
  }

  #read<T>(key: string): T | undefined {
    const row = this.#options.db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as
      | { value: string }
      | undefined
    if (!row) return undefined
    try {
      return JSON.parse(row.value) as T
    } catch {
      return undefined
    }
  }

  #write(key: string, value: unknown) {
    this.#options.db
      .prepare(
        'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at',
      )
      .run(key, JSON.stringify(value), this.#now())
  }

  #delete(key: string) {
    this.#options.db.prepare('DELETE FROM settings WHERE key = ?').run(key)
  }

  dir() {
    const stored = this.#read<unknown>(STORAGE_DIR_KEY)
    return typeof stored === 'string' && stored.startsWith('/') ? stored : this.defaultDir
  }

  get moving() {
    return this.#moving
  }

  #users() {
    return this.#options.plugins().filter((plugin) => plugin.manifest.storage)
  }

  #prefixes() {
    return this.#users().map((plugin) => storagePrefix(plugin.manifest.id) as string)
  }

  pluginStorage(plugin: LoadedPlugin): PluginStorage | null {
    if (!plugin.manifest.storage) return null
    return {
      config: { kind: 'local', dir: this.dir(), prefix: storagePrefix(plugin.manifest.id) },
      moving: this.#moving,
    }
  }

  status(): StorageStatus {
    const dir = this.dir()
    return {
      kind: 'local',
      dir,
      defaultDir: this.defaultDir,
      free: freeSpace(dir),
      problem: dirProblem(dir, { writable: true, home: this.#userHome }),
      users: this.#users().map((plugin) => ({
        id: plugin.manifest.id,
        name: plugin.manifest.name,
        prefix: storagePrefix(plugin.manifest.id),
      })),
      move: this.#move ? { ...this.#move, leftovers: [...this.#move.leftovers] } : null,
    }
  }

  #publishNow() {
    if (this.#publishTimer) clearTimeout(this.#publishTimer)
    this.#publishTimer = null
    this.#lastPublish = this.#now()
    this.#options.publish?.({ type: 'storage', storage: this.status() })
  }

  #publishSoon() {
    const interval = this.#options.publishIntervalMs ?? PUBLISH_INTERVAL_MS
    const wait = interval - (this.#now() - this.#lastPublish)
    if (wait <= 0) return this.#publishNow()
    this.#publishTimer ??= setTimeout(() => this.#publishNow(), wait)
  }

  checkDir(input: string): DirCheck {
    const absolute = absolutePath(input, this.#userHome)
    if (!absolute) return { ok: false, error: NOT_ABSOLUTE() }
    const dir = realpathOrSelf(absolute)
    const shown = (path: string) => tildePath(path, this.#userHome)
    const repo = realpathOrSelf(this.#options.consoleRepo)
    if (isInside(dir, repo)) return { ok: false, error: copyOf(storageCopy).inConsoleRepo(shown(repo)) }
    const videoRepo = videoRepoAround(dir, this.#options.projectDirs())
    if (videoRepo) {
      return { ok: false, error: copyOf(storageCopy).inVideoRepo(shown(videoRepo)) }
    }
    const current = realpathOrSelf(this.dir())
    if (dir !== current && isInside(dir, current)) {
      return { ok: false, error: copyOf(storageCopy).inCurrent(shown(current)) }
    }
    if (dir !== current && isInside(current, dir)) {
      return { ok: false, error: copyOf(storageCopy).containsCurrent(shown(current)) }
    }
    let created: string | undefined
    try {
      created = createDir(dir)
    } catch (error) {
      return { ok: false, error: copyOf(storageCopy).mkdirFailed(describeFsError(error), shown(dir)) }
    }
    const problem = dirProblem(dir, { writable: true, home: this.#userHome })
    let writable = problem === null
    if (writable) {
      try {
        writeProbe(dir)
      } catch {
        writable = false
      }
    }
    if (!writable) {
      if (created) rmSync(created, { recursive: true, force: true })
      return { ok: false, error: problem ?? copyOf(storageCopy).noWrite(shown(dir)) }
    }
    return { ok: true, dir }
  }

  async change(input: string): Promise<StorageChangeResponse> {
    if (this.#running) return { ok: false, error: MOVE_BUSY() }
    const checked = this.checkDir(input)
    if (!checked.ok) return checked
    const to = checked.dir
    const from = this.dir()
    if (to === realpathOrSelf(from)) return { ok: true, status: this.status() }
    const prefixes = await prefixesToMove(from, this.#prefixes())
    const conflicts = await conflictingPrefixes(to, prefixes)
    if (conflicts.length) {
      return {
        ok: false,
        error: copyOf(storageCopy).notEmpty(conflicts.join(copyOf(storageCopy).separator)),
      }
    }
    if (prefixes.length === 0) {
      this.#write(STORAGE_DIR_KEY, to)
      this.#move = null
      this.#publishNow()
      await this.#deliver()
      return { ok: true, status: this.status() }
    }
    const sameDevice = this.#options.moveOptions?.sameDevice
    const same = sameDevice ? await sameDevice(from, to) : await this.#sameDevice(from, to)
    if (!same) {
      const needed = (await Promise.all(prefixes.map((prefix) => totalSize(join(from, prefix))))).reduce(
        (sum, size) => sum + size,
        0,
      )
      const free = freeSpace(to)
      if (free !== null && free < needed) {
        return {
          ok: false,
          error: copyOf(storageCopy).noSpace(formatBytes(free), formatBytes(needed)),
        }
      }
    }
    this.#running = this.#runMove({ from, to, prefixes })
      .catch((error: unknown) => {
        console.error(copyOf(storageCopy).moveError, error)
        if (this.#move && this.#move.state !== 'done') {
          this.#move.state = 'failed'
          this.#move.error = describeFsError(error)
        }
        this.#moving = false
        this.#publishNow()
      })
      .finally(() => {
        this.#running = null
      })
    return { ok: true, status: this.status() }
  }

  async #sameDevice(from: string, to: string) {
    try {
      const [a, b] = await Promise.all([lstat(from), lstat(to)])
      return a.dev === b.dev
    } catch {
      return false
    }
  }

  async #deliver() {
    const failures = await this.#options.sync()
    for (const failure of failures) this.#options.restart?.(failure)
    return failures
  }

  #progress(move: StorageMove, progress: MoveProgress) {
    move.state = progress.phase
    move.mode = progress.mode
    move.doneBytes = progress.doneBytes
    move.totalBytes = progress.totalBytes
    move.doneFiles = progress.doneFiles
    move.totalFiles = progress.totalFiles
    move.current = progress.current
    this.#publishSoon()
  }

  async #runMove(marker: MoveMarker) {
    const move: StorageMove = {
      from: marker.from,
      to: marker.to,
      state: 'pausing',
      mode: null,
      doneBytes: 0,
      totalBytes: 0,
      doneFiles: 0,
      totalFiles: 0,
      current: null,
      error: null,
      leftovers: [],
      startedAt: this.#now(),
      endedAt: null,
    }
    this.#move = move
    this.#moving = true
    this.#write(STORAGE_MOVE_KEY, marker)
    this.#publishNow()
    const finish = async (error: string | null) => {
      if (error) {
        move.state = 'failed'
        move.error = error
        this.#delete(STORAGE_MOVE_KEY)
      }
      this.#moving = false
      move.current = null
      move.endedAt = this.#now()
      this.#publishNow()
      if (error) await this.#options.sync()
    }
    const stuck = await this.#options.sync()
    if (stuck.length) {
      const names = stuck
        .map((failure) => copyOf(storageCopy).notStopped(failure.name, failure.reason))
        .join(copyOf(storageCopy).separator)
      await finish(copyOf(storageCopy).moveFailed(names))
      return
    }
    move.state = 'moving'
    this.#publishNow()
    let result: Awaited<ReturnType<typeof moveStorage>>
    try {
      result = await moveStorage({
        ...this.#options.moveOptions,
        from: marker.from,
        to: marker.to,
        prefixes: marker.prefixes,
        onProgress: (progress) => this.#progress(move, progress),
      })
    } catch (error) {
      result = { ok: false, error: describeFsError(error) }
    }
    if (!result.ok) {
      await finish(copyOf(storageCopy).unchanged(result.error, marker.from))
      return
    }
    this.#options.db.exec('BEGIN IMMEDIATE')
    try {
      this.#write(STORAGE_DIR_KEY, marker.to)
      this.#delete(STORAGE_MOVE_KEY)
      this.#options.db.exec('COMMIT')
    } catch (error) {
      this.#options.db.exec('ROLLBACK')
      throw error
    }
    move.state = 'done'
    move.mode = result.mode
    this.#moving = false
    await this.#deliver()
    move.leftovers = await result.cleanup()
    await finish(null)
  }

  whenIdle() {
    return this.#running ?? Promise.resolve()
  }

  async recover() {
    const marker = this.#read<MoveMarker>(STORAGE_MOVE_KEY)
    if (!marker || !Array.isArray(marker.prefixes)) return []
    const notes: string[] = []
    for (const prefix of marker.prefixes) {
      const source = join(marker.from, prefix)
      const target = join(marker.to, prefix)
      const sourceThere = existsSync(source)
      const targetThere = existsSync(target)
      try {
        if (!sourceThere && targetThere) {
          await rename(target, source)
          notes.push(copyOf(storageCopy).movedBack(target, source))
        } else if (sourceThere && targetThere) {
          await rm(target, { recursive: true, force: true })
          notes.push(copyOf(storageCopy).removedPartial(target))
        }
      } catch (error) {
        notes.push(copyOf(storageCopy).cleanupFailed(target, describeFsError(error)))
      }
    }
    this.#delete(STORAGE_MOVE_KEY)
    return notes
  }
}
