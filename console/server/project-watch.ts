import { type FSWatcher, lstatSync, readdirSync, type Stats, statSync, watch } from 'node:fs'
import { join, sep } from 'node:path'
import type { HostPlatform } from '@dfs/contracts'
import type { DirMarks, FileMark, FilesEvent } from '../shared/project-files.ts'
import { isScanSkipped, realRoot, walkProject } from './file-listing.ts'
import { ancestorsOf, type FileSeen } from './file-seen.ts'
import { purgeOldTrash } from './file-writes.ts'

export const QUIET_MS = 300
export const MAX_BATCH_MS = 1000
export const WRITING_MS = 3000
export const POLL_MS = 3000
export const RETRY_WATCH_MS = 5 * 60_000
export const IDLE_STOP_MS = 10 * 60_000
export const LISTED_FRESH_MS = 60_000
export const MAX_WATCHED_DIRS = 4000
const WRITING_LIST_LIMIT = 20

export interface TreeWatcher {
  close(): void
}

export interface TreeWatchOptions {
  root: string
  platform?: HostPlatform | 'darwin'
  maxDirs?: number
  onEvent: (rel: string | null) => void
  onError: (error: Error) => void
  open?: typeof watch
}

function toRel(name: string) {
  return sep === '/' ? name : name.split(sep).join('/')
}

function isDir(file: string) {
  try {
    return lstatSync(file).isDirectory()
  } catch {
    return false
  }
}

function isUnreadable(error: unknown) {
  const code = (error as { code?: string })?.code
  return code === 'EACCES' || code === 'EPERM'
}

function linuxTree({
  root,
  maxDirs = MAX_WATCHED_DIRS,
  onEvent,
  onError,
  open = watch,
}: TreeWatchOptions): TreeWatcher {
  const watchers = new Map<string, FSWatcher>()
  let failed = false

  const fail = (error: Error) => {
    if (failed) return
    failed = true
    close()
    onError(error)
  }

  const removeTree = (rel: string) => {
    for (const [dir, watcher] of watchers) {
      if (dir === rel || dir.startsWith(`${rel}/`)) {
        watcher.close()
        watchers.delete(dir)
      }
    }
  }

  const addTree = (rel: string) => {
    if (failed || watchers.has(rel) || (rel && isScanSkipped(rel))) return
    if (watchers.size >= maxDirs) return fail(Object.assign(new Error('too many directories'), { code: 'ENOSPC' }))
    const full = rel ? join(root, rel) : root
    let watcher: FSWatcher
    try {
      watcher = open(full, { recursive: false }, (_type, name) => {
        if (failed) return
        if (name === null || name === undefined) return onEvent(null)
        const child = rel ? `${rel}/${toRel(name.toString())}` : toRel(name.toString())
        if (isScanSkipped(child)) return
        if (isDir(join(root, child))) addTree(child)
        else if (watchers.has(child)) removeTree(child)
        onEvent(child)
      })
    } catch (error) {
      if (rel && (!isDir(full) || isUnreadable(error))) return
      return fail(error as Error)
    }
    watcher.on('error', (error) => {
      if (rel && (!isDir(full) || isUnreadable(error))) return removeTree(rel)
      fail(error)
    })
    watchers.set(rel, watcher)
    let names: string[] = []
    try {
      names = readdirSync(full, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)
    } catch {}
    for (const name of names) addTree(rel ? `${rel}/${name}` : name)
  }

  function close() {
    for (const watcher of watchers.values()) watcher.close()
    watchers.clear()
  }

  addTree('')
  return { close }
}

function recursiveTree({ root, onEvent, onError, open = watch }: TreeWatchOptions): TreeWatcher {
  let watcher: FSWatcher
  try {
    watcher = open(root, { recursive: true }, (_type, name) => {
      if (name === null || name === undefined || name === '') return onEvent(null)
      const rel = toRel(name.toString())
      if (!isScanSkipped(rel)) onEvent(rel)
    })
  } catch (error) {
    onError(error as Error)
    return { close() {} }
  }
  watcher.on('error', (error) => {
    watcher.close()
    onError(error)
  })
  return { close: () => watcher.close() }
}

export function watchProjectTree(options: TreeWatchOptions): TreeWatcher {
  const platform = options.platform ?? (process.platform === 'linux' ? 'posix' : 'win32')
  return platform === 'posix' ? linuxTree(options) : recursiveTree(options)
}

export interface FilesProject {
  dir: string
}

export interface FilesHubOptions {
  resolve: (projectId: string) => FilesProject
  seen: FileSeen
  platform?: HostPlatform
  watchTree?: (options: TreeWatchOptions) => TreeWatcher
  now?: () => number
  quietMs?: number
  maxBatchMs?: number
  writingMs?: number
  pollMs?: number
  retryMs?: number
  idleStopMs?: number
}

type Send = (event: FilesEvent) => void

interface DirSignature {
  sig: string
}

class ProjectState {
  readonly subscribers = new Set<Send>()
  readonly index = new Map<string, FileMark>()
  readonly counts = new Map<string, { added: number; modified: number }>()
  readonly writing = new Map<string, number>()
  readonly pending = new Set<string>()
  readonly listed = new Map<string, number>()
  readonly polled = new Map<string, DirSignature>()
  watcher: TreeWatcher | null = null
  live = false
  liveError: string | undefined
  scanned = 0
  complete = true
  quietTimer: ReturnType<typeof setTimeout> | null = null
  batchStart = 0
  lastFlush = 0
  writingTimer: ReturnType<typeof setTimeout> | null = null
  pollTimer: ReturnType<typeof setInterval> | null = null
  retryTimer: ReturnType<typeof setTimeout> | null = null
  idleTimer: ReturnType<typeof setTimeout> | null = null

  readonly id: string
  readonly root: string

  constructor(id: string, root: string) {
    this.id = id
    this.root = root
  }
}

function addCount(counts: Map<string, { added: number; modified: number }>, path: string, mark: FileMark, by: number) {
  if (mark === 'writing') return []
  const touched: string[] = []
  for (const dir of ancestorsOf(path).slice(0, -1)) {
    const current = counts.get(dir) ?? { added: 0, modified: 0 }
    const next = { ...current, [mark]: current[mark] + by }
    if (next.added <= 0 && next.modified <= 0) counts.delete(dir)
    else counts.set(dir, next)
    touched.push(dir)
  }
  return touched
}

function parentOf(path: string) {
  const index = path.lastIndexOf('/')
  return index < 0 ? '' : path.slice(0, index)
}

function errorText(error: unknown) {
  const code = (error as { code?: string })?.code
  return code ?? (error instanceof Error ? error.message : String(error))
}

export class FilesHub {
  readonly #options: FilesHubOptions
  readonly #projects = new Map<string, ProjectState>()

  constructor(options: FilesHubOptions) {
    this.#options = options
  }

  #now() {
    return (this.#options.now ?? Date.now)()
  }

  #state(projectId: string) {
    let state = this.#projects.get(projectId)
    if (!state) {
      state = new ProjectState(projectId, realRoot(this.#options.resolve(projectId).dir))
      this.#projects.set(projectId, state)
    }
    return state
  }

  follow(projectId: string, send: Send) {
    const state = this.#state(projectId)
    if (state.idleTimer) {
      clearTimeout(state.idleTimer)
      state.idleTimer = null
    }
    this.#options.seen.ensureStart(projectId, this.#now())
    const first = !state.watcher && !state.pollTimer && state.subscribers.size === 0
    state.subscribers.add(send)
    if (first) {
      try {
        purgeOldTrash(state.root, this.#now())
      } catch {}
      this.#rescan(state)
      this.#startWatching(state)
    }
    send(this.#snapshot(state))
    return () => this.#unfollow(state, send)
  }

  #unfollow(state: ProjectState, send: Send) {
    state.subscribers.delete(send)
    if (state.subscribers.size) return
    state.idleTimer = setTimeout(() => this.#stop(state), this.#options.idleStopMs ?? IDLE_STOP_MS)
    state.idleTimer.unref?.()
  }

  #stop(state: ProjectState) {
    if (state.subscribers.size) return
    state.watcher?.close()
    state.watcher = null
    for (const timer of [state.quietTimer, state.writingTimer, state.retryTimer, state.idleTimer])
      if (timer) clearTimeout(timer)
    if (state.pollTimer) clearInterval(state.pollTimer)
    this.#projects.delete(state.id)
  }

  close() {
    for (const state of this.#projects.values()) {
      state.subscribers.clear()
      this.#stop(state)
    }
  }

  forget(projectId: string) {
    const state = this.#projects.get(projectId)
    if (!state) return
    state.subscribers.clear()
    this.#stop(state)
  }

  #snapshot(state: ProjectState): FilesEvent {
    return {
      type: 'snapshot',
      marks: Object.fromEntries(state.counts),
      scanned: state.scanned,
      complete: state.complete,
      live: state.live,
      ...(state.liveError ? { liveError: state.liveError } : {}),
    }
  }

  #broadcast(state: ProjectState, event: FilesEvent) {
    for (const send of state.subscribers) send(event)
  }

  #rescan(state: ProjectState) {
    const markOf = this.#options.seen.markOf(state.id)
    state.index.clear()
    state.counts.clear()
    const result = walkProject(state.root, ({ path, stat }) => {
      const mark = markOf(path, stat)
      if (mark) {
        state.index.set(path, mark)
        addCount(state.counts, path, mark, 1)
      }
      return true
    })
    state.scanned = result.scanned
    state.complete = result.complete
  }

  #startWatching(state: ProjectState) {
    const open = this.#options.watchTree ?? watchProjectTree
    let failed: Error | null = null
    const watcher = open({
      root: state.root,
      platform: this.#options.platform ?? (process.platform === 'linux' ? 'posix' : 'win32'),
      onEvent: (rel) => this.#onEvent(state, rel),
      onError: (error) => {
        failed = error
        if (state.watcher) this.#fallBack(state, error)
      },
    })
    if (failed) {
      watcher.close()
      this.#fallBack(state, failed, false)
      return
    }
    state.watcher = watcher
    state.live = true
    state.liveError = undefined
  }

  #fallBack(state: ProjectState, error: Error, announce = true) {
    state.watcher?.close()
    state.watcher = null
    state.live = false
    state.liveError = errorText(error)
    if (announce) this.#broadcast(state, { type: 'live', live: false, liveError: state.liveError })
    if (!state.pollTimer) {
      state.pollTimer = setInterval(() => this.#poll(state), this.#options.pollMs ?? POLL_MS)
      state.pollTimer.unref?.()
    }
    if (state.retryTimer) clearTimeout(state.retryTimer)
    state.retryTimer = setTimeout(() => {
      state.retryTimer = null
      if (!state.subscribers.size) return
      if (state.pollTimer) clearInterval(state.pollTimer)
      state.pollTimer = null
      this.#startWatching(state)
      if (state.live) {
        this.#rescan(state)
        this.#broadcast(state, this.#snapshot(state))
      }
    }, this.#options.retryMs ?? RETRY_WATCH_MS)
    state.retryTimer.unref?.()
  }

  #onEvent(state: ProjectState, rel: string | null) {
    if (rel === null) {
      this.#rescan(state)
      this.#broadcast(state, this.#snapshot(state))
      return
    }
    state.pending.add(rel)
    state.writing.set(rel, this.#now())
    this.#kick(state)
  }

  #kick(state: ProjectState) {
    const now = this.#now()
    if (!state.batchStart) state.batchStart = now
    if (state.quietTimer) clearTimeout(state.quietTimer)
    const quiet = this.#options.quietMs ?? QUIET_MS
    const longest = this.#options.maxBatchMs ?? MAX_BATCH_MS
    const wait = Math.max(Math.min(quiet, state.batchStart + longest - now), state.lastFlush + longest - now, 0)
    state.quietTimer = setTimeout(() => this.#flush(state), wait)
  }

  #flush(state: ProjectState) {
    state.quietTimer = null
    state.batchStart = 0
    const paths = [...state.pending]
    state.pending.clear()
    const now = this.#now()
    state.lastFlush = now
    const writingMs = this.#options.writingMs ?? WRITING_MS
    const markOf = this.#options.seen.markOf(state.id)
    const dirs = new Set<string>()
    const touched = new Set<string>()
    const writing: string[] = []
    const update = (path: string, mark: FileMark | null) => {
      const before = state.index.get(path) ?? null
      if (before === mark) return
      if (before) for (const dir of addCount(state.counts, path, before, -1)) touched.add(dir)
      if (mark) {
        state.index.set(path, mark)
        for (const dir of addCount(state.counts, path, mark, 1)) touched.add(dir)
      } else state.index.delete(path)
    }
    for (const path of paths) {
      dirs.add(parentOf(path))
      let stat: Stats | null = null
      try {
        stat = lstatSync(join(state.root, path))
      } catch {}
      if (stat?.isSymbolicLink()) {
        state.writing.delete(path)
        update(path, null)
        continue
      }
      if (!stat) {
        state.writing.delete(path)
        for (const known of [...state.index.keys()])
          if (known === path || known.startsWith(`${path}/`)) update(known, null)
        continue
      }
      if (stat.isDirectory()) {
        state.writing.delete(path)
        dirs.add(path)
        walkProject(join(state.root, path), ({ path: inner, stat: innerStat }) => {
          const full = `${path}/${inner}`
          if (!isScanSkipped(full)) update(full, markOf(full, innerStat))
          return true
        })
        continue
      }
      const lastEvent = state.writing.get(path) ?? 0
      if (now - lastEvent < writingMs) writing.push(path)
      else state.writing.delete(path)
      update(path, markOf(path, stat))
    }
    if (writing.length) this.#scheduleWritingCheck(state)
    const marks: DirMarks = {}
    for (const dir of touched) marks[dir] = state.counts.get(dir) ?? { added: 0, modified: 0 }
    const stillWriting = [...state.writing.entries()]
      .filter(([, at]) => now - at < writingMs)
      .map(([path]) => path)
      .slice(0, WRITING_LIST_LIMIT)
    this.#broadcast(state, { type: 'changed', dirs: [...dirs].sort(), marks, writing: stillWriting })
  }

  #scheduleWritingCheck(state: ProjectState) {
    if (state.writingTimer) return
    const writingMs = this.#options.writingMs ?? WRITING_MS
    state.writingTimer = setTimeout(() => {
      state.writingTimer = null
      const now = this.#now()
      let any = false
      for (const [path, at] of state.writing) {
        if (now - at >= writingMs) {
          state.pending.add(path)
          any = true
        }
      }
      if (any) this.#kick(state)
      if (state.writing.size) this.#scheduleWritingCheck(state)
    }, writingMs)
    state.writingTimer.unref?.()
  }

  #poll(state: ProjectState) {
    const now = this.#now()
    for (const [dir, at] of state.listed) {
      if (now - at > LISTED_FRESH_MS) {
        state.listed.delete(dir)
        state.polled.delete(dir)
        continue
      }
      const sig = this.#signature(state, dir)
      const before = state.polled.get(dir)
      state.polled.set(dir, { sig })
      if (!before || before.sig === sig) continue
      const names = new Set(sig.split('\n').map((line) => line.split('\t')[0] as string))
      for (const name of names) if (name) state.pending.add(dir ? `${dir}/${name}` : name)
      for (const name of before.sig.split('\n').map((line) => line.split('\t')[0] as string))
        if (name && !names.has(name)) state.pending.add(dir ? `${dir}/${name}` : name)
    }
    if (state.pending.size) this.#kick(state)
  }

  #signature(state: ProjectState, dir: string) {
    const full = dir ? join(state.root, dir) : state.root
    try {
      return readdirSync(full)
        .sort()
        .map((name) => {
          try {
            const stat = statSync(join(full, name))
            return `${name}\t${stat.size}\t${Math.round(stat.mtimeMs)}\t${Math.round(stat.ctimeMs)}`
          } catch {
            return `${name}\t-`
          }
        })
        .join('\n')
    } catch {
      return ''
    }
  }

  noteListed(projectId: string, dir: string) {
    const state = this.#projects.get(projectId)
    if (!state) return
    state.listed.set(dir, this.#now())
    if (!state.polled.has(dir) && state.pollTimer) state.polled.set(dir, { sig: this.#signature(state, dir) })
  }

  writingOf(projectId: string) {
    const state = this.#projects.get(projectId)
    if (!state) return null
    const now = this.#now()
    const writingMs = this.#options.writingMs ?? WRITING_MS
    return (path: string) => {
      const at = state.writing.get(path)
      return at !== undefined && now - at < writingMs
    }
  }

  markOf(projectId: string) {
    const markOf = this.#options.seen.markOf(projectId)
    const writing = this.writingOf(projectId)
    return (path: string, stat: Pick<Stats, 'birthtimeMs' | 'mtimeMs' | 'ctimeMs'>): FileMark | null =>
      writing?.(path) ? 'writing' : markOf(path, stat)
  }

  noteSeen(projectId: string, paths: readonly string[]) {
    const state = this.#projects.get(projectId)
    if (!state) return
    const touched = new Set<string>()
    const all = paths.includes('')
    for (const [path, mark] of [...state.index]) {
      if (!all && !paths.some((seen) => path === seen || path.startsWith(`${seen}/`))) continue
      state.index.delete(path)
      for (const dir of addCount(state.counts, path, mark, -1)) touched.add(dir)
    }
    const marks: DirMarks = {}
    for (const dir of touched) marks[dir] = state.counts.get(dir) ?? { added: 0, modified: 0 }
    this.#broadcast(state, { type: 'seen', paths: [...paths], marks })
  }

  counts(projectId: string) {
    return this.#projects.get(projectId)?.counts ?? null
  }
}
