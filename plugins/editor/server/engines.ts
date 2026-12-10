import { readdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import path from 'node:path'
import {
  copyOf,
  type Engine,
  type EngineCandidate,
  type EngineProject,
  engineLookOf,
  engineProjectSlug,
  noEngineName,
  normalEngineDir,
  PROJECT_FILE,
  type ProjectEngine,
  projectEngine,
  ROOT_ENGINE_DIR,
  withProjectEngine,
} from '@dfs/contracts'
import type { EnginesState } from '../shared/api.ts'
import { NO_REMOTION_CHOICE, NO_REMOTION_PROJECT, REMOTION_ENGINE } from '../shared/edition.ts'
import { writeAtomically } from './atomic-write.ts'
import { enginesCopy } from './copy/engines.ts'

export const RESCAN_MS = 2000
const SKIPPED_DIRS = new Set(['node_modules'])

export const ENGINE_PREFIXES: Record<Engine, string> = { remotion: 'r', hyperframes: 'h' }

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

export function readProjectEngine(repoDir: string): ProjectEngine {
  return projectEngine(readText(path.join(repoDir, PROJECT_FILE)), (dir) => insideDir(repoDir, dir))
}

export function engineCandidates(repoDir: string): EngineCandidate[] {
  const look = (dir: string) => engineLookOf((file) => readText(path.join(repoDir, dir, file)))
  let names: string[] = []
  try {
    names = readdirSync(repoDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.') && !SKIPPED_DIRS.has(entry.name))
      .map((entry) => entry.name)
      .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
  } catch {}
  return [ROOT_ENGINE_DIR, ...names].map((dir) => ({ dir, looks: look(dir) }))
}

function stateOf(base: string, read: ProjectEngine): EnginesState {
  if (!REMOTION_ENGINE && read.ok && read.project.engine === 'remotion')
    return { base, project: null, problem: NO_REMOTION_PROJECT(), canChoose: false }
  if (read.ok)
    return { base, project: { ...read.project, path: enginePath(read.project) }, problem: null, canChoose: false }
  return { base, project: null, problem: read.reason, canChoose: read.canChoose }
}

export class ProjectEngineFile {
  readonly #repoDir: string
  readonly #base: string
  readonly #onChange: (state: EnginesState) => void
  #state: EnginesState
  #timer: NodeJS.Timeout | null = null

  constructor(repoDir: string, base: string, onChange: (state: EnginesState) => void = () => {}) {
    this.#repoDir = repoDir
    this.#base = base
    this.#onChange = onChange
    this.#state = stateOf(base, readProjectEngine(repoDir))
  }

  get project(): EngineProject | null {
    const { project } = this.#state
    return project ? { engine: project.engine, dir: project.dir } : null
  }

  state(): EnginesState {
    return this.#state
  }

  find(engine: Engine, slug: string): EngineProject | null {
    const { project } = this
    return project && project.engine === engine && engineProjectSlug(project.dir) === slug ? project : null
  }

  candidates(): EngineCandidate[] {
    return engineCandidates(this.#repoDir)
  }

  async choose(given: { engine: Engine; dir: string }): Promise<string | null> {
    this.refresh()
    if (this.#state.project) return copyOf(enginesCopy).hasProject(this.#state.project.dir, PROJECT_FILE)
    if (!this.#state.canChoose) return copyOf(enginesCopy).problem(noEngineName(), this.#state.problem)
    if (!REMOTION_ENGINE && given.engine === 'remotion') return NO_REMOTION_CHOICE()
    const dir = normalEngineDir(given.dir)
    if (dir === null || !this.candidates().some((candidate) => candidate.dir === dir))
      return copyOf(enginesCopy).noDir(given.dir)
    const file = path.join(this.#repoDir, PROJECT_FILE)
    const text = withProjectEngine(readText(file), { engine: given.engine, dir })
    if (!text) return copyOf(enginesCopy).readFailed(PROJECT_FILE)
    try {
      await writeAtomically(file, text)
    } catch (error) {
      return copyOf(enginesCopy).writeFailed(PROJECT_FILE, (error as Error).message)
    }
    this.refresh()
    return null
  }

  refresh() {
    const next = stateOf(this.#base, readProjectEngine(this.#repoDir))
    if (JSON.stringify(next) === JSON.stringify(this.#state)) return
    this.#state = next
    this.#onChange(next)
  }

  watch(intervalMs = RESCAN_MS) {
    this.#timer ??= setInterval(() => this.refresh(), intervalMs)
    this.#timer.unref()
  }

  close() {
    if (this.#timer) clearInterval(this.#timer)
    this.#timer = null
  }
}
