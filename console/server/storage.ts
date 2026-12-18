import { randomBytes } from 'node:crypto'
import {
  accessSync,
  constants,
  existsSync,
  mkdirSync,
  realpathSync,
  rmdirSync,
  rmSync,
  statfsSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { rename, rm, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { copyOf, isAbsoluteHostPath, type PluginStorage, sameHostPath, storagePrefix } from '@dfs/contracts'
import type {
  ConsoleEvent,
  StorageChangeResponse,
  StorageMove,
  StorageOldFiles,
  StorageOldResponse,
  StoragePlan,
  StoragePlanResponse,
  StorageStatus,
  StorageTask,
} from '../shared/api.ts'
import { tildePath } from '../shared/home-path.ts'
import { storageCopy } from './copy/storage.ts'
import type { Database } from './db.ts'
import { absolutePath, dirProblem, HOST_PLATFORM, NOT_ABSOLUTE } from './paths.ts'
import type { PluginStorageTasks, StorageDeliveryFailure } from './plugins/host.ts'
import type { LoadedPlugin } from './plugins/manifests.ts'
import { isInside, isVideoRepo } from './projects.ts'
import {
  conflictingPrefixes,
  describeFsError,
  type MoveOptions,
  type MoveProgress,
  measurePrefixes,
  moveStorage,
  prefixesToMove,
  removePrefixes,
} from './storage-move.ts'

export const STORAGE_DIR_KEY = 'console.storageDir'
export const STORAGE_MOVE_KEY = 'console.storageMove'
export const STORAGE_OLD_KEY = 'console.storageOld'
export const STORAGE_DIR_NAME = 'storage'
export const PAUSE_TIMEOUT_MS = 60_000
export const MOVE_BUSY = (): string => copyOf(storageCopy).moving
const PUBLISH_INTERVAL_MS = 200

export type DirCheck = { ok: true; dir: string; creates: boolean } | { ok: false; error: string }

export interface StorageOptions {
  db: Database
  home: string
  fixedStorage?: boolean
  consoleRepo: string
  plugins: () => LoadedPlugin[]
  projectDirs: () => string[]
  sync: (timeoutMs?: number) => Promise<StorageDeliveryFailure[]>
  tasks?: () => Promise<PluginStorageTasks[]>
  restart?: (failure: StorageDeliveryFailure) => void
  recovered?: () => void
  publish?: (event: ConsoleEvent) => void
  userHome?: string
  now?: () => number
  moveOptions?: Pick<MoveOptions, 'sameDevice' | 'renameDir' | 'hashFile'>
  publishIntervalMs?: number
  pauseTimeoutMs?: number
}

interface MoveMarker {
  from: string
  to: string
  prefixes: string[]
}

type Resolved = { dir: string; unreadable: null } | { dir: null; unreadable: string }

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

function removeCreated(dir: string, existed: string) {
  for (let current = dir; current !== existed && isInside(current, existed); current = dirname(current)) {
    try {
      rmdirSync(current)
    } catch {
      return
    }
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

function canWrite(dir: string) {
  try {
    writeProbe(dir)
    return true
  } catch {
    return false
  }
}

async function deviceOf(path: string) {
  try {
    return (await stat(nearestExisting(path))).dev
  } catch {
    return null
  }
}

export class Storage {
  readonly #options: StorageOptions
  readonly #userHome: string
  readonly #now: () => number
  #moving = false
  #move: StorageMove | null = null
  #running: Promise<void> | null = null
  #decision: ((wait: boolean) => void) | null = null
  #lastPublish = 0
  #publishTimer: NodeJS.Timeout | null = null
  #wasUnreadable = false
  #revision = 0

  constructor(options: StorageOptions) {
    this.#options = options
    this.#userHome = options.userHome ?? homedir()
    this.#now = options.now ?? Date.now
    if (this.#read(STORAGE_DIR_KEY) === undefined) {
      try {
        createDir(this.defaultDir)
      } catch {}
    }
    this.#wasUnreadable = this.#resolve().unreadable !== null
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
      return { unparsable: row.value } as T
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

  #shown(path: string) {
    return tildePath(path, this.#userHome)
  }

  #resolve(): Resolved {
    const stored = this.#read<unknown>(STORAGE_DIR_KEY)
    if (stored === undefined) return { dir: this.defaultDir, unreadable: null }
    if (typeof stored !== 'string' || !isAbsoluteHostPath(stored, HOST_PLATFORM)) {
      return {
        dir: null,
        unreadable: copyOf(storageCopy).unreadable(
          typeof stored === 'string' ? stored : String(JSON.stringify(stored)),
          copyOf(storageCopy).notFullPath,
        ),
      }
    }
    try {
      if (!statSync(stored).isDirectory()) {
        return {
          dir: null,
          unreadable: copyOf(storageCopy).unreadable(this.#shown(stored), copyOf(storageCopy).notDir),
        }
      }
    } catch (error) {
      return { dir: null, unreadable: copyOf(storageCopy).unreadable(this.#shown(stored), describeFsError(error)) }
    }
    return { dir: stored, unreadable: null }
  }

  dir() {
    return this.#resolve().dir
  }

  unreadable() {
    const { unreadable } = this.#resolve()
    if (this.#wasUnreadable && unreadable === null) {
      this.#wasUnreadable = false
      this.#options.recovered?.()
    }
    if (unreadable) this.#wasUnreadable = true
    return unreadable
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

  #old(): StorageOldFiles[] {
    const value = this.#read<unknown>(STORAGE_OLD_KEY)
    return Array.isArray(value) ? (value as StorageOldFiles[]) : []
  }

  pluginStorage(plugin: LoadedPlugin): PluginStorage | null {
    if (!plugin.manifest.storage) return null
    const dir = this.dir()
    if (!dir) return null
    return {
      config: { kind: 'local', dir, prefix: storagePrefix(plugin.manifest.id) },
      moving: this.#moving,
    }
  }

  status(): StorageStatus {
    const { dir } = this.#resolve()
    const unreadable = this.unreadable()
    const stored = this.#read<unknown>(STORAGE_DIR_KEY)
    this.#revision += 1
    return {
      revision: this.#revision,
      kind: 'local',
      dir,
      defaultDir: this.defaultDir,
      stored: typeof stored === 'string' ? stored : null,
      unreadable,
      free: dir ? freeSpace(dir) : null,
      problem: dir ? dirProblem(dir, { writable: true, home: this.#userHome }) : null,
      users: this.#users().map((plugin) => ({
        id: plugin.manifest.id,
        name: plugin.manifest.name,
        prefix: storagePrefix(plugin.manifest.id),
      })),
      move: this.#move ? { ...this.#move, waitingFor: [...this.#move.waitingFor] } : null,
      old: this.#old(),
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

  #checkPlace(input: string): { ok: true; dir: string } | { ok: false; error: string } {
    if (this.#options.fixedStorage) return { ok: false, error: copyOf(storageCopy).fixedStorage }
    const absolute = absolutePath(input, this.#userHome)
    if (!absolute) return { ok: false, error: NOT_ABSOLUTE() }
    const dir = realpathOrSelf(absolute)
    const repo = realpathOrSelf(this.#options.consoleRepo)
    if (isInside(dir, repo)) return { ok: false, error: copyOf(storageCopy).inConsoleRepo(this.#shown(repo)) }
    const videoRepo = videoRepoAround(dir, this.#options.projectDirs())
    if (videoRepo) return { ok: false, error: copyOf(storageCopy).inVideoRepo(this.#shown(videoRepo)) }
    const currentDir = this.dir()
    if (currentDir) {
      const current = realpathOrSelf(currentDir)
      if (!sameHostPath(dir, current, HOST_PLATFORM) && isInside(dir, current)) {
        return { ok: false, error: copyOf(storageCopy).inCurrent(this.#shown(current)) }
      }
      if (!sameHostPath(dir, current, HOST_PLATFORM) && isInside(current, dir)) {
        return { ok: false, error: copyOf(storageCopy).containsCurrent(this.#shown(current)) }
      }
    }
    if (existsSync(dir)) {
      const problem = dirProblem(dir, { home: this.#userHome })
      if (problem) return { ok: false, error: problem }
    }
    return { ok: true, dir }
  }

  placeProblem(input: string) {
    const place = this.#checkPlace(input)
    return place.ok ? null : place.error
  }

  checkDir(input: string): DirCheck {
    const place = this.#checkPlace(input)
    if (!place.ok) return place
    const { dir } = place
    let created: string | undefined
    try {
      created = createDir(dir)
    } catch (error) {
      return { ok: false, error: copyOf(storageCopy).mkdirFailed(describeFsError(error), this.#shown(dir)) }
    }
    const problem = dirProblem(dir, { writable: true, home: this.#userHome })
    if (problem !== null || !canWrite(dir)) {
      if (created) rmSync(created, { recursive: true, force: true })
      return { ok: false, error: problem ?? copyOf(storageCopy).noWrite(this.#shown(dir)) }
    }
    return { ok: true, dir, creates: created !== undefined }
  }

  async #tasks(): Promise<StorageTask[]> {
    const lists = (await this.#options.tasks?.().catch(() => [])) ?? []
    return lists.flatMap((entry) => entry.tasks.map((task) => ({ plugin: entry.name, ...task })))
  }

  async plan(input: string): Promise<StoragePlanResponse> {
    const place = this.#checkPlace(input)
    if (!place.ok) return place
    const to = place.dir
    const from = this.dir()
    const fromReal = from ? realpathOrSelf(from) : null
    const same = fromReal !== null && sameHostPath(to, fromReal, HOST_PLATFORM)
    const creates = !existsSync(to)
    const blockers: string[] = []
    if (this.#running) blockers.push(MOVE_BUSY())
    const writable = canWrite(creates ? nearestExisting(to) : to)
    if (!writable) blockers.push(copyOf(storageCopy).noWrite(this.#shown(creates ? nearestExisting(to) : to)))
    const moving = from && !same ? await prefixesToMove(from, this.#prefixes()) : []
    const sizes = from ? await measurePrefixes(from, moving) : []
    const conflicts = new Set(await conflictingPrefixes(to, moving))
    if (conflicts.size) {
      blockers.push(copyOf(storageCopy).notEmpty([...conflicts].join(copyOf(storageCopy).separator)))
    }
    const files = sizes.reduce((sum, size) => sum + size.files, 0)
    const bytes = sizes.reduce((sum, size) => sum + size.bytes, 0)
    const [a, b] = from ? await Promise.all([deviceOf(from), deviceOf(to)]) : [null, null]
    const sameDisk = a === null || b === null ? null : a === b
    const free = freeSpace(to)
    if (!same && sameDisk !== true && free !== null && free < bytes) {
      blockers.push(copyOf(storageCopy).noSpace(formatBytes(free), formatBytes(bytes)))
    }
    const plan: StoragePlan = {
      from,
      to,
      same,
      creates,
      prefixes: sizes.map((size) => ({ ...size, conflict: conflicts.has(size.prefix) })),
      files,
      bytes,
      sameDisk,
      free,
      writable,
      tasks: moving.length ? await this.#tasks() : [],
      blockers,
    }
    return { ok: true, plan }
  }

  async change(input: string): Promise<StorageChangeResponse> {
    if (this.#running) return { ok: false, error: MOVE_BUSY() }
    const planned = await this.plan(input)
    if (!planned.ok) return planned
    const { plan } = planned
    if (plan.blockers.length) return { ok: false, error: plan.blockers.join('\n') }
    if (plan.same) return { ok: true, status: this.status() }
    const existed = nearestExisting(plan.to)
    const checked = this.checkDir(input)
    if (!checked.ok) return checked
    const to = checked.dir
    const from = plan.from
    const prefixes = plan.prefixes.map((entry) => entry.prefix)
    if (!from || prefixes.length === 0) {
      this.#write(STORAGE_DIR_KEY, to)
      this.#move = null
      this.unreadable()
      this.#publishNow()
      await this.#deliver()
      return { ok: true, status: this.status() }
    }
    this.#running = this.#runMove({ from, to, prefixes }, existed)
      .catch((error: unknown) => {
        console.error(copyOf(storageCopy).moveError, error)
        if (this.#move && this.#move.state !== 'done') {
          this.#move.state = 'failed'
          this.#move.error = describeFsError(error)
          this.#move.endedAt = this.#now()
        }
        this.#moving = false
        this.#publishNow()
      })
      .finally(() => {
        this.#running = null
      })
    return { ok: true, status: this.status() }
  }

  decide(wait: boolean) {
    if (!this.#decision) return false
    const decide = this.#decision
    this.#decision = null
    decide(wait)
    return true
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

  async #pause(move: StorageMove): Promise<'paused' | 'cancelled' | string> {
    const timeout = this.#options.pauseTimeoutMs ?? PAUSE_TIMEOUT_MS
    for (;;) {
      const stuck = await this.#options.sync(timeout)
      if (stuck.length === 0) return 'paused'
      const hard = stuck.filter((failure) => !failure.timedOut)
      if (hard.length) {
        return hard
          .map((failure) => copyOf(storageCopy).notStopped(failure.name, failure.reason))
          .join(copyOf(storageCopy).separator)
      }
      const waiting = new Set(stuck.map((failure) => failure.name))
      const tasks = await this.#tasks()
      const named = tasks.filter((task) => waiting.has(task.plugin) && !task.interruptible)
      move.state = 'waiting'
      move.waitingFor = named.length
        ? named.map((task) => copyOf(storageCopy).task(task.plugin, task.label))
        : [...waiting].map((name) => copyOf(storageCopy).notStopped(name, copyOf(storageCopy).noReply))
      this.#publishNow()
      const wait = await new Promise<boolean>((resolve) => {
        this.#decision = resolve
      })
      if (!wait) return 'cancelled'
      move.state = 'pausing'
      move.waitingFor = []
      this.#publishNow()
    }
  }

  async #runMove(marker: MoveMarker, existed: string) {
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
      waitingFor: [],
      startedAt: this.#now(),
      endedAt: null,
    }
    this.#move = move
    this.#moving = true
    this.#write(STORAGE_MOVE_KEY, marker)
    this.#publishNow()
    const finish = async (state: 'failed' | 'cancelled', error: string | null) => {
      move.state = state
      move.error = error
      move.waitingFor = []
      this.#delete(STORAGE_MOVE_KEY)
      removeCreated(marker.to, existed)
      this.#moving = false
      move.current = null
      move.endedAt = this.#now()
      await this.#options.sync()
      this.#publishNow()
    }
    const paused = await this.#pause(move)
    if (paused === 'cancelled') return finish('cancelled', null)
    if (paused !== 'paused') return finish('failed', copyOf(storageCopy).moveFailed(paused))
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
    if (!result.ok) return finish('failed', copyOf(storageCopy).unchanged(result.error, this.#shown(marker.from)))
    const sizes = result.mode === 'copy' ? await measurePrefixes(marker.from, marker.prefixes) : []
    this.#options.db.exec('BEGIN IMMEDIATE')
    try {
      this.#write(STORAGE_DIR_KEY, marker.to)
      this.#delete(STORAGE_MOVE_KEY)
      if (result.mode === 'copy') {
        const old: StorageOldFiles = {
          dir: marker.from,
          prefixes: marker.prefixes,
          bytes: sizes.reduce((sum, size) => sum + size.bytes, 0),
          movedAt: this.#now(),
        }
        this.#write(STORAGE_OLD_KEY, [...this.#old().filter((entry) => entry.dir !== marker.from), old])
      }
      this.#options.db.exec('COMMIT')
    } catch (error) {
      this.#options.db.exec('ROLLBACK')
      throw error
    }
    move.mode = result.mode
    move.state = 'done'
    move.current = null
    move.endedAt = this.#now()
    this.#moving = false
    this.#publishNow()
    await this.#deliver()
    this.#publishNow()
  }

  async removeOld(dir: string): Promise<StorageOldResponse> {
    if (this.#running) return { ok: false, error: MOVE_BUSY() }
    const entry = this.#old().find((item) => item.dir === dir)
    if (!entry) return { ok: false, error: copyOf(storageCopy).noOld }
    const current = this.dir()
    if (current && sameHostPath(realpathOrSelf(current), realpathOrSelf(entry.dir), HOST_PLATFORM)) {
      this.#write(
        STORAGE_OLD_KEY,
        this.#old().filter((item) => item.dir !== dir),
      )
      return { ok: false, error: copyOf(storageCopy).oldIsCurrent }
    }
    const leftovers = await removePrefixes(entry.dir, entry.prefixes)
    if (leftovers.length === 0) {
      this.#write(
        STORAGE_OLD_KEY,
        this.#old().filter((item) => item.dir !== dir),
      )
    }
    this.#publishNow()
    return { ok: true, leftovers, status: this.status() }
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
