import { randomBytes } from 'node:crypto'
import { existsSync, lstatSync, realpathSync, rmSync } from 'node:fs'
import { mkdir, open, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  copyOf,
  ENGINE_NAMES,
  type Engine,
  type EngineProject,
  isRemoteThread,
  noEngineName,
  RENDER_NOTE_LIMIT,
  type RenderBy,
  type RenderOrigin,
  type RenderRevision,
  ROOT_ENGINE_DIR,
  renderFileVersion,
  type StoreRenderRequest,
  type StoreRenderResponse,
} from '@dfs/contracts'
import { projectIdFrom } from '@dfs/plugin-server/project-files'
import { renderFiles, renderPart, renderTarget } from '@dfs/plugin-server/render-files'
import { settingsText } from '../../shared/render-text.ts'
import {
  currentRender,
  ENGINE_DEFAULTS,
  RENDER_LOG_TAIL,
  RENDER_OUT_DIR,
  type RenderFailureInfo,
  type RenderJob,
  type RenderMedia,
  type RenderRecord,
  type RenderSettings,
  type RendersState,
  type RenderTargetInfo,
  type StartRenderRequest,
  type StartRenderResponse,
} from '../../shared/renders.ts'
import { renderEngineCopy } from '../copy/renders/engine.ts'
import { renderManagerCopy } from '../copy/renders/manager.ts'
import { type BrowserFinder, prepareRender, remotionReady, resolveTarget, targetLabel } from './engine.ts'
import { etaOf, percentOf } from './eta.ts'
import { exitReason, LOST } from './failures.ts'
import { closeStage, emptyProgress, type RunnerJob, type RunnerProgress, readProgressText } from './job.ts'
import { LogTail } from './log-tail.ts'
import { freeBytes, lastFrameThumbnail, probeRender } from './media.ts'
import { checkName, defaultNameOf, nextRoundOf, outDirOf, outFileOf, roundsInOutDir } from './names.ts'
import { isAlive, killTree, type RenderSpawn, type SpawnedRender, spawnRender } from './process.ts'
import {
  HYPERFRAMES_GENERATED,
  LEGACY_FINGERPRINT_MARK,
  readRevision,
  sameAsRecorded,
  UNKNOWN_REVISION,
} from './revision.ts'
import { makeSnapshot, removeWork } from './snapshot.ts'

export interface RenderLibrary {
  origins?(id: string, signal: AbortSignal): Promise<RenderOrigin[]>
  store(request: StoreRenderRequest): Promise<StoreRenderResponse>
}

type StoredRecord = Omit<RenderRecord, 'outExists' | 'attempt'> & { outputVersion?: string }

function outputVersion(file: string, completedAt?: number) {
  try {
    const info = lstatSync(file, { bigint: true })
    if (completedAt !== undefined && Number(info.mtimeMs) > completedAt) return null
    return info.isFile() && realpathSync(file) === file ? renderFileVersion(info) : null
  } catch {
    return null
  }
}

function needsStorage(record: StoredRecord) {
  return record.result === 'done' && (record.store.state === 'pending' || record.store.state === 'storing')
}

type StoreResult = { ok: true } | { ok: false; error: string }

export interface RenderManagerOptions {
  projectId?: string | null
  repoDir: string
  dataDir: string
  cacheDir: string
  engine: () => EngineProject | null
  library: RenderLibrary | null
  onChange: (state: RendersState) => void
  keepAlive?: () => void
  now?: () => number
  runner?: string[]
  spawn?: (options: RenderSpawn) => Promise<SpawnedRender>
  alive?: (pid: number, startTicks: string | null) => boolean
  kill?: (pid: number, startTicks: string | null) => Promise<void>
  exitGrace?: () => Promise<void>
  probe?: (file: string) => Promise<RenderMedia | null>
  revision?: (project: EngineProject) => Promise<RenderRevision>
  freeBytes?: (dir: string) => Promise<number | null>
  findBrowser?: BrowserFinder
  thumbnail?: (file: string) => Promise<Buffer | null>
  env?: NodeJS.ProcessEnv
  pollMs?: number
  keepAliveMs?: number
  sourceDebounceMs?: number
  log?: (message: string) => void
}

export interface StartOptions {
  remote?: boolean
  thread?: string | null
  machine?: string | null
}

interface ActiveFile {
  projectId?: string | null
  id: string
  round: number
  name: string
  engine: Engine
  dir: string
  composition: string
  settings: RenderSettings
  note: string
  by: RenderBy
  startedAt: number
  out: string
  part?: string
  workDir: string
  revision: RenderRevision
  pid: number | null
  startTicks: string | null
  canceling: boolean
  thread?: string | null
}

export const BUSY = (): string => copyOf(renderManagerCopy).busy
export const NOT_RENDERING = (): string => copyOf(renderManagerCopy).noJob
export const LOW_DISK_BYTES = 512 * 1024 * 1024
export const DISK_WARN_BYTES = 1024 * 1024 * 1024
export const LOGS_KEPT = 30
const HISTORY_CONCURRENCY = 4
const HISTORY_TIMEOUT_MS = 5000
export const RUNNER_FILE = fileURLToPath(new URL('./runner.ts', import.meta.url))
const STATE_THROTTLE_MS = 250
const SOURCE_DEBOUNCE_MS = 2000

function exitGrace() {
  return new Promise<void>((resolve) => setTimeout(resolve, 100))
}

function newJobId(now: number) {
  return `rnd_${now.toString(36)}${randomBytes(4).toString('hex')}`
}

export function formatBytes(bytes: number) {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`
  return `${Math.max(0, Math.round(bytes / 1024 ** 2))} MB`
}

export function cleanNote(note: string) {
  return note.replace(/\s+/g, ' ').trim().slice(0, RENDER_NOTE_LIMIT)
}

function storedComposition({ dir, composition }: StoredRecord) {
  return (dir && dir !== ROOT_ENGINE_DIR ? `${dir}/${composition}` : composition).slice(0, 200)
}

export class RenderManager {
  readonly #options: RenderManagerOptions
  readonly #now: () => number
  readonly #projectId: string | null
  #ready = false
  #dir = ''
  #cache = ''
  #records: StoredRecord[] = []
  #legacy: StoredRecord[] = []
  #legacyIds = new Set<string>()
  #savingRecords = Promise.resolve()
  #settings: RenderSettings = ENGINE_DEFAULTS
  #targets: RenderTargetInfo[] = []
  #active: ActiveFile | null = null
  #starting: string | null = null
  #progress: RunnerProgress = emptyProgress()
  #log = new LogTail()
  #fileRounds: number[] = []
  #changed: boolean | null = null
  #poll: NodeJS.Timeout | null = null
  #keepAlive: NodeJS.Timeout | null = null
  #publishTimer: NodeJS.Timeout | null = null
  #lastPublish = 0
  #sourceTimer: NodeJS.Timeout | null = null
  #finishing: Promise<void> | null = null
  #ticking = false
  #closed = false
  #loaded: Promise<void> | null = null
  #waiters = new Set<() => void>()
  #storing = new Map<string, Promise<StoreResult>>()

  constructor(options: RenderManagerOptions) {
    this.#options = options
    this.#now = options.now ?? Date.now
    this.#projectId = options.projectId ?? projectIdFrom('/', options.repoDir)
  }

  #current() {
    return this.#ready && projectIdFrom('/', this.#options.repoDir) === this.#projectId
  }

  #file(kind: 'logs' | 'exit' | 'progress' | 'jobs', id: string) {
    if (kind === 'logs' && this.#legacyIds.has(id))
      return path.join(this.#options.dataDir, 'renders', 'logs', `${id}.log`)
    const name = kind === 'logs' ? `${id}.log` : kind === 'exit' ? id : `${id}.json`
    return path.join(this.#dir, kind, name)
  }

  get #workRoot() {
    return path.join(this.#cache, 'renders')
  }

  #engineDir(dir: string) {
    return path.join(this.#options.repoDir, dir)
  }

  get rendering() {
    return this.#active !== null || this.#starting !== null || this.#finishing !== null || this.#storing.size > 0
  }

  logPath(id: string) {
    const known = this.#active?.id === id || this.#records.some((record) => record.id === id)
    return known && this.#current() ? this.#file('logs', id) : null
  }

  outPath(id: string) {
    const record = this.#records.find((entry) => entry.id === id && entry.result === 'done')
    return record && this.#current() ? (this.#output(record)?.file ?? null) : null
  }

  publishingDir(id: string) {
    const record = this.#records.find((entry) => entry.id === id && entry.result === 'done')
    return record && this.#current() ? path.join(this.#dir, 'publishing', id) : null
  }

  #output(record: StoredRecord) {
    const file = path.resolve(this.#options.repoDir, record.out)
    if (!file.startsWith(`${this.#options.repoDir}${path.sep}`)) return null
    if (record.dir && file !== outFileOf(outDirOf(this.#engineDir(record.dir)), record.name)) return null
    const version = outputVersion(file, record.outputVersion ? undefined : record.finishedAt)
    return version && (!record.outputVersion || record.outputVersion === version) ? { file, version } : null
  }

  async thumbnail(id: string) {
    const file = this.outPath(id)
    return file ? (this.#options.thumbnail ?? lastFrameThumbnail)(file) : null
  }

  load() {
    this.#loaded ??= this.#load()
    return this.#loaded
  }

  async #load() {
    const { repoDir, dataDir, cacheDir } = this.#options
    const files = renderFiles(dataDir, cacheDir, repoDir, this.#projectId)
    if (!files) return
    this.#ready = true
    this.#dir = files.dir
    this.#cache = files.cache
    for (const kind of ['logs', 'exit', 'progress', 'jobs'])
      await mkdir(path.join(this.#dir, kind), { recursive: true })
    const legacy = files.legacy as StoredRecord[]
    if (files.original) this.#legacy = legacy
    const verified = await this.#verifiedHistory(legacy)
    this.#legacyIds = new Set(verified.map((row) => row.id))
    this.#records = [...verified, ...((files.history?.records ?? []) as StoredRecord[])].map((record) => ({
      ...record,
      engine: record.engine ?? null,
      dir: record.dir ?? null,
      settings: record.settings ?? null,
    }))
    this.#settings = await this.#readSettings(verified.at(-1)?.settings ?? ENGINE_DEFAULTS)
    this.#refreshTargets()
    this.#fileRounds = await this.#roundsOnDisk()
    const active = files.active as ActiveFile | null
    if (active) active.settings ??= ENGINE_DEFAULTS
    const recorded = active ? this.#records.find((record) => record.id === active.id) : undefined
    if (!this.#current() || (active && !recorded && !this.#owns(active))) return this.#pause()
    if (recorded || (files.history && files.history.projectId === undefined && this.#projectId))
      await this.#saveRecords(recorded)
    else if (!this.#records.some(needsStorage)) await this.#clearStorageMarker()
    if (active && !recorded) this.#resume(active)
    if (this.#options.library) {
      for (const record of this.#records) {
        if (needsStorage(record)) {
          record.store = { ...record.store, state: 'pending' }
          this.#storeInBackground(record.id)
        }
      }
    }
    await this.#sweep()
    await this.#checkChanged()
    this.#publish(true)
  }

  async #verifiedHistory(rows: StoredRecord[]) {
    const origins = this.#options.library?.origins
    if (!origins || !this.#projectId || !rows.length) return []
    const candidates = rows.flatMap((row) => {
      const asset = row?.store?.assetId
      if (!asset || row.result !== 'done' || row.store.state !== 'stored' || !/^rnd_[a-z0-9]+$/.test(row.id)) return []
      return [{ row, asset }]
    })
    const known = new Map<string, RenderOrigin[]>()
    const assets = new Set(candidates.map(({ asset }) => asset))
    const pending = assets.values()
    const signal = AbortSignal.timeout(HISTORY_TIMEOUT_MS)
    const worker = async () => {
      for (const asset of pending) {
        if (signal.aborted) return
        known.set(asset, await origins(asset, signal).catch(() => []))
      }
    }
    await Promise.all(Array.from({ length: Math.min(HISTORY_CONCURRENCY, assets.size) }, worker))
    return candidates.flatMap(({ row, asset }) => {
      const matches = known
        .get(asset)
        ?.filter(
          (origin) =>
            origin.round === row.round &&
            origin.renderedAt === row.finishedAt &&
            origin.note === row.note &&
            origin.composition === storedComposition(row),
        )
      return matches?.length === 1 && matches[0]?.projectId === this.#projectId ? [row] : []
    })
  }

  async #readSettings(previous: RenderSettings): Promise<RenderSettings> {
    const text = await readFile(path.join(this.#dir, 'settings.json'), 'utf8').catch(() => null)
    if (!text) return previous
    try {
      return { ...ENGINE_DEFAULTS, ...(JSON.parse(text) as Partial<RenderSettings>) }
    } catch {
      return ENGINE_DEFAULTS
    }
  }

  async #writeJson(file: string, value: unknown) {
    const temp = `${file}.${randomBytes(4).toString('hex')}.tmp`
    const handle = await open(temp, 'w')
    try {
      await handle.writeFile(`${JSON.stringify(value, null, 2)}\n`)
      await handle.sync()
    } finally {
      await handle.close()
    }
    await rename(temp, file)
  }

  #saveRecords(finished?: StoredRecord) {
    const save = this.#savingRecords.then(async () => {
      const storing = this.#records.some(needsStorage)
      await this.#writeJson(path.join(this.#dir, 'records.json'), {
        version: 1,
        projectId: this.#projectId,
        records: this.#records.filter((record) => !this.#legacyIds.has(record.id)),
        legacy: this.#legacy.length ? this.#legacy : undefined,
      })
      if (finished) await this.#retireActive(finished)
      if (!storing) await this.#clearStorageMarker()
    })
    this.#savingRecords = save.catch(() => {})
    return save
  }

  #saveActive() {
    const file = path.join(this.#dir, 'active.json')
    if (!this.#active) return rm(file, { force: true })
    return this.#writeJson(file, this.#active)
  }

  #retireActive(record: StoredRecord) {
    const active = path.join(this.#dir, 'active.json')
    return needsStorage(record) ? rename(active, path.join(this.#dir, 'storing.json')) : rm(active, { force: true })
  }

  async #clearStorageMarker() {
    const file = path.join(this.#dir, 'storing.json')
    const marker = await readFile(file, 'utf8')
      .then(JSON.parse)
      .catch(() => null)
    if (marker && this.#records.some((record) => record.id === marker.id)) await rm(file, { force: true })
  }

  async #sweep() {
    const keep = this.#active?.id
    const work = await readdir(this.#workRoot).catch(() => [] as string[])
    await Promise.all(
      work.filter((entry) => entry !== keep).map((entry) => removeWork(path.join(this.#workRoot, entry))),
    )
    const logs = (await readdir(path.join(this.#dir, 'logs')).catch(() => [] as string[])).sort()
    const kept = new Set(this.#records.slice(-LOGS_KEPT).map((record) => `${record.id}.log`))
    for (const record of this.#legacy) kept.add(`${record.id}.log`)
    if (keep) kept.add(`${keep}.log`)
    await Promise.all(
      logs.filter((name) => !kept.has(name)).map((name) => rm(path.join(this.#dir, 'logs', name), { force: true })),
    )
    for (const kind of ['exit', 'progress', 'jobs'] as const) {
      const names = await readdir(path.join(this.#dir, kind)).catch(() => [] as string[])
      await Promise.all(
        names
          .filter((name) => !keep || !name.startsWith(keep))
          .map((name) => rm(path.join(this.#dir, kind, name), { force: true })),
      )
    }
  }

  #refreshTargets() {
    const project = this.#options.engine()
    const next = project ? [resolveTarget(this.#options.repoDir, project, this.#options.env).info] : []
    const changed = JSON.stringify(next) !== JSON.stringify(this.#targets)
    if (changed) this.#targets = next
    return changed
  }

  async #roundsOnDisk() {
    const project = this.#options.engine()
    return project ? roundsInOutDir(outDirOf(this.#engineDir(project.dir))) : []
  }

  #doneRecords() {
    return this.#records.filter((record) => record.result === 'done')
  }

  nextRound() {
    return nextRoundOf(
      this.#doneRecords().map((record) => record.round),
      this.#fileRounds,
    )
  }

  #relative(file: string) {
    return path.relative(this.#options.repoDir, file).split(path.sep).join('/')
  }

  #previousStages(active: ActiveFile) {
    const done = this.#doneRecords().filter((record) => Object.keys(record.stages).length && record.engine)
    const same = done.filter((record) => record.dir === active.dir && record.composition === active.composition)
    return (same.at(-1) ?? done.filter((record) => record.dir === active.dir).at(-1) ?? null)?.stages ?? null
  }

  #job(): RenderJob | null {
    const active = this.#active
    if (!active) return null
    const now = this.#now()
    const progress = this.#progress
    return {
      id: active.id,
      round: active.round,
      name: active.name,
      engine: active.engine,
      dir: active.dir,
      composition: active.composition,
      settings: active.settings,
      note: active.note,
      by: active.by,
      startedAt: active.startedAt,
      out: this.#relative(active.out),
      phase: active.canceling ? 'canceling' : this.#finishing ? 'finishing' : 'rendering',
      stage: progress.stage,
      stageStartedAt: progress.stageStartedAt,
      frames: progress.frames,
      total: progress.total,
      percent: percentOf(progress),
      etaMs: etaOf(progress, now, this.#previousStages(active), now - active.startedAt),
      logTail: this.#log.lines.slice(-RENDER_LOG_TAIL),
      revision: active.revision,
    }
  }

  state(): RendersState {
    const current = this.#current()
    const base = current ? this.nextRound() : 1
    const round = current && this.#active ? Math.max(base, this.#active.round + 1) : base
    const lastDone = current && this.#doneRecords().findLast((record) => currentRender(record, this.#targets[0]))
    return {
      active: current ? this.#job() : null,
      records: (current ? this.#records : [])
        .map((entry, index) => {
          const { outputVersion: _, ...record } = entry
          return {
            ...record,
            attempt: index + 1,
            outExists: record.result === 'done' && !!this.#output(entry),
            hasLog: existsSync(this.#file('logs', record.id)),
          }
        })
        .reverse(),
      nextRound: round,
      defaultName: defaultNameOf(this.#options.repoDir, round),
      projectName: path.basename(this.#options.repoDir),
      targets: this.#targets,
      settings: current ? this.#settings : ENGINE_DEFAULTS,
      library: this.#options.library !== null,
      lastDone: lastDone ? { engine: lastDone.engine, dir: lastDone.dir, changed: this.#changed } : null,
    }
  }

  #publish(force = false) {
    if (this.#closed) return
    const now = this.#now()
    const fire = () => {
      this.#publishTimer = null
      this.#lastPublish = this.#now()
      this.#options.onChange(this.state())
      for (const waiter of [...this.#waiters]) waiter()
    }
    if (force || now - this.#lastPublish >= STATE_THROTTLE_MS) {
      if (this.#publishTimer) clearTimeout(this.#publishTimer)
      fire()
      return
    }
    this.#publishTimer ??= setTimeout(fire, STATE_THROTTLE_MS - (now - this.#lastPublish))
  }

  waitForChange(ms: number) {
    return new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timer)
        this.#waiters.delete(done)
        resolve()
      }
      const timer = setTimeout(done, ms)
      this.#waiters.add(done)
    })
  }

  async start(request: StartRenderRequest, by: RenderBy, options: StartOptions = {}): Promise<StartRenderResponse> {
    await this.load()
    while (this.#finishing) await this.#finishing
    const running = this.#active?.name ?? this.#starting
    if (running !== null) return { ok: false, error: copyOf(renderManagerCopy).busyNow(BUSY(), running) }
    this.#starting = request.name
    try {
      return await this.#start(request, by, options.remote === true, options.thread ?? null, options.machine ?? null)
    } finally {
      this.#starting = null
    }
  }

  #startTarget(request: StartRenderRequest, remote: boolean) {
    if (!this.#current()) return copyOf(renderManagerCopy).projectChanged
    const project = this.#options.engine()
    if (!project) return copyOf(renderManagerCopy).noProject(noEngineName())
    if (remote && project.engine === 'remotion') return copyOf(renderEngineCopy).remoteRemotion
    if (project.engine !== request.engine || project.dir !== request.dir)
      return copyOf(renderManagerCopy).wrongProject(
        project.dir,
        ENGINE_NAMES[project.engine],
        request.dir,
        ENGINE_NAMES[request.engine] ?? request.engine,
      )
    return project
  }

  async #start(
    request: StartRenderRequest,
    by: RenderBy,
    remote: boolean,
    thread: string | null,
    machine: string | null,
  ): Promise<StartRenderResponse> {
    const project = this.#startTarget(request, remote)
    if (typeof project === 'string') return { ok: false, error: project }
    const engineDir = this.#engineDir(project.dir)
    const env = this.#options.env ?? process.env
    const target = resolveTarget(this.#options.repoDir, project, env)
    const { info } = target
    this.#targets = [info]
    const prepared = prepareRender(
      target,
      request,
      engineDir,
      this.#options.cacheDir,
      remote
        ? {
            machine: machine || copyOf(renderEngineCopy).thisComputer,
            env,
            findBrowser: this.#options.findBrowser,
          }
        : null,
    )
    if (typeof prepared === 'string') return { ok: false, error: prepared }
    const { composition, settings, remoteCommand } = prepared
    const nameProblem = checkName(request.name)
    if (nameProblem) return { ok: false, error: nameProblem }
    const outDir = outDirOf(engineDir)
    const out = outFileOf(outDir, request.name)
    if (existsSync(out)) return { ok: false, error: copyOf(renderManagerCopy).exists(this.#relative(out)) }
    const measure = this.#options.freeBytes ?? freeBytes
    await mkdir(this.#workRoot, { recursive: true })
    for (const [where, dir] of [
      [copyOf(renderManagerCopy).project, engineDir],
      [copyOf(renderManagerCopy).temp, this.#workRoot],
    ] as const) {
      const free = await measure(dir)
      if (free !== null && free < LOW_DISK_BYTES)
        return { ok: false, error: copyOf(renderManagerCopy).lowDisk(where, formatBytes(free)) }
    }
    this.#fileRounds = await this.#roundsOnDisk()
    const revision = await this.revisionOf(project, { publicDir: prepared.publicDir })
    const now = this.#now()
    const id = newJobId(now)
    const workDir = path.join(this.#workRoot, id)
    const part = renderPart(out, id)
    const engineOutput = settings.loudness === null ? part : path.join(workDir, 'engine.mp4')
    const sourceDir = remote ? path.join(workDir, 'snapshot') : engineDir
    if (remote) {
      try {
        await mkdir(workDir, { recursive: true })
        await makeSnapshot(engineDir, sourceDir)
      } catch (error) {
        await removeWork(workDir).catch(() => {})
        return { ok: false, error: copyOf(renderEngineCopy).snapshotFailed((error as Error).message) }
      }
    }
    this.#active = {
      projectId: this.#projectId,
      id,
      round: this.nextRound(),
      name: request.name,
      engine: project.engine,
      dir: project.dir,
      composition,
      settings,
      note: cleanNote(request.note),
      by,
      startedAt: now,
      out,
      part,
      workDir,
      revision,
      pid: null,
      startTicks: null,
      canceling: false,
      thread,
    }
    this.#progress = emptyProgress()
    this.#log.reset()
    this.#settings = { ...request.settings }
    const job: RunnerJob = {
      ...prepared.runner(sourceDir, engineOutput),
      projectId: this.#projectId,
      repoDir: this.#options.repoDir,
      engineDir: sourceDir,
      composition,
      settings,
      out,
      part,
      engineOutput,
      workDir,
      progressFile: this.#file('progress', id),
      notes: [
        copyOf(renderManagerCopy).renderLine(targetLabel(project), composition, this.#relative(out)),
        copyOf(renderManagerCopy).settingsLine(settingsText(project.engine, settings)),
        ...(remoteCommand
          ? [copyOf(renderManagerCopy).using(remoteCommand.label), remoteCommand.notes]
          : [
              ...(info.runner ? [copyOf(renderManagerCopy).using(info.runner)] : []),
              ...(info.network ? [info.network] : []),
            ]),
      ],
    }
    let marked = false
    try {
      await mkdir(path.join(workDir, 'tmp'), { recursive: true })
      if (!this.#current()) throw new Error(copyOf(renderManagerCopy).projectChanged)
      await mkdir(outDir, { recursive: true })
      if (!renderTarget(this.#active, this.#options.repoDir, this.#cache))
        throw new Error(copyOf(renderManagerCopy).projectChanged)
      await writeFile(this.#file('logs', id), '')
      await this.#writeJson(this.#file('jobs', id), job)
      await this.#writeJson(path.join(this.#dir, 'settings.json'), this.#settings)
      await this.#saveActive()
      marked = true
      const runEnv = {
        ...env,
        TMPDIR: path.join(workDir, 'tmp'),
        ...(remoteCommand?.env ?? {}),
      }
      const current = this.#startTarget(request, remote)
      if (typeof current === 'string') {
        this.#refreshTargets()
        throw new Error(current)
      }
      const spawned = await (this.#options.spawn ?? spawnRender)({
        cwd: sourceDir,
        command: [
          ...(this.#options.runner ?? [process.execPath, '--disable-warning=ExperimentalWarning', RUNNER_FILE]),
          this.#file('jobs', id),
        ],
        exitFile: this.#file('exit', id),
        logFile: this.#file('logs', id),
        env: runEnv,
      })
      this.#active.pid = spawned.pid
      this.#active.startTicks = spawned.startTicks
      await this.#saveActive()
    } catch (error) {
      const failed = this.#active
      this.#active = null
      if (marked) await this.#saveActive().catch(() => {})
      await removeWork(workDir)
      this.#publish(true)
      return { ok: false, error: copyOf(renderManagerCopy).startFailed((error as Error).message, failed.name) }
    }
    this.#watch()
    this.#publish(true)
    return { ok: true, job: this.#job() as RenderJob }
  }

  #revisionOutputs(project: EngineProject, recorded?: StoredRecord) {
    if (!this.#current()) return
    const v4Record = recorded?.revision.fingerprint?.startsWith(LEGACY_FINGERPRINT_MARK) ? recorded : null
    const files = new Set<string>()
    for (const record of v4Record ? [v4Record] : this.#doneRecords()) {
      if (!currentRender(record, project)) continue
      const output = this.#output(record)
      if (output) files.add(this.#relative(output.file))
    }
    const active = this.#active
    if (active && currentRender(active, project) && active.part === renderPart(active.out, active.id))
      files.add(this.#relative(active.part))
    return { files, legacy: v4Record !== null }
  }

  async revisionOf(
    project: EngineProject,
    { publicDir, recorded }: { publicDir?: string; recorded?: StoredRecord } = {},
  ): Promise<RenderRevision> {
    if (this.#options.revision) return this.#options.revision(project).catch(() => UNKNOWN_REVISION)
    const engineDir = this.#engineDir(project.dir)
    if (project.engine === 'remotion' && !publicDir) {
      const ready = remotionReady(this.#options.repoDir, project)
      publicDir = ready.ok ? ready.layout.publicDir : path.join(engineDir, 'public')
    }
    const ignored = publicDir
      ? { dir: publicDir, skip: [] }
      : { dir: engineDir, skip: ['node_modules', RENDER_OUT_DIR, 'renders'] }
    return readRevision(
      this.#options.repoDir,
      engineDir,
      ignored,
      this.#revisionOutputs(project, recorded),
      project.engine === 'hyperframes' ? HYPERFRAMES_GENERATED : null,
    ).catch(() => UNKNOWN_REVISION)
  }

  #owns(active: ActiveFile) {
    const project = this.#options.engine()
    return (
      this.#current() &&
      project?.engine === active.engine &&
      project.dir === active.dir &&
      !!renderTarget(active, this.#options.repoDir, this.#cache)
    )
  }

  #pause() {
    this.#stopWatching()
    this.#ready = false
    this.#active = null
  }

  #resume(active: ActiveFile) {
    this.#active = active
    this.#progress = emptyProgress()
    this.#log.reset()
    this.#watch()
  }

  #watch() {
    this.#stopWatching()
    const tick = () => {
      if (this.#ticking) return
      this.#ticking = true
      void this.#tick().finally(() => {
        this.#ticking = false
      })
    }
    this.#poll = setInterval(tick, this.#options.pollMs ?? 500)
    if (this.#options.keepAlive) {
      this.#keepAlive = setInterval(() => this.#options.keepAlive?.(), this.#options.keepAliveMs ?? 5 * 60_000)
    }
    tick()
  }

  #stopWatching() {
    if (this.#poll) clearInterval(this.#poll)
    if (this.#keepAlive) clearInterval(this.#keepAlive)
    this.#poll = null
    this.#keepAlive = null
  }

  async #readProgress(active: ActiveFile) {
    const text = await readFile(this.#file('progress', active.id), 'utf8').catch(() => null)
    const read = readProgressText(text)
    if (read) this.#progress = read
    await this.#log.read(this.#file('logs', active.id))
  }

  async #tick() {
    const active = this.#active
    if (!active || this.#finishing || this.#closed) return
    await this.#readProgress(active)
    const exitText = await readFile(this.#file('exit', active.id), 'utf8').catch(() => null)
    if (exitText !== null) {
      const code = Number.parseInt(exitText.trim(), 10)
      await this.#finish(Number.isFinite(code) ? code : null, active)
      return
    }
    const alive = active.pid !== null && (this.#options.alive ?? isAlive)(active.pid, active.startTicks)
    if (!alive && active.pid !== null) {
      await (this.#options.exitGrace ?? exitGrace)()
      const late = await readFile(this.#file('exit', active.id), 'utf8').catch(() => null)
      await this.#finish(late === null ? null : Number.parseInt(late.trim(), 10), active)
      return
    }
    this.#publish()
  }

  async cancel(options: { threadPrefix?: string } = {}): Promise<{ ok: true } | { ok: false; error: string }> {
    await this.load()
    const active = this.#active
    if (!active || !this.#owns(active)) return { ok: false, error: NOT_RENDERING() }
    if (options.threadPrefix !== undefined && !active.thread?.startsWith(options.threadPrefix)) {
      const { notYours, notThisChat } = copyOf(renderManagerCopy)
      return { ok: false, error: isRemoteThread(options.threadPrefix) ? notYours : notThisChat }
    }
    if (active.canceling) return { ok: true }
    active.canceling = true
    await this.#saveActive()
    this.#publish(true)
    if (active.pid !== null) await (this.#options.kill ?? killTree)(active.pid, active.startTicks)
    await this.#finish(null)
    return { ok: true }
  }

  async #failureOf(code: number | null): Promise<RenderFailureInfo> {
    const reported = this.#progress.failure
    const stage = reported?.stage ?? this.#progress.stage
    const failure: RenderFailureInfo = reported
      ? { stage, code: reported.code, reason: reported.reason, exitCode: code }
      : code === null
        ? { stage, code: 'lost', reason: LOST(), exitCode: null }
        : { stage, code: 'exit', reason: exitReason(stage, code), exitCode: code }
    const measure = this.#options.freeBytes ?? freeBytes
    const free = await measure(this.#workRoot).catch(() => null)
    if (free !== null && free < DISK_WARN_BYTES) {
      return {
        ...failure,
        code: 'disk',
        reason: copyOf(renderManagerCopy).diskFull(formatBytes(free), failure.reason),
      }
    }
    return failure
  }

  #finishedOutput(active: ActiveFile) {
    const expected = this.#progress.outputVersion
    if (expected) return outputVersion(active.out) === expected ? expected : null
    try {
      return outputVersion(active.out, lstatSync(this.#file('exit', active.id)).mtimeMs)
    } catch {
      return null
    }
  }

  async #finish(code: number | null, expected: ActiveFile | null = null) {
    if (expected && this.#active !== expected) return
    if (this.#finishing) return this.#finishing
    const active = this.#active
    if (!active || this.#closed) return
    let finished = () => {}
    this.#finishing = new Promise<void>((resolve) => {
      finished = resolve
    })
    this.#publish(true)
    try {
      const now = this.#now()
      await this.#readProgress(active)
      this.#log.flush()
      const canceled = active.canceling
      if (!this.#owns(active)) return this.#pause()
      const version = !canceled && code === 0 ? this.#finishedOutput(active) : null
      const media = version ? await (this.#options.probe ?? probeRender)(active.out) : null
      const done = !!version && outputVersion(active.out) === version
      const failure = done || canceled ? null : await this.#failureOf(code)
      const stages = closeStage(this.#progress, now)
      if (!this.#owns(active)) return this.#pause()
      if (active.part === renderPart(active.out, active.id)) rmSync(active.part, { force: true })
      await removeWork(active.workDir)
      const record: StoredRecord = {
        id: active.id,
        round: active.round,
        name: active.name,
        engine: active.engine,
        dir: active.dir,
        composition: active.composition,
        settings: active.settings,
        note: active.note,
        by: active.by,
        startedAt: active.startedAt,
        finishedAt: now,
        result: canceled ? 'canceled' : done ? 'done' : 'failed',
        revision: active.revision,
        out: this.#relative(active.out),
        ...(done ? { outputVersion: version } : {}),
        failure,
        logTail: this.#log.lines.slice(-RENDER_LOG_TAIL),
        hasLog: true,
        stages,
        media: done ? media : null,
        store: {
          state: done ? (this.#options.library ? 'pending' : 'unavailable') : 'unavailable',
          assetId: null,
          error: done && !this.#options.library ? copyOf(renderManagerCopy).noAssets : null,
          at: null,
        },
      }
      this.#records.push(record)
      this.#active = null
      this.#stopWatching()
      await this.#saveRecords(record)
      for (const kind of ['exit', 'progress', 'jobs'] as const) await rm(this.#file(kind, active.id), { force: true })
      this.#fileRounds = await this.#roundsOnDisk()
      await this.#checkChanged()
      if (done && this.#options.library) this.#storeInBackground(record.id)
    } finally {
      this.#finishing = null
      finished()
      this.#publish(true)
    }
  }

  #storeInBackground(id: string) {
    void this.storeRecord(id).catch((error: Error) =>
      this.#options.log?.(copyOf(renderManagerCopy).notSaved(error.message)),
    )
  }

  async storeRecord(id: string): Promise<StoreResult> {
    await this.load()
    const record = this.#records.find((entry) => entry.id === id)
    if (!record) return { ok: false, error: copyOf(renderManagerCopy).noRecord }
    const library = this.#options.library
    if (!library) return { ok: false, error: copyOf(renderManagerCopy).assetsNeedConsole }
    if (record.result !== 'done') return { ok: false, error: copyOf(renderManagerCopy).notDone }
    for (let running = this.#storing.get(id); running; running = this.#storing.get(id)) {
      await running.catch(() => undefined)
    }
    if (record.store.state === 'stored') return { ok: true }
    const attempt = this.#store(record, library).finally(() => this.#storing.delete(id))
    this.#storing.set(id, attempt)
    return attempt
  }

  async #store(record: StoredRecord, library: RenderLibrary): Promise<StoreResult> {
    if (!this.#current()) return { ok: false, error: copyOf(renderManagerCopy).projectChanged }
    const output = this.#output(record)
    if (output) {
      record.outputVersion = output.version
      record.store = { ...record.store, state: 'storing', error: null }
      await this.#saveRecords()
      this.#publish(true)
      if (!this.#current()) return { ok: false, error: copyOf(renderManagerCopy).projectChanged }
    }
    if (!output || !this.#output(record)) {
      record.store = { ...record.store, state: 'failed', error: copyOf(renderManagerCopy).gone(record.out) }
      await this.#saveRecords()
      this.#publish(true)
      return { ok: false, error: record.store.error as string }
    }
    const answer = await library
      .store({
        file: output.file,
        fileVersion: output.version,
        name: `${record.name}.mp4`,
        round: record.round,
        composition: storedComposition(record),
        note: record.note,
        renderedAt: record.finishedAt,
      })
      .catch((error: Error) => ({
        ok: false as const,
        reason: 'failed' as const,
        error: copyOf(renderManagerCopy).cantConnect(error.message),
      }))
    record.store = answer.ok
      ? { state: 'stored', assetId: answer.asset.id, error: null, at: this.#now() }
      : { state: 'failed', assetId: null, error: answer.error, at: this.#now() }
    await this.#saveRecords()
    this.#publish(true)
    return answer.ok ? { ok: true } : { ok: false, error: answer.error }
  }

  async #checkChanged() {
    const lastDone = this.#doneRecords().findLast((record) => currentRender(record, this.#targets[0]))
    if (!lastDone?.engine || lastDone.dir === null) {
      this.#changed = null
      return
    }
    const current = await this.revisionOf({ engine: lastDone.engine, dir: lastDone.dir }, { recorded: lastDone })
    if (!currentRender(lastDone, this.#targets[0])) return
    this.#changed = (() => {
      const same = sameAsRecorded(lastDone.revision, current)
      return same === null ? null : !same
    })()
  }

  async recheck() {
    const before = this.#changed
    const targetsChanged = this.#refreshTargets()
    await this.#checkChanged()
    if (this.#changed !== before || targetsChanged) this.#publish(true)
  }

  noteSourceChange() {
    if (this.#sourceTimer) clearTimeout(this.#sourceTimer)
    this.#sourceTimer = setTimeout(() => {
      this.#sourceTimer = null
      void this.recheck()
    }, this.#options.sourceDebounceMs ?? SOURCE_DEBOUNCE_MS)
  }

  noteEnginesChange() {
    if (!this.#refreshTargets()) return
    this.#changed = null
    this.#fileRounds = []
    this.#publish(true)
    const target = this.#targets[0]
    void this.#roundsOnDisk().then(async (rounds) => {
      if (target !== this.#targets[0]) return
      this.#fileRounds = rounds
      await this.#checkChanged()
      this.#publish(true)
    })
  }

  async logText(id: string) {
    const file = this.logPath(id)
    if (!file) return null
    const info = await stat(file).catch(() => null)
    if (!info) return null
    return readFile(file, 'utf8')
  }

  close() {
    this.#closed = true
    this.#stopWatching()
    if (this.#publishTimer) clearTimeout(this.#publishTimer)
    if (this.#sourceTimer) clearTimeout(this.#sourceTimer)
    for (const waiter of [...this.#waiters]) waiter()
  }
}
