import { createHash, randomUUID } from 'node:crypto'
import {
  accessSync,
  constants,
  lstatSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import path from 'node:path'
import {
  copyOf,
  type Engine,
  type EngineProject,
  engineProjectSlug,
  NEW_ENGINE_DIR,
  NEW_PROJECT_ENGINE,
  PROJECT_FILE,
  projectEngine,
  ROOT_ENGINE_DIR,
  withProjectEngine,
} from '@dfs/contracts'
import { writeNewVideo } from '@dfs/plugin-server/new-video'
import type { EngineChange, EngineOption, EnginesState, PreparedEngine } from '../shared/api.ts'
import { NO_REMOTION_CHOICE, NO_REMOTION_PROJECT, REMOTION_ENGINE } from '../shared/edition.ts'
import { enginesCopy } from './copy/engines.ts'
import { candidate, checkTarget, identity, vacant } from './engine-target.ts'

export const RESCAN_MS = 2000
const SKIPPED_DIRS = new Set(['node_modules'])

export const ENGINE_PREFIXES: Record<Engine, string> = { web: 'h', remotion: 'r', hyperframes: 'h' }

export function enginePath({ engine, dir }: EngineProject) {
  return `${ENGINE_PREFIXES[engine]}/${engineProjectSlug(dir)}/`
}

function readText(file: string) {
  try {
    return readFileSync(file, 'utf8')
  } catch {
    return null
  }
}

function insideDir(repoDir: string, dir: string) {
  try {
    const root = realpathSync(repoDir)
    const real = realpathSync(path.join(root, dir))
    const inside = path.relative(root, real)
    return (inside === '' || !inside.startsWith('..')) && !path.isAbsolute(inside) && statSync(real).isDirectory()
  } catch {
    return false
  }
}

export function engineCandidates(repoDir: string): EngineOption[] {
  let names: string[] = []
  try {
    names = readdirSync(repoDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.') && !SKIPPED_DIRS.has(entry.name))
      .map((entry) => entry.name)
      .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
  } catch {}
  return [ROOT_ENGINE_DIR, ...names].flatMap((dir) => {
    try {
      return [candidate(repoDir, dir)]
    } catch {
      return []
    }
  })
}

function stateOf(base: string, repo: string): EnginesState {
  const file = path.join(repo, PROJECT_FILE)
  const text = readText(file)
  const read = projectEngine(text, (dir) => insideDir(repo, dir))
  let revision = ''
  try {
    const hash = createHash('sha256')
      .update(text ?? '')
      .update(identity(file, true))
    if (read.ok) hash.update(identity(path.join(repo, read.project.dir)))
    revision = hash.digest('hex')
  } catch {}
  if (!REMOTION_ENGINE && read.ok && read.project.engine === 'remotion')
    return { base, revision, project: null, problem: NO_REMOTION_PROJECT(), canChoose: false }
  if (read.ok)
    return {
      base,
      revision,
      project: { ...read.project, path: enginePath(read.project) },
      problem: null,
      canChoose: true,
    }
  return { base, revision, project: null, problem: read.reason, canChoose: read.canChoose }
}

export function stage(parent: string) {
  const dir = mkdtempSync(path.join(parent, '.engine-'))
  const original = identity(dir)
  return {
    dir,
    clean() {
      try {
        if (identity(dir) === original && realpathSync(dir) === dir) rmSync(dir, { recursive: true, force: true })
      } catch (error) {
        console.warn(error)
      }
    },
  }
}

export class ProjectEngineFile {
  readonly #repoDir: string
  readonly #base: string
  readonly #onChange: (state: EnginesState) => void
  #state: EnginesState
  #pending: {
    id: string
    owner: string
    change: EngineChange
    temp: ReturnType<typeof stage> | null
    version: string
    ready: () => boolean
    timer: NodeJS.Timeout
  } | null = null
  #creating: AbortController | null = null
  #timer: NodeJS.Timeout | null = null

  constructor(repoDir: string, base: string, onChange: (state: EnginesState) => void = () => {}) {
    this.#repoDir = repoDir
    this.#base = base
    this.#onChange = onChange
    this.#state = stateOf(base, repoDir)
  }

  get project(): EngineProject | null {
    const { project } = this.#state
    return project ? { engine: project.engine, dir: project.dir } : null
  }

  state(): EnginesState {
    return this.#state
  }

  find(prefix: string, slug: string): EngineProject | null {
    const { project } = this
    return project && ENGINE_PREFIXES[project.engine] === prefix && engineProjectSlug(project.dir) === slug
      ? project
      : null
  }

  candidates(dir: string | null = null) {
    this.refresh()
    if (!this.#state.canChoose) return []
    const options = dir === null ? engineCandidates(this.#repoDir) : [candidate(this.#repoDir, dir)]
    return options.filter(
      (option) => option.dir !== this.project?.dir && (REMOTION_ENGINE || option.looks !== 'remotion'),
    )
  }

  source() {
    const project = this.project
    return project ? candidate(this.#repoDir, project.dir).version : null
  }

  get changing() {
    return Boolean(this.#creating || this.#pending)
  }

  #verify(change: EngineChange, busy: () => boolean) {
    this.refresh()
    const copy = copyOf(enginesCopy)
    if (!REMOTION_ENGINE && change.engine === 'remotion') throw new Error(NO_REMOTION_CHOICE())
    if (
      !this.#state.canChoose ||
      !change.revision ||
      change.revision !== this.#state.revision ||
      change.source !== this.source() ||
      this.project?.dir === change.dir
    )
      throw new Error(copy.stale)
    if (busy()) throw new Error(copy.busy)
    const file = path.join(this.#repoDir, PROJECT_FILE)
    try {
      if (realpathSync(file) !== file || !lstatSync(file).isFile()) throw new Error()
      accessSync(file, constants.W_OK)
      accessSync(path.dirname(file), constants.W_OK)
    } catch {
      throw new Error(copy.readOnly)
    }
    if (change.version === null && change.engine !== NEW_PROJECT_ENGINE) throw new Error(copy.wrong)
    if (change.version === null) vacant(this.#repoDir, change.dir)
    return file
  }

  async prepare(
    change: EngineChange,
    owner: string,
    busy: () => boolean,
    signal: AbortSignal,
  ): Promise<PreparedEngine> {
    const copy = copyOf(enginesCopy)
    if (this.changing) throw new Error(copy.busy)
    const file = this.#verify(change, busy)
    const controller = new AbortController()
    this.#creating = controller
    const stop = AbortSignal.any([controller.signal, signal])
    let temp: ReturnType<typeof stage> | null = null
    try {
      if (change.version === null) {
        temp = stage(path.dirname(file))
        writeNewVideo(path.join(temp.dir, NEW_ENGINE_DIR))
      }
      stop.throwIfAborted()
      const root = temp?.dir ?? this.#repoDir
      const dir = temp ? NEW_ENGINE_DIR : change.dir
      const option = candidate(root, dir)
      if (option.looks !== change.engine) throw new Error(copy.wrong)
      if (change.version !== null && change.version !== option.version) throw new Error(copy.stale)
      const { ready, probe } = await checkTarget(root, { dir, engine: change.engine })
      stop.throwIfAborted()
      this.#verify(change, busy)
      const id = randomUUID()
      const timer = setTimeout(() => this.cancel(id, owner), 30_000)
      timer.unref()
      this.#pending = { id, owner, change, temp, version: option.version, ready, timer }
      return { id, probe }
    } finally {
      this.#creating = null
      if (!this.#pending) temp?.clean()
    }
  }

  cancel(id: string, owner: string) {
    const pending = this.#pending
    if (!pending || pending.id !== id || pending.owner !== owner) return
    this.#pending = null
    clearTimeout(pending.timer)
    pending.temp?.clean()
  }

  choose(id: string, owner: string, busy: () => boolean, composition?: string) {
    const pending = this.#pending
    const copy = copyOf(enginesCopy)
    if (!pending || pending.id !== id || pending.owner !== owner) throw new Error(copy.stale)
    const { change, temp, version } = pending
    const { dir, engine } = change
    try {
      const file = this.#verify(change, busy)
      if (engine === 'remotion' && !composition) throw new Error(copy.invalidEntry)
      const target = candidate(temp?.dir ?? this.#repoDir, temp ? NEW_ENGINE_DIR : dir)
      if (target.looks !== engine || target.version !== version || !pending.ready()) throw new Error(copy.stale)
      const text = withProjectEngine(readText(file), { dir, engine })
      if (!text) throw new Error(copy.stale)
      const next = path.join(path.dirname(file), `.project-${randomUUID()}`)
      try {
        writeFileSync(next, text, { flag: 'wx', mode: statSync(file).mode, flush: true })
        this.#verify(change, busy)
        if (temp) renameSync(path.join(temp.dir, NEW_ENGINE_DIR), path.join(this.#repoDir, dir))
        renameSync(next, file)
      } finally {
        rmSync(next, { force: true })
      }
      this.refresh()
    } finally {
      this.cancel(id, owner)
    }
  }

  refresh() {
    const next = stateOf(this.#base, this.#repoDir)
    if (JSON.stringify(next) === JSON.stringify(this.#state)) return
    this.#state = next
    this.#onChange(next)
  }

  watch(intervalMs = RESCAN_MS) {
    this.#timer ??= setInterval(() => this.refresh(), intervalMs)
    this.#timer.unref()
  }

  close() {
    this.#creating?.abort()
    if (this.#pending) this.cancel(this.#pending.id, this.#pending.owner)
    if (this.#timer) clearInterval(this.#timer)
    this.#timer = null
  }
}
