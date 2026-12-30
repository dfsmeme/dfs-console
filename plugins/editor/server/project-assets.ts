import { createHash } from 'node:crypto'
import { createReadStream, type Stats } from 'node:fs'
import { lstat, mkdir, readFile, realpath, rm, stat } from 'node:fs/promises'
import path from 'node:path'
import {
  type AddProjectAssetRequest,
  type AddProjectAssetResponse,
  ASSET_API,
  ASSET_ID_PATTERN,
  ASSETS_PLUGIN_ID,
  type AssetBrief,
  AssetContent,
  AssetRefsResponse,
  copyOf,
  defaultAssetPath,
  isAssetPath,
  isReferencePath,
  type PathTaken,
  type RemoveProjectAssetRequest,
  type RemoveProjectAssetResponse,
  referenceAssetPath,
  renamedAssetPath,
  type ToolFileWrite,
} from '@dfs/contracts'
import type {
  LibraryConnection,
  ProjectAssetEntry,
  ProjectAssetProblem,
  ProjectAssetState,
  ProjectAssetsState,
  PullMethod,
} from '../shared/api.ts'
import { ASSET_MANIFEST_PATH, LEGACY_ASSET_MANIFEST_PATH } from '../shared/asset-manifest.ts'
import { writeAtomically } from './atomic-write.ts'
import { projectAssetsCopy } from './copy/project-assets.ts'
import { pullCopy } from './copy/pull.ts'
import { syncAssetGitignore } from './gitignore.ts'
import { type HostClient, STANDALONE_LIBRARY } from './host-client.ts'
import { removeProjectAsset } from './project-asset-remove.ts'
import { pathPresent, pullAssetFile, removeStaleTemps, repoFilePath } from './pull.ts'

export interface ProjectRef {
  assetId: string
  path: string
}

export interface LibraryApi {
  protectedFile(file: string, created?: string): Promise<boolean>
  register(refs: readonly ProjectRef[]): Promise<AssetRefsResponse>
  content(id: string, preserve?: boolean): Promise<AssetContent>
  open(id: string, signal: AbortSignal): Promise<Response>
}

export function hostLibrary(host: HostClient): LibraryApi {
  return {
    protectedFile: async (file, created) => {
      const info = await lstat(file, { bigint: true }).catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return null
        throw error
      })
      if (info && (!info.isFile() || (await realpath(file)) !== file)) return true
      const result = await host.json(null, ASSETS_PLUGIN_ID, ASSET_API.protectedFile, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ file, created, identity: info ? `${info.dev}-${info.ino}` : null }),
      })
      if (!isRecord(result) || typeof result.protected !== 'boolean') throw new Error(copyOf(projectAssetsCopy).source)
      return result.protected
    },
    register: async (refs) =>
      AssetRefsResponse.parse(
        await host.json(null, ASSETS_PLUGIN_ID, ASSET_API.refs, {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ refs }),
        }),
      ),
    content: async (id, preserve) =>
      AssetContent.parse(await host.json(null, ASSETS_PLUGIN_ID, ASSET_API.content(id, preserve))),
    open: (id, signal) => host.callPlugin(null, ASSETS_PLUGIN_ID, ASSET_API.file(id), { signal }),
  }
}

export const NOT_IN_LIBRARY = (): string => copyOf(projectAssetsCopy).noAsset
export const LOCAL_NOT_IN_LIBRARY = (): string => copyOf(projectAssetsCopy).notAsset
export const PULL_WAIT_MS = 10 * 60 * 1000
const RETRY_MS = 15_000
const PROGRESS_MS = 250
const WATCH_MS = 2000

export type ManifestRead =
  | { kind: 'broken'; reason: string; file: string }
  | {
      kind: 'ok'
      file: string
      raw: Record<string, unknown> | null
      entries: ParsedEntry[]
      problems: ProjectAssetProblem[]
    }

export interface ParsedEntry {
  index: number
  id: string
  path: string
}

interface PullInfo {
  state: 'queued' | 'pulling' | 'failed'
  bytes: number
  total: number | null
  error: string | null
}

export interface AssetTarget {
  root: string
  folder: string
}

export interface ProjectAssetsOptions {
  repoDir: string
  library: LibraryApi | null
  target?: () => AssetTarget | null
  hashCacheFile?: string
  standaloneReason?: string
  onChange?: (state: ProjectAssetsState) => void
  log?: (message: string) => void
  reflink?: (from: string, to: string) => Promise<void>
  retryMs?: number
  report?: TransferReporter | null
  reportMs?: number
}

export interface TransferReport {
  threadId: string
  id?: string | undefined
  name: string
  total: number
  bytes: number
  state: 'running' | 'done' | 'failed' | 'stopped'
  error: string | null
}

export type TransferReporter = (report: TransferReport) => Promise<{ id: string; stop: boolean } | null>

const REPORT_MS = 1000

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

async function readText(file: string) {
  return readFile(file, 'utf8').catch(() => null)
}

const ASSET_ID = new RegExp(`^${ASSET_ID_PATTERN}$`)

export const BAD_PATH = (): string => copyOf(projectAssetsCopy).badPath

function parseEntry(value: unknown, index: number): ParsedEntry | ProjectAssetProblem {
  const fields = isRecord(value) ? value : {}
  const id = typeof fields.id === 'string' ? fields.id : null
  const repoPath = typeof fields.path === 'string' ? fields.path : null
  if (!isRecord(value)) return { index, id, path: repoPath, reason: copyOf(projectAssetsCopy).badEntry }
  if (id === null || !ASSET_ID.test(id)) return { index, id, path: repoPath, reason: copyOf(projectAssetsCopy).badId }
  if (repoPath === null || !isAssetPath(repoPath))
    return { index, id, path: repoPath, reason: copyOf(projectAssetsCopy).badPathIgnored(BAD_PATH()) }
  return { index, id, path: repoPath }
}

function isProblem(value: ParsedEntry | ProjectAssetProblem): value is ProjectAssetProblem {
  return 'reason' in value
}

export async function readAssetManifest(repoDir: string): Promise<ManifestRead> {
  const file = ASSET_MANIFEST_PATH
  const text = await readText(repoFilePath(repoDir, file))
  if (text === null) return { kind: 'ok', file, raw: null, entries: [], problems: [] }
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch (error) {
    return { kind: 'broken', reason: copyOf(projectAssetsCopy).badJson(file, (error as Error).message), file }
  }
  if (!isRecord(raw) || !Array.isArray(raw.assets)) {
    return { kind: 'broken', reason: copyOf(projectAssetsCopy).noAssets(file), file }
  }
  const entries: ParsedEntry[] = []
  const problems: ProjectAssetProblem[] = []
  const seen = new Map<string, number>()
  raw.assets.forEach((value, index) => {
    const parsed = parseEntry(value, index)
    if (isProblem(parsed)) {
      problems.push(parsed)
      return
    }
    entries.push(parsed)
    const first = seen.get(parsed.path)
    if (first === undefined) seen.set(parsed.path, index)
    else
      problems.push({
        ...parsed,
        reason: copyOf(projectAssetsCopy).duplicate(first + 1),
      })
  })
  problems.sort((a, b) => a.index - b.index)
  return { kind: 'ok', file, raw, entries, problems }
}

export async function migrateLegacyManifest(repoDir: string): Promise<number> {
  if (await pathPresent(repoFilePath(repoDir, ASSET_MANIFEST_PATH))) return 0
  const text = await readText(repoFilePath(repoDir, LEGACY_ASSET_MANIFEST_PATH))
  if (text === null) return 0
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return 0
  }
  if (!isRecord(raw) || !Array.isArray(raw.assets) || raw.assets.length === 0) return 0
  const file = repoFilePath(repoDir, ASSET_MANIFEST_PATH)
  await mkdir(path.dirname(file), { recursive: true })
  await writeAtomically(file, `${JSON.stringify({ assets: raw.assets }, null, 2)}\n`)
  return raw.assets.length
}

export function isInsideDir(repoPath: string, dir: string) {
  return dir === '' || dir === '.' || repoPath.startsWith(`${dir.replace(/\/+$/, '')}/`)
}

export function mismatchReason(repoPath: string, asset: AssetBrief) {
  return copyOf(projectAssetsCopy).conflict(repoPath, asset.name)
}

interface HashRecord {
  ctimeMs: number
  size: number
  mtimeMs: number
  ino: number
  sha256: string
}

function sameFile(record: Pick<HashRecord, 'size' | 'mtimeMs' | 'ino' | 'ctimeMs'>, info: Stats) {
  return (
    record.ctimeMs === info.ctimeMs &&
    record.size === info.size &&
    record.mtimeMs === info.mtimeMs &&
    record.ino === info.ino
  )
}

async function sha256Of(file: string) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(file)) hash.update(chunk as Buffer)
  return hash.digest('hex')
}

export class FileHashes {
  readonly #file: string | null
  readonly #records = new Map<string, HashRecord>()
  readonly #pending = new Map<string, Promise<string>>()
  #loaded: Promise<void> | null = null
  #changed = false
  hashed = 0

  constructor(file: string | null) {
    this.#file = file
  }

  async #load() {
    if (!this.#file) return
    try {
      const saved = JSON.parse(await readFile(this.#file, 'utf8')) as {
        version: number
        files: Record<string, HashRecord>
      }
      if (saved.version !== 1 || !isRecord(saved.files)) return
      for (const [key, record] of Object.entries(saved.files)) {
        if (typeof record?.sha256 === 'string' && !this.#records.has(key)) this.#records.set(key, record)
      }
    } catch {}
  }

  #ready() {
    this.#loaded ??= this.#load()
    return this.#loaded
  }

  async sha256(key: string, file: string, info: Stats) {
    await this.#ready()
    const known = this.#records.get(key)
    if (known && sameFile(known, info)) return known.sha256
    const id = JSON.stringify([file, info.ino, info.size, info.mtimeMs, info.ctimeMs])
    const pending = this.#pending.get(id)
    if (pending) return pending
    const task = this.#hash(key, file, info).finally(() => this.#pending.delete(id))
    this.#pending.set(id, task)
    return task
  }

  async #hash(key: string, file: string, info: Stats) {
    const sha256 = await sha256Of(file)
    this.hashed += 1
    const after = await stat(file).catch(() => null)
    if (after && sameFile(after, info)) this.remember(key, info, sha256)
    return sha256
  }

  remember(key: string, info: Stats, sha256: string) {
    this.#records.set(key, { ctimeMs: info.ctimeMs, size: info.size, mtimeMs: info.mtimeMs, ino: info.ino, sha256 })
    this.#changed = true
  }

  async save(keep: ReadonlySet<string>) {
    await this.#ready()
    for (const key of [...this.#records.keys()]) {
      if (keep.has(key)) continue
      this.#records.delete(key)
      this.#changed = true
    }
    if (!this.#file || !this.#changed) return
    this.#changed = false
    await mkdir(path.dirname(this.#file), { recursive: true })
    await writeAtomically(this.#file, JSON.stringify({ version: 1, files: Object.fromEntries(this.#records) }))
  }
}

function firstByPath(entries: readonly ParsedEntry[]) {
  const seen = new Set<string>()
  return entries.filter((entry) => {
    if (seen.has(entry.path)) return false
    seen.add(entry.path)
    return true
  })
}

export function manifestRefs(entries: readonly ParsedEntry[]): ProjectRef[] {
  return firstByPath(entries).map((entry) => ({ assetId: entry.id, path: entry.path }))
}

export class ProjectAssets {
  readonly #options: ProjectAssetsOptions
  #writes: Promise<unknown> = Promise.resolve()
  readonly #controller = new AbortController()
  readonly #briefs = new Map<string, AssetBrief | null>()
  readonly #pulls = new Map<string, PullInfo>()
  readonly #stops = new Map<string, AbortController>()
  readonly #methods = new Map<string, PullMethod>()
  readonly #waiters = new Set<() => void>()
  readonly #swept = new Set<string>()
  #pending: string[] = []
  #worker: Promise<void> | null = null
  #registered: string | null = null
  #library: LibraryConnection
  #libraryError: string | null
  #running: Promise<ProjectAssetsState> | null = null
  #again = false
  #force = false
  #retry: NodeJS.Timeout | null = null
  #progressTimer: NodeJS.Timeout | null = null
  #watchTimer: NodeJS.Timeout | null = null
  #manifestStamp: string | null = null
  #ignored: string | null = null
  #state: ProjectAssetsState
  readonly hashes: FileHashes

  constructor(options: ProjectAssetsOptions) {
    this.#options = options
    this.hashes = new FileHashes(options.hashCacheFile ?? null)
    this.#library = options.library ? 'ok' : 'standalone'
    this.#libraryError = options.library ? null : (options.standaloneReason ?? STANDALONE_LIBRARY())
    this.#state = {
      available: 'readonly',
      reason: copyOf(projectAssetsCopy).reading,
      file: ASSET_MANIFEST_PATH,
      entries: [],
      problems: [],
      library: this.#library,
      libraryError: this.#libraryError,
    }
  }

  state() {
    return this.#state
  }

  async #stamp() {
    const info = await stat(repoFilePath(this.#options.repoDir, ASSET_MANIFEST_PATH)).catch(() => null)
    return info ? `${info.ino}:${info.size}:${info.mtimeMs}` : 'none'
  }

  watch(intervalMs = WATCH_MS) {
    if (this.#watchTimer || this.#controller.signal.aborted) return
    this.#watchTimer = setInterval(() => {
      void this.#stamp().then((stamp) => {
        if (this.#manifestStamp === null || stamp === this.#manifestStamp) return
        void this.refresh()
      })
    }, intervalMs)
    this.#watchTimer.unref?.()
  }

  refresh(options: { force?: boolean; writes?: ToolFileWrite[] } = {}): Promise<ProjectAssetsState> {
    if (options.force) this.#force = true
    if (this.#running) {
      this.#again = true
      return this.#running
    }
    this.#running = this.#loop(options.writes).finally(() => {
      this.#running = null
    })
    return this.#running
  }

  async #loop(writes?: ToolFileWrite[]) {
    do {
      this.#again = false
      const force = this.#force
      this.#force = false
      await this.#refreshOnce(force, writes)
      writes = undefined
    } while (this.#again)
    return this.#state
  }

  async #register(refs: ProjectRef[], force: boolean) {
    const library = this.#options.library
    if (!library) return
    const key = JSON.stringify(refs)
    if (!force && key === this.#registered && this.#library === 'ok') return
    try {
      const answer = await library.register(refs)
      for (const [id, brief] of Object.entries(answer.assets)) this.#briefs.set(id, brief)
      this.#registered = key
      this.#library = 'ok'
      this.#libraryError = null
      for (const [repoPath, info] of this.#pulls) if (info.state === 'failed') this.#pulls.delete(repoPath)
    } catch (error) {
      this.#library = 'unreachable'
      this.#libraryError = (error as Error).message
      this.#scheduleRetry()
    }
  }

  #scheduleRetry() {
    if (this.#retry || this.#controller.signal.aborted) return
    this.#retry = setTimeout(() => {
      this.#retry = null
      void this.refresh({ force: true })
    }, this.#options.retryMs ?? RETRY_MS)
    this.#retry.unref?.()
  }

  async #migrate() {
    const run = this.#writes.then(() => migrateLegacyManifest(this.#options.repoDir))
    this.#writes = run.catch(() => {})
    const moved = await run.catch((error: Error) => {
      this.#options.log?.(copyOf(projectAssetsCopy).legacyFailed(LEGACY_ASSET_MANIFEST_PATH, error.message))
      return 0
    })
    if (moved)
      this.#options.log?.(copyOf(projectAssetsCopy).legacyMoved(LEGACY_ASSET_MANIFEST_PATH, moved, ASSET_MANIFEST_PATH))
  }

  async #syncIgnore(paths: string[], writes?: ToolFileWrite[]) {
    const key = JSON.stringify(paths)
    if (key === this.#ignored) return
    try {
      await syncAssetGitignore(this.#options.repoDir, paths, writes)
      this.#ignored = key
    } catch (error) {
      this.#options.log?.(copyOf(projectAssetsCopy).gitignoreFailed((error as Error).message))
    }
  }

  async #refreshOnce(force: boolean, writes?: ToolFileWrite[]) {
    await this.#migrate()
    this.#manifestStamp = await this.#stamp()
    const read = await readAssetManifest(this.#options.repoDir)
    if (read.kind !== 'ok') {
      this.#pending = []
      this.#set({
        available: read.kind,
        reason: read.reason,
        file: read.file,
        entries: [],
        problems: [],
        library: this.#library,
        libraryError: this.#libraryError,
      })
      return
    }
    if (force) this.#ignored = null
    await this.#syncIgnore(
      firstByPath(read.entries).map((entry) => entry.path),
      writes,
    )
    await this.#register(manifestRefs(read.entries), force)
    const targets = firstByPath(read.entries)
    const unswept = targets
      .map((entry) => path.dirname(repoFilePath(this.#options.repoDir, entry.path)))
      .filter((dir) => !this.#swept.has(dir))
    for (const dir of unswept) this.#swept.add(dir)
    if (this.#options.library) await removeStaleTemps(unswept, this.#options.library.protectedFile)
    const entries: ProjectAssetEntry[] = []
    for (const entry of targets) entries.push(await this.#entryState(entry))
    await this.hashes
      .save(new Set(targets.map((entry) => entry.path)))
      .catch((error: Error) => this.#options.log?.(copyOf(projectAssetsCopy).hashFailed(error.message)))
    const queued = entries.filter((entry) => entry.state === 'queued').map((entry) => entry.path)
    this.#pending = queued
    for (const repoPath of queued) {
      if (!this.#pulls.has(repoPath)) this.#pulls.set(repoPath, { state: 'queued', bytes: 0, total: null, error: null })
    }
    this.#set({
      available: 'ok',
      reason: null,
      file: read.file,
      entries,
      problems: read.problems,
      library: this.#library,
      libraryError: this.#libraryError,
    })
    this.#kick()
  }

  async #entryState(entry: ParsedEntry): Promise<ProjectAssetEntry> {
    const brief = this.#briefs.get(entry.id)
    const base = {
      index: entry.index,
      id: entry.id,
      path: entry.path,
      publicPath: null,
      bytes: 0,
      total: brief?.size ?? null,
      error: null,
      method: this.#methods.get(entry.path) ?? null,
      asset: brief ?? null,
    }
    const info = this.#pulls.get(entry.path)
    if (info?.state === 'pulling') return { ...base, ...info, state: 'pulling' }
    const file = repoFilePath(this.#options.repoDir, entry.path)
    if (await pathPresent(file)) {
      if (info?.state !== 'queued') this.#pulls.delete(entry.path)
      if (brief === null) return { ...base, state: 'unknown', error: LOCAL_NOT_IN_LIBRARY() }
      if (brief && !(await this.#holds(entry.path, file, brief))) {
        return { ...base, state: 'mismatch', error: mismatchReason(entry.path, brief) }
      }
      return { ...base, state: 'present', bytes: brief?.size ?? 0 }
    }
    if (brief === null) return { ...base, state: 'unknown' }
    if (brief === undefined || this.#library !== 'ok') return { ...base, state: 'waiting' }
    if (info?.state === 'failed') return { ...base, ...info, state: 'failed' }
    return { ...base, state: 'queued' }
  }

  async #holds(repoPath: string, file: string, asset: AssetBrief) {
    const info = await stat(file).catch(() => null)
    if (!info?.isFile() || info.size !== asset.size) return false
    const sha256 = await this.hashes.sha256(repoPath, file, info).catch(() => null)
    return sha256 === asset.hash
  }

  async #remember(repoPath: string, asset: AssetBrief) {
    const file = repoFilePath(this.#options.repoDir, repoPath)
    const info = await stat(file).catch(() => null)
    if (info?.isFile() && info.size === asset.size) {
      this.hashes.remember(repoPath, info, asset.hash)
      await this.#options.library?.protectedFile(file, repoPath).catch(() => {})
    }
  }

  #set(next: ProjectAssetsState) {
    if (JSON.stringify(next) === JSON.stringify(this.#state)) return
    this.#state = next
    this.#options.onChange?.(next)
    for (const waiter of [...this.#waiters]) waiter()
  }

  #patchEntry(repoPath: string, patch: Partial<ProjectAssetEntry> & { state: ProjectAssetState }) {
    this.#set({
      ...this.#state,
      entries: this.#state.entries.map((entry) => (entry.path === repoPath ? { ...entry, ...patch } : entry)),
    })
  }

  #kick() {
    if (this.#worker || !this.#pending.length || !this.#options.library) return
    this.#worker = this.#work().finally(() => {
      this.#worker = null
      if (this.#pending.length && !this.#controller.signal.aborted) this.#kick()
    })
  }

  async #work() {
    const library = this.#options.library
    while (library && !this.#controller.signal.aborted) {
      const repoPath = this.#pending.shift()
      if (!repoPath) return
      const entry = this.#state.entries.find((candidate) => candidate.path === repoPath)
      if (entry?.state !== 'queued') continue
      await this.#pullOne(library, entry)
      await this.refresh()
    }
  }

  async #pullOne(library: LibraryApi, entry: ProjectAssetEntry) {
    const info: PullInfo = { state: 'pulling', bytes: 0, total: entry.asset?.size ?? null, error: null }
    this.#pulls.set(entry.path, info)
    this.#patchEntry(entry.path, { state: 'pulling', bytes: 0, error: null })
    let content: AssetContent
    try {
      content = await library.content(entry.id, true)
    } catch (error) {
      this.#pulls.delete(entry.path)
      this.#library = 'unreachable'
      this.#libraryError = (error as Error).message
      this.#scheduleRetry()
      return
    }
    if (!content.asset) {
      this.#pulls.delete(entry.path)
      this.#briefs.set(entry.id, null)
      return
    }
    const asset = content.asset
    this.#briefs.set(entry.id, asset)
    info.total = asset.size
    const own = new AbortController()
    this.#stops.set(entry.path, own)
    try {
      await this.#pullWith(library, entry, info, asset, content, AbortSignal.any([this.#controller.signal, own.signal]))
    } finally {
      if (this.#stops.get(entry.path) === own) this.#stops.delete(entry.path)
    }
  }

  async #pullWith(
    library: LibraryApi,
    entry: ProjectAssetEntry,
    info: PullInfo,
    asset: AssetBrief,
    content: AssetContent,
    signal: AbortSignal,
  ) {
    const fail = (error: string) => {
      this.#pulls.set(entry.path, { ...info, state: 'failed', error })
      this.#options.log?.(copyOf(projectAssetsCopy).pullFailed(entry.id, entry.path, error))
    }
    if (await this.#protected(entry.path).catch(() => true)) return fail(copyOf(projectAssetsCopy).source)
    const result = await pullAssetFile({
      repoDir: this.#options.repoDir,
      repoPath: entry.path,
      source: content.localPath
        ? { kind: 'local', file: content.localPath }
        : { kind: 'http', open: (abort) => library.open(entry.id, abort) },
      size: asset.size,
      hash: asset.hash,
      signal,
      reflink: this.#options.reflink,
      hardlink: !content.independent && isReferencePath(entry.path),
      onProgress: (bytes) => {
        info.bytes = bytes
        this.#progressTimer ??= setTimeout(() => {
          this.#progressTimer = null
          if (info.state === 'pulling') this.#patchEntry(entry.path, { state: 'pulling', bytes: info.bytes })
        }, PROGRESS_MS)
      },
    })
    if (this.#progressTimer) clearTimeout(this.#progressTimer)
    this.#progressTimer = null
    if (!result.ok) {
      if (content.localPath && !signal.aborted) {
        const retried = await pullAssetFile({
          repoDir: this.#options.repoDir,
          repoPath: entry.path,
          source: { kind: 'http', open: (abort) => library.open(entry.id, abort) },
          size: asset.size,
          hash: asset.hash,
          signal,
        })
        if (retried.ok) {
          this.#pulls.delete(entry.path)
          if (retried.method) {
            this.#methods.set(entry.path, retried.method)
            await this.#remember(entry.path, asset)
          }
          return
        }
      }
      fail(result.error)
      return
    }
    this.#pulls.delete(entry.path)
    if (result.method) {
      this.#methods.set(entry.path, result.method)
      await this.#remember(entry.path, asset)
    }
  }

  waitFor(repoPath: string, timeoutMs = PULL_WAIT_MS): Promise<ProjectAssetEntry | null> {
    const settled = () => {
      const entry = this.#state.entries.find((candidate) => candidate.path === repoPath)
      if (!entry) return { done: true, entry: null }
      return { done: !['queued', 'pulling'].includes(entry.state), entry }
    }
    const now = settled()
    if (now.done) return Promise.resolve(now.entry)
    return new Promise((resolve) => {
      const finish = (entry: ProjectAssetEntry | null) => {
        clearTimeout(timer)
        this.#waiters.delete(check)
        resolve(entry)
      }
      const check = () => {
        const next = settled()
        if (next.done) finish(next.entry)
      }
      const timer = setTimeout(() => finish(settled().entry), timeoutMs)
      this.#waiters.add(check)
    })
  }

  stopPull(repoPath: string) {
    this.#stops.get(repoPath)?.abort()
  }

  #pullBytes(repoPath: string) {
    const info = this.#pulls.get(repoPath)
    return info?.state === 'pulling' ? info.bytes : 0
  }

  #watchPull(repoPath: string, asset: AssetBrief, threadId: string) {
    const report = this.#options.report
    if (!report) return { end: async (_state: TransferReport['state'], _error: string | null) => {} }
    let id: string | undefined
    let ended = false
    let sending: Promise<unknown> = Promise.resolve()
    const send = (state: TransferReport['state'], error: string | null) => {
      sending = sending
        .then(() =>
          report({
            threadId,
            id,
            name: asset.name,
            total: asset.size,
            bytes: state === 'done' ? asset.size : this.#pullBytes(repoPath),
            state,
            error,
          }),
        )
        .then((answer) => {
          if (!answer) return
          id = answer.id
          if (answer.stop && !ended) this.stopPull(repoPath)
        })
        .catch(() => {})
      return sending
    }
    const every = this.#options.reportMs ?? REPORT_MS
    const timer = setInterval(() => {
      if (!ended) void send('running', null)
    }, every)
    timer.unref?.()
    return {
      end: async (state: TransferReport['state'], error: string | null) => {
        ended = true
        clearInterval(timer)
        await sending
        if (id) await send(state, error)
      },
    }
  }

  async add(
    request: AddProjectAssetRequest,
    options: { wait?: boolean; threadId?: string | null; writes?: ToolFileWrite[] } = {},
  ): Promise<AddProjectAssetResponse> {
    const library = this.#options.library
    if (!library) return { ok: false, error: this.#options.standaloneReason ?? STANDALONE_LIBRARY() }
    let content: AssetContent
    try {
      content = await library.content(request.assetId, true)
    } catch (error) {
      return { ok: false, error: copyOf(projectAssetsCopy).cantConnect((error as Error).message) }
    }
    const asset = content.asset
    if (!asset) return { ok: false, error: NOT_IN_LIBRARY() }
    const target = this.#options.target?.() ?? { root: '', folder: '' }
    const run = this.#writes.then(() =>
      this.#append(asset, request, target, !!content.independent, options.writes).catch(
        (error: Error): { ok: false; error: string; taken?: PathTaken } => ({
          ok: false,
          error: copyOf(projectAssetsCopy).writeFailed(error.message),
        }),
      ),
    )
    this.#writes = run.catch(() => {})
    const written = await run
    if (!written.ok) return { ok: false, error: written.error, ...(written.taken ? { taken: written.taken } : {}) }
    const { repoPath, added } = written
    const also = written.also.length ? { also: written.also } : {}
    if (written.replaced) {
      this.#pulls.delete(repoPath)
      this.#methods.delete(repoPath)
    }
    await this.refresh({ force: true, writes: added ? options.writes : undefined })
    const method = () => this.#methods.get(repoPath) ?? null
    if (!options.wait) {
      const entry = this.#state.entries.find((candidate) => candidate.path === repoPath)
      if (entry?.state === 'mismatch') return { ok: false, error: entry.error ?? mismatchReason(repoPath, asset) }
      return { ok: true, path: repoPath, added, pulled: entry?.state === 'present', method: method(), ...also }
    }
    const watch = options.threadId ? this.#watchPull(repoPath, asset, options.threadId) : null
    const waited = await this.waitFor(repoPath)
    const entry = waited && waited.id !== asset.id ? null : waited
    if (watch) {
      const stopped = entry?.state === 'failed' && entry.error === copyOf(pullCopy).stopped
      await watch.end(
        entry?.state === 'present' ? 'done' : stopped ? 'stopped' : 'failed',
        entry?.state === 'present' || stopped ? null : (entry?.error ?? null),
      )
    }
    if (entry?.state === 'present') return { ok: true, path: repoPath, added, pulled: true, method: method(), ...also }
    const gone = ['failed', 'unknown', 'mismatch', 'waiting'].includes(entry?.state ?? '')
    const retract = added && !written.replaced && gone
    if (retract) await this.#retract(repoPath, asset.id)
    if (entry?.state === 'mismatch') return { ok: false, error: entry.error ?? mismatchReason(repoPath, asset) }
    const reason =
      entry?.state === 'failed'
        ? (entry.error ?? copyOf(projectAssetsCopy).unknown)
        : entry?.state === 'unknown'
          ? NOT_IN_LIBRARY()
          : entry?.state === 'waiting'
            ? copyOf(projectAssetsCopy).libraryLost
            : waited && !entry
              ? copyOf(projectAssetsCopy).swapped
              : entry
                ? copyOf(projectAssetsCopy).pulling
                : copyOf(projectAssetsCopy).noLine
    return {
      ok: false,
      error: retract
        ? copyOf(projectAssetsCopy).notAdded(repoPath, reason)
        : copyOf(projectAssetsCopy).written(repoPath, reason),
    }
  }

  async #retract(repoPath: string, assetId: string) {
    const { repoDir } = this.#options
    const run = this.#writes.then(async () => {
      const read = await readAssetManifest(repoDir)
      if (read.kind !== 'ok' || !read.raw || !Array.isArray(read.raw.assets)) return
      const rows = read.raw.assets.filter((row) => !(isRecord(row) && row.path === repoPath && row.id === assetId))
      if (rows.length === read.raw.assets.length) return
      await writeAtomically(
        repoFilePath(repoDir, read.file),
        `${JSON.stringify({ ...read.raw, assets: rows }, null, 2)}\n`,
      )
    })
    this.#writes = run.catch(() => {})
    await run.catch(() => {})
    this.#pulls.delete(repoPath)
    this.#methods.delete(repoPath)
    await this.refresh({ force: true })
  }

  async #protected(repoPath: string) {
    return this.#options.library?.protectedFile(repoFilePath(this.#options.repoDir, repoPath)) ?? true
  }
  async #occupied(entries: readonly ParsedEntry[], repoPath: string) {
    const holder = entries.find((entry) => entry.path === repoPath)
    if (holder) return holder.id
    return (await pathPresent(repoFilePath(this.#options.repoDir, repoPath))) ? '' : null
  }

  async #freeRename(entries: readonly ParsedEntry[], repoPath: string, asset: AssetBrief, same = false) {
    for (let n = 2; ; n++) {
      const candidate = renamedAssetPath(repoPath, n)
      const holder = await this.#occupied(entries, candidate)
      if (await this.#protected(candidate)) continue
      if (holder === null || holder === asset.id) return candidate
      if (
        same &&
        holder === '' &&
        (await this.#holds(candidate, repoFilePath(this.#options.repoDir, candidate), asset))
      )
        return candidate
    }
  }

  async #append(
    asset: AssetBrief,
    request: AddProjectAssetRequest,
    target: AssetTarget,
    independent: boolean,
    writes?: ToolFileWrite[],
  ): Promise<
    | { ok: true; repoPath: string; added: boolean; replaced: boolean; also: string[] }
    | { ok: false; error: string; taken?: PathTaken }
  > {
    const fail = (error: string, taken?: PathTaken) => ({ ok: false as const, error, ...(taken ? { taken } : {}) })
    await migrateLegacyManifest(this.#options.repoDir)
    const read = await readAssetManifest(this.#options.repoDir)
    if (read.kind !== 'ok') return fail(read.reason)
    const raw = read.raw ?? { assets: [] }
    let rows = Array.isArray(raw.assets) ? raw.assets : []
    const taken = new Set(read.entries.map((entry) => entry.path))
    const mine = read.entries.filter((entry) => entry.id === asset.id)
    const kept = (repoPath: string) => ({ ok: true as const, repoPath, added: false, replaced: false, also: [] })
    const broken = (repoPath: string) =>
      this.#state.entries.some((entry) => entry.path === repoPath && entry.state === 'mismatch')
    const usable: ParsedEntry[] = []
    for (const entry of mine) {
      if (request.adopt && broken(entry.path)) continue
      if (!(await this.#protected(entry.path))) usable.push(entry)
    }
    if (request.adopt === 'reference' && !request.path && usable[0]) return kept(usable[0].path)
    const existing = usable.find((entry) => isInsideDir(entry.path, target.root))
    let wanted =
      request.path ??
      (existing
        ? existing.path
        : request.adopt === 'reference'
          ? referenceAssetPath(asset)
          : defaultAssetPath(asset, target.folder, taken))
    if (!isAssetPath(wanted)) return fail(copyOf(projectAssetsCopy).badWanted(BAD_PATH(), wanted))
    const conflict = request.conflict ?? (request.adopt ? 'rename' : undefined)
    const same = (repoPath: string) => this.#holds(repoPath, repoFilePath(this.#options.repoDir, repoPath), asset)
    const holder = await this.#occupied(read.entries, wanted)
    const guarded = await this.#protected(wanted)
    if (!guarded && holder === asset.id) return kept(wanted)
    let replaced = false
    const adoptExisting = !guarded && !independent && request.adopt && holder === '' && (await same(wanted))
    if (guarded || (holder !== null && !adoptExisting)) {
      const file = repoFilePath(this.#options.repoDir, wanted)
      if (!conflict || (guarded && conflict === 'replace')) {
        const reason = guarded
          ? copyOf(projectAssetsCopy).source
          : holder
            ? copyOf(projectAssetsCopy).taken(wanted, holder)
            : copyOf(projectAssetsCopy).exists(wanted)
        return fail(reason, { path: wanted, renamed: await this.#freeRename(read.entries, wanted, asset) })
      }
      if (conflict === 'rename') {
        wanted = await this.#freeRename(read.entries, wanted, asset, !independent && Boolean(request.adopt))
        if ((await this.#occupied(read.entries, wanted)) === asset.id) return kept(wanted)
      } else {
        const info = await stat(file).catch(() => null)
        if (info?.isDirectory()) return fail(copyOf(projectAssetsCopy).isFolder(wanted))
        if (await this.#protected(wanted)) return fail(copyOf(projectAssetsCopy).source)
        await rm(file, { force: true })
        rows = rows.filter((row) => !(isRecord(row) && row.path === wanted))
        replaced = true
      }
    }
    const next = { ...raw, assets: [...rows, { id: asset.id, path: wanted }] }
    const file = repoFilePath(this.#options.repoDir, read.file)
    await mkdir(path.dirname(file), { recursive: true })
    await writeAtomically(file, `${JSON.stringify(next, null, 2)}\n`, writes && { path: read.file, files: writes })
    const also = usable
      .map((entry) => entry.path)
      .filter((repoPath) => repoPath !== wanted && !isInsideDir(repoPath, target.root))
    return { ok: true, repoPath: wanted, added: true, replaced, also }
  }

  async remove(request: RemoveProjectAssetRequest): Promise<RemoveProjectAssetResponse> {
    const { repoDir } = this.#options
    const run = this.#writes.then(() =>
      removeProjectAsset(
        {
          repoDir,
          read: () => readAssetManifest(repoDir),
          busy: (repoPath) => ['queued', 'pulling'].includes(this.#pulls.get(repoPath)?.state ?? ''),
          unchanged: async (repoPath, id) => {
            const asset = this.#briefs.get(id) ?? (await this.brief(id)).asset
            return (
              !!asset &&
              (await this.#holds(repoPath, repoFilePath(repoDir, repoPath), asset)) &&
              !(await this.#protected(repoPath))
            )
          },
        },
        request,
      ),
    )
    this.#writes = run.catch(() => {})
    const answer = await run
    await this.refresh({ force: true })
    return answer
  }

  async brief(id: string): Promise<{ asset: AssetBrief | null; error: string | null }> {
    const library = this.#options.library
    if (!library) return { asset: null, error: this.#options.standaloneReason ?? STANDALONE_LIBRARY() }
    try {
      const content = await library.content(id)
      if (content.asset) this.#briefs.set(id, content.asset)
      return { asset: content.asset, error: content.asset ? null : NOT_IN_LIBRARY() }
    } catch (error) {
      return { asset: null, error: copyOf(projectAssetsCopy).cantConnect((error as Error).message) }
    }
  }

  async close() {
    this.#controller.abort()
    if (this.#watchTimer) clearInterval(this.#watchTimer)
    if (this.#retry) clearTimeout(this.#retry)
    if (this.#progressTimer) clearTimeout(this.#progressTimer)
    await this.#worker?.catch(() => {})
  }
}
