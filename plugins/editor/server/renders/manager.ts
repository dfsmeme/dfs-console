import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, open, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  copyOf,
  ENGINE_NAMES,
  type Engine,
  type EngineProject,
  engineProjectSlug,
  HYPERFRAMES_ENTRY,
  listSeparator,
  noEngineName,
  RENDER_NOTE_LIMIT,
  type RenderBy,
  type RenderRevision,
  ROOT_ENGINE_DIR,
  type StoreRenderRequest,
  type StoreRenderResponse,
} from '@dfs/contracts'
import { applicableSettings, resolutionChoices, resolutionLabel } from '../../shared/render-settings.ts'
import { settingsText } from '../../shared/render-text.ts'
import {
  ENGINE_DEFAULTS,
  RENDER_LOG_TAIL,
  type RenderComposition,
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
import {
  type BrowserFinder,
  findRenderBrowser,
  hyperframesCommand,
  hyperframesRoot,
  type RemoteToolchain,
  remoteToolchain,
  remotionReady,
  targetInfo,
  targetLabel,
} from './engine.ts'
import { hyperframesArgs } from './engine-args.ts'
import { etaOf, percentOf } from './eta.ts'
import { exitReason, LOST } from './failures.ts'
import { closeStage, emptyProgress, type RunnerJob, type RunnerProgress, readProgressText } from './job.ts'
import { LogTail } from './log-tail.ts'
import { freeBytes, lastFrameThumbnail, probeRender } from './media.ts'
import { checkName, defaultNameOf, nextRoundOf, outDirOf, outFileOf, partFileOf, roundsInOutDir } from './names.ts'
import { isAlive, killTree, type RenderSpawn, type SpawnedRender, spawnRender } from './process.ts'
import { readRevision, sameAsRecorded, UNKNOWN_REVISION } from './revision.ts'
import { makeSnapshot, removeWork } from './snapshot.ts'

export interface RenderLibrary {
  store(request: StoreRenderRequest): Promise<StoreRenderResponse>
}

type StoredRecord = Omit<RenderRecord, 'outExists' | 'attempt'>

type StoreResult = { ok: true } | { ok: false; error: string }

export interface RenderManagerOptions {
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
  target?: (project: EngineProject) => RenderTargetInfo
  hyperframesSize?: (engineDir: string) => RenderComposition | null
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
  part: string
  workDir: string
  revision: RenderRevision
  pid: number | null
  startTicks: string | null
  canceling: boolean
  thread?: string | null
}

interface RecordsFile {
  version: 1
  records: StoredRecord[]
}

export const BUSY = (): string => copyOf(renderManagerCopy).busy
export const NOT_RENDERING = (): string => copyOf(renderManagerCopy).noJob
export const LOW_DISK_BYTES = 512 * 1024 * 1024
export const DISK_WARN_BYTES = 1024 * 1024 * 1024
export const LOGS_KEPT = 30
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

export function storedComposition(dir: string | null, composition: string) {
  return dir && dir !== ROOT_ENGINE_DIR ? `${dir}/${composition}` : composition
}

export class RenderManager {
  readonly #options: RenderManagerOptions
  readonly #now: () => number
  readonly #dir: string
  #records: StoredRecord[] = []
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
    this.#dir = path.join(options.dataDir, 'renders')
  }

  #file(kind: 'logs' | 'exit' | 'progress' | 'jobs', id: string) {
    const name = kind === 'logs' ? `${id}.log` : kind === 'exit' ? id : `${id}.json`
    return path.join(this.#dir, kind, name)
  }

  get #workRoot() {
    return path.join(this.#options.cacheDir, 'renders')
  }

  #engineDir(dir: string) {
    return path.join(this.#options.repoDir, dir)
  }

  get rendering() {
    return this.#active !== null
  }

  logPath(id: string) {
    const known = this.#active?.id === id || this.#records.some((record) => record.id === id)
    return known ? this.#file('logs', id) : null
  }

  outPath(id: string) {
    const record = this.#records.find((entry) => entry.id === id && entry.result === 'done')
    if (!record) return null
    const file = path.resolve(this.#options.repoDir, record.out)
    return file.startsWith(`${this.#options.repoDir}${path.sep}`) ? file : null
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
    for (const kind of ['logs', 'exit', 'progress', 'jobs'])
      await mkdir(path.join(this.#dir, kind), { recursive: true })
    this.#records = await this.#readRecords()
    this.#settings = await this.#readSettings()
    this.refreshTargets()
    this.#fileRounds = await this.#roundsOnDisk()
    const active = await this.#readActive()
    if (active) this.#resume(active)
    if (this.#options.library) {
      for (const record of this.#records) {
        if (record.result === 'done' && (record.store.state === 'pending' || record.store.state === 'storing')) {
          record.store = { ...record.store, state: 'pending' }
          this.#storeInBackground(record.id)
        }
      }
    }
    await this.#sweep()
    await this.#checkChanged()
    this.#publish(true)
  }

  async #readRecords() {
    const file = path.join(this.#dir, 'records.json')
    const text = await readFile(file, 'utf8').catch(() => null)
    if (text === null) return []
    try {
      const parsed = JSON.parse(text) as RecordsFile
      if (parsed.version === 1 && Array.isArray(parsed.records))
        return parsed.records.map((record) => ({
          ...record,
          engine: record.engine ?? null,
          dir: record.dir ?? null,
          settings: record.settings ?? null,
        }))
    } catch {}
    const aside = `${file}.broken-${this.#now()}`
    await rename(file, aside).catch(() => {})
    this.#options.log?.(copyOf(renderManagerCopy).recordsUnreadable(file, aside))
    return []
  }

  async #readSettings(): Promise<RenderSettings> {
    const text = await readFile(path.join(this.#dir, 'settings.json'), 'utf8').catch(() => null)
    if (!text) return ENGINE_DEFAULTS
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

  #saveRecords() {
    return this.#writeJson(path.join(this.#dir, 'records.json'), {
      version: 1,
      records: this.#records,
    } satisfies RecordsFile)
  }

  async #readActive(): Promise<ActiveFile | null> {
    const file = path.join(this.#dir, 'active.json')
    const text = await readFile(file, 'utf8').catch(() => null)
    if (!text) return null
    try {
      const raw = JSON.parse(text) as Partial<ActiveFile> & Pick<ActiveFile, 'id' | 'out'>
      const dir = raw.dir ?? path.relative(this.#options.repoDir, path.dirname(path.dirname(raw.out))) ?? '.'
      return {
        ...raw,
        engine: raw.engine ?? 'remotion',
        dir: dir || ROOT_ENGINE_DIR,
        settings: raw.settings ?? ENGINE_DEFAULTS,
        part: raw.part ?? partFileOf(raw.out),
      } as ActiveFile
    } catch {
      await rm(file, { force: true })
      return null
    }
  }

  #saveActive() {
    const file = path.join(this.#dir, 'active.json')
    if (!this.#active) return rm(file, { force: true })
    return this.#writeJson(file, this.#active)
  }

  async #sweep() {
    const keep = this.#active?.id
    const work = await readdir(this.#workRoot).catch(() => [] as string[])
    await Promise.all(
      work.filter((entry) => entry !== keep).map((entry) => removeWork(path.join(this.#workRoot, entry))),
    )
    const logs = (await readdir(path.join(this.#dir, 'logs')).catch(() => [] as string[])).sort()
    const kept = new Set(this.#records.slice(-LOGS_KEPT).map((record) => `${record.id}.log`))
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

  #engines(): EngineProject[] {
    const project = this.#options.engine()
    return project ? [project] : []
  }

  refreshTargets() {
    const target =
      this.#options.target ??
      ((project: EngineProject) => targetInfo(this.#options.repoDir, project, this.#options.env))
    const next = this.#engines().map(target)
    const changed = JSON.stringify(next) !== JSON.stringify(this.#targets)
    this.#targets = next
    return changed
  }

  async #roundsOnDisk() {
    const dirs = new Set(this.#engines().map((project) => outDirOf(this.#engineDir(project.dir))))
    const rounds = await Promise.all([...dirs].map((dir) => roundsInOutDir(dir)))
    return rounds.flat()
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
    const base = this.nextRound()
    const round = this.#active ? Math.max(base, this.#active.round + 1) : base
    const lastDone = this.#doneRecords().at(-1)
    return {
      active: this.#job(),
      records: this.#records
        .map((record, index) => ({
          ...record,
          attempt: index + 1,
          outExists: existsSync(path.join(this.#options.repoDir, record.out)),
          hasLog: existsSync(this.#file('logs', record.id)),
        }))
        .reverse(),
      nextRound: round,
      defaultName: defaultNameOf(this.#options.repoDir, round),
      projectName: path.basename(this.#options.repoDir),
      targets: this.#targets,
      settings: this.#settings,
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

  #hyperframesPreset(engineDir: string, settings: RenderSettings): { preset: string | null } | string {
    if (settings.resolution === null) return { preset: null }
    const size = (this.#options.hyperframesSize ?? hyperframesRoot)(engineDir)
    if (!size) return copyOf(renderManagerCopy).hfSizeFailed(HYPERFRAMES_ENTRY)
    if (Math.min(size.width, size.height) === settings.resolution) return { preset: null }
    const choice = resolutionChoices('hyperframes', size).find((entry) => entry.value === settings.resolution)
    if (choice) return { preset: choice.preset }
    const offered = resolutionChoices('hyperframes', size).map((entry) => resolutionLabel(entry.value))
    return copyOf(renderManagerCopy).sizeUnsupported(
      size.width,
      size.height,
      resolutionLabel(settings.resolution),
      offered.join(listSeparator()),
    )
  }

  async #start(
    request: StartRenderRequest,
    by: RenderBy,
    remote: boolean,
    thread: string | null,
    machine: string | null,
  ): Promise<StartRenderResponse> {
    const project = this.#options.engine()
    if (!project) return { ok: false, error: copyOf(renderManagerCopy).noProject(noEngineName()) }
    if (remote && project.engine !== 'hyperframes') return { ok: false, error: copyOf(renderEngineCopy).remoteRemotion }
    if (project.engine !== request.engine || project.dir !== request.dir)
      return {
        ok: false,
        error: copyOf(renderManagerCopy).wrongProject(
          project.dir,
          ENGINE_NAMES[project.engine],
          request.dir,
          ENGINE_NAMES[request.engine] ?? request.engine,
        ),
      }
    this.refreshTargets()
    const info = this.#targets.find((entry) => entry.engine === project.engine && entry.dir === project.dir)
    if (info?.problem && !remote) return { ok: false, error: info.problem }
    const engineDir = this.#engineDir(project.dir)
    const env = this.#options.env ?? process.env
    let remoteCommand: RemoteToolchain | null = null
    if (remote) {
      const named = machine || copyOf(renderEngineCopy).thisComputer
      const toolchain = remoteToolchain(
        engineDir,
        named,
        env,
        process.platform,
        this.#options.findBrowser ?? findRenderBrowser,
      )
      if (!toolchain.ok) return { ok: false, error: toolchain.message }
      remoteCommand = toolchain
    }
    const settings = applicableSettings(project.engine, request.settings)
    let composition = HYPERFRAMES_ENTRY
    let hyperframes: RunnerJob['hyperframes'] = null
    let remotion: RunnerJob['remotion'] = null
    if (project.engine === 'remotion') {
      composition = request.composition.trim()
      if (!composition || composition.length > 200 || /[\0\r\n/]/.test(composition))
        return { ok: false, error: copyOf(renderManagerCopy).pickComposition }
      const ready = remotionReady(this.#options.repoDir, project)
      if (!ready.ok) return { ok: false, error: ready.message }
      remotion = {
        entryFile: ready.layout.entryFile,
        publicDir: ready.layout.publicDir,
        webpackCacheDir: path.join(this.#options.cacheDir, 'render-webpack', engineProjectSlug(project.dir)),
      }
    }
    const preset = project.engine === 'hyperframes' ? this.#hyperframesPreset(engineDir, settings) : { preset: null }
    if (typeof preset === 'string') return { ok: false, error: preset }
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
    const revision = await this.revisionOf(project)
    const now = this.#now()
    const id = newJobId(now)
    const workDir = path.join(this.#workRoot, id)
    const part = partFileOf(out)
    const engineOutput = settings.loudness === null ? part : path.join(workDir, 'engine.mp4')
    const sourceDir = remote ? path.join(workDir, 'snapshot') : engineDir
    if (project.engine === 'hyperframes') {
      const command = remoteCommand
        ? { ok: true as const, command: remoteCommand.command }
        : hyperframesCommand(engineDir, env)
      if (!command.ok) return { ok: false, error: command.message }
      hyperframes = {
        command: command.command,
        args: hyperframesArgs(sourceDir, engineOutput, settings, (preset as { preset: string | null }).preset),
      }
    }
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
      thread: remote ? thread : null,
    }
    this.#progress = emptyProgress()
    this.#log.reset()
    this.#settings = { ...request.settings }
    const job: RunnerJob = {
      engine: project.engine,
      engineDir: sourceDir,
      composition,
      settings,
      out,
      part,
      engineOutput,
      workDir,
      progressFile: this.#file('progress', id),
      remotion,
      hyperframes,
      notes: [
        copyOf(renderManagerCopy).renderLine(targetLabel(project), composition, this.#relative(out)),
        copyOf(renderManagerCopy).settingsLine(settingsText(project.engine, settings)),
        ...(remoteCommand
          ? [copyOf(renderManagerCopy).using(remoteCommand.label), remoteCommand.notes]
          : [
              ...(info?.runner ? [copyOf(renderManagerCopy).using(info.runner)] : []),
              ...(info?.network ? [info.network] : []),
            ]),
      ],
    }
    try {
      await mkdir(path.join(workDir, 'tmp'), { recursive: true })
      await mkdir(outDir, { recursive: true })
      await writeFile(this.#file('logs', id), '')
      await this.#writeJson(this.#file('jobs', id), job)
      await this.#writeJson(path.join(this.#dir, 'settings.json'), this.#settings)
      await this.#saveActive()
      const runEnv = {
        ...env,
        TMPDIR: path.join(workDir, 'tmp'),
        ...(remoteCommand?.env ?? {}),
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
      await this.#saveActive().catch(() => {})
      await removeWork(workDir)
      this.#publish(true)
      return { ok: false, error: copyOf(renderManagerCopy).startFailed((error as Error).message, failed.name) }
    }
    this.#watch()
    this.#publish(true)
    return { ok: true, job: this.#job() as RenderJob }
  }

  async revisionOf(project: Pick<EngineProject, 'engine' | 'dir'>): Promise<RenderRevision> {
    if (this.#options.revision) return this.#options.revision(project).catch(() => UNKNOWN_REVISION)
    const engineDir = this.#engineDir(project.dir)
    if (project.engine === 'remotion') {
      const ready = remotionReady(this.#options.repoDir, project)
      const publicDir = ready.ok ? ready.layout.publicDir : path.join(engineDir, 'public')
      return readRevision(this.#options.repoDir, engineDir, { dir: publicDir, skip: [] }).catch(() => UNKNOWN_REVISION)
    }
    return readRevision(this.#options.repoDir, engineDir, {
      dir: engineDir,
      skip: ['node_modules', 'out', 'renders'],
    }).catch(() => UNKNOWN_REVISION)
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
    if (!active) return { ok: false, error: NOT_RENDERING() }
    if (options.threadPrefix !== undefined && !active.thread?.startsWith(options.threadPrefix))
      return { ok: false, error: copyOf(renderManagerCopy).notYours }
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
      const done = !canceled && code === 0 && existsSync(active.out)
      const failure = done || canceled ? null : await this.#failureOf(code)
      const stages = closeStage(this.#progress, now)
      await removeWork(active.workDir)
      await rm(active.part, { force: true })
      if (!done) await rm(active.out, { force: true })
      const media = done ? await (this.#options.probe ?? probeRender)(active.out) : null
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
        failure,
        logTail: this.#log.lines.slice(-RENDER_LOG_TAIL),
        hasLog: true,
        stages,
        media,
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
      await this.#saveRecords()
      await this.#saveActive()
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
    const file = path.join(this.#options.repoDir, record.out)
    if (!existsSync(file)) {
      record.store = { ...record.store, state: 'failed', error: copyOf(renderManagerCopy).gone(record.out) }
      await this.#saveRecords()
      this.#publish(true)
      return { ok: false, error: record.store.error as string }
    }
    record.store = { ...record.store, state: 'storing', error: null }
    await this.#saveRecords()
    this.#publish(true)
    const answer = await library
      .store({
        file,
        name: `${record.name}.mp4`,
        round: record.round,
        composition: storedComposition(record.dir, record.composition).slice(0, 200),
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
    const lastDone = this.#doneRecords().at(-1)
    if (!lastDone?.engine || lastDone.dir === null) {
      this.#changed = null
      return
    }
    const current = await this.revisionOf({ engine: lastDone.engine, dir: lastDone.dir })
    this.#changed = (() => {
      const same = sameAsRecorded(lastDone.revision, current)
      return same === null ? null : !same
    })()
  }

  noteSourceChange() {
    if (this.#sourceTimer) clearTimeout(this.#sourceTimer)
    this.#sourceTimer = setTimeout(() => {
      this.#sourceTimer = null
      const before = this.#changed
      const targetsChanged = this.refreshTargets()
      void this.#checkChanged().then(() => {
        if (this.#changed !== before || targetsChanged) this.#publish(true)
      })
    }, this.#options.sourceDebounceMs ?? SOURCE_DEBOUNCE_MS)
  }

  noteEnginesChange() {
    if (this.refreshTargets()) this.#publish(true)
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
