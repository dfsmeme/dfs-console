import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  ambientLanguage,
  copyOf,
  ENGINE_NAMES,
  ENGINES,
  type Engine,
  type Language,
  NEW_ENGINE_DIR,
  newProjectId,
  ProjectId,
  withDetail,
} from '@dfs/contracts'
import { isWindows } from '@dfs/contracts/process'
import {
  type CommandRunner,
  GSAP_LOCAL_SCRIPT,
  installGsap,
  runCommand,
  scaffoldEngine,
} from '@dfs/plugin-server/engine-scaffold'
import type {
  ConsoleEvent,
  CreateProjectBody,
  CreateProjectResponse,
  CreationStep,
  NewProjectInfo,
} from '../shared/api.ts'
import { newProjectCopy } from '../shared/copy/new-project.ts'
import { tildePath } from '../shared/home-path.ts'
import {
  ENGINE_RULE,
  NO_REMOTION,
  newProjectEngine,
  SLUG_PATTERN,
  SLUG_RULE,
  TITLE_LIMIT,
} from '../shared/new-project.ts'
import { projectCreationAgentText } from './agent-text/project-creation.ts'
import { agentEnvironment } from './agents/env.ts'
import { newProjectsDirProblem } from './console-settings.ts'
import { projectCreationCopy } from './copy/project-creation.ts'
import type { Database } from './db.ts'
import { PROJECT_FILE, ProjectError, type Projects, readIdFile } from './projects.ts'

type Env = Record<string, string | undefined>

const GIT_TIMEOUT_MS = 60_000
const INHERITED_GIT_VARIABLES = ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_OBJECT_DIRECTORY', 'GIT_COMMON_DIR']
const GITIGNORE = ['node_modules/', '.DS_Store', '.env']
const HYPERFRAMES_STATE_DIR = '.hyperframes/'
const LAST_ENGINE_KEY = 'newProjectEngine'

export function lastNewProjectEngine(db: Database): Engine | null {
  const row = db.prepare('SELECT value FROM preferences WHERE key = ?').get(LAST_ENGINE_KEY) as
    | { value: string }
    | undefined
  return newProjectEngine(ENGINES.find((engine) => engine === row?.value))
}

export function rememberNewProjectEngine(db: Database, engine: Engine) {
  db.prepare(
    'INSERT INTO preferences (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
  ).run(LAST_ENGINE_KEY, engine)
}

export function gitEnvironment(base: Env = process.env): Env {
  const env = agentEnvironment(base)
  for (const key of INHERITED_GIT_VARIABLES) delete env[key]
  return env
}

export function projectGitConfig(platform: NodeJS.Platform = process.platform) {
  return isWindows(platform) ? [['config', 'core.autocrlf', 'false']] : []
}

export function firstCommitMessage(name: string, language: Language = ambientLanguage()) {
  return projectCreationAgentText[language].commit(name)
}

function engineLines(engine: Engine, language: Language) {
  const text = projectCreationAgentText[language]
  const where = text.engine(ENGINE_NAMES[engine], NEW_ENGINE_DIR)
  if (engine !== 'hyperframes') return [where]
  return [where, text.gsap(GSAP_LOCAL_SCRIPT), text.hyperframesDocs(NEW_ENGINE_DIR)]
}

export function projectAgentsText(name: string, engine: Engine, language: Language = ambientLanguage()) {
  const text = projectCreationAgentText[language]
  return [
    `# ${name}`,
    '',
    text.intro(name),
    '',
    ...engineLines(engine, language).map((line) => `- ${line}`),
    text.storyboard,
    text.editor,
    '',
  ].join('\n')
}

export function projectGitignore(engine: Engine) {
  return [...GITIGNORE, ...(engine === 'hyperframes' ? [HYPERFRAMES_STATE_DIR] : []), ''].join('\n')
}

export function projectFiles(
  id: ProjectId,
  title: string | null,
  name: string,
  engine: Engine,
): Record<string, string> {
  const fields = { id, ...(title ? { title } : {}), engine, engineDir: NEW_ENGINE_DIR }
  return {
    [PROJECT_FILE]: `${JSON.stringify(fields, null, 2)}\n`,
    'AGENTS.md': projectAgentsText(title ?? name, engine),
    'CLAUDE.md': '@AGENTS.md\n',
    '.gitignore': projectGitignore(engine),
  }
}

export interface ProjectCreatorOptions {
  db: Database
  projects: Projects
  newProjectsDir: () => string
  env?: Env
  run?: CommandRunner
  publish?: (event: ConsoleEvent) => void
}

function cleanTitle(title: string | undefined) {
  const text = title?.trim() ?? ''
  return text ? text : null
}

function runGit(args: string[], cwd: string, env: Env) {
  return new Promise<string | null>((resolve) => {
    execFile(
      'git',
      args,
      { cwd, env, timeout: GIT_TIMEOUT_MS, maxBuffer: 1024 * 1024, windowsHide: true },
      (error, stdout, stderr) => {
        if (!error) return resolve(null)
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return resolve(copyOf(projectCreationCopy).noGit)
        const last = `${stdout}${stderr}`
          .split(/\r\n|\r|\n/)
          .map((line) => line.trim())
          .filter(Boolean)
          .at(-1)
        resolve(copyOf(projectCreationCopy).gitFailed(args[0], last ?? error.message))
      },
    )
  })
}

function failed(error: string, cleanup: string | null, step: CreationStep | null, retry: string | null) {
  return { ok: false as const, error, cleanup, step, retry }
}

interface Creation {
  id: ProjectId
  dir: string
  name: string
  title: string | null
  engine: Engine
  shown: string
}

const RETRY_FILE = join('.dfs', 'creation-failed')

function retryMarker({ dir, id }: Pick<Creation, 'dir' | 'id'>) {
  return JSON.stringify({ dir, id })
}

function unfinishedProject(dir: string, name: string, shown: string): Creation | null {
  try {
    const data = JSON.parse(readFileSync(join(dir, PROJECT_FILE), 'utf8'))
    const id = ProjectId.parse(data.id)
    const engine = ENGINES.find((item) => item === data.engine)
    if (!engine || data.engineDir !== NEW_ENGINE_DIR) return null
    if (readFileSync(join(dir, RETRY_FILE), 'utf8') !== retryMarker({ dir, id })) return null
    return { dir, id, name, shown, engine, title: typeof data.title === 'string' ? data.title : null }
  } catch {
    return null
  }
}

export class ProjectCreator {
  readonly #db: Database
  readonly #projects: Projects
  readonly #newProjectsDir: () => string
  readonly #env: Env
  readonly #run: CommandRunner
  readonly #publish: (event: ConsoleEvent) => void
  readonly #running = new Map<string, Creation>()

  constructor({ db, projects, newProjectsDir, env = process.env, run = runCommand, publish }: ProjectCreatorOptions) {
    this.#db = db
    this.#projects = projects
    this.#newProjectsDir = newProjectsDir
    this.#env = env
    this.#run = run
    this.#publish = publish ?? (() => {})
  }

  #problem(dir: string) {
    const problem = newProjectsDirProblem(dir, this.#projects.home)
    return problem ? copyOf(projectCreationCopy).badDir(problem) : null
  }

  info(): NewProjectInfo {
    const dir = this.#newProjectsDir()
    const problem = this.#problem(dir)
    return {
      dir,
      problem,
      problemInSettings: problem !== null,
      lastEngine: lastNewProjectEngine(this.#db),
    }
  }

  #target(name: string, expectedParent?: string) {
    const parent = this.#newProjectsDir()
    if (expectedParent !== undefined && parent !== expectedParent)
      throw new ProjectError(409, copyOf(projectCreationCopy).dirChanged)
    const problem = this.#problem(parent)
    if (problem) throw new ProjectError(400, problem)
    const dir = join(parent, name)
    this.#projects.checkIsolated(dir)
    return dir
  }

  async create(body: CreateProjectBody): Promise<CreateProjectResponse> {
    const name = body.slug.trim()
    const title = cleanTitle(body.title)
    if (!SLUG_PATTERN.test(name)) throw new ProjectError(400, SLUG_RULE())
    if (title && (title.length > TITLE_LIMIT || /[\r\n]/.test(title))) {
      throw new ProjectError(400, copyOf(projectCreationCopy).titleLimit(TITLE_LIMIT))
    }
    if (!ENGINES.includes(body.engine)) throw new ProjectError(400, ENGINE_RULE())
    if (!newProjectEngine(body.engine)) throw new ProjectError(400, NO_REMOTION())
    const dir = this.#target(name, body.dir)
    const creation: Creation = {
      id: newProjectId(),
      dir,
      name,
      title,
      engine: body.engine,
      shown: tildePath(dir, this.#projects.home),
    }
    const taken = copyOf(projectCreationCopy).exists(creation.shown)
    if (existsSync(dir) || this.#running.has(name)) throw new ProjectError(409, taken)
    this.#progress(creation, 'files')
    try {
      mkdirSync(dir)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw new ProjectError(409, taken)
      return failed(
        withDetail(copyOf(projectCreationCopy).mkdirFailed(creation.shown), (error as Error).message),
        copyOf(projectCreationCopy).noLeftovers,
        'files',
        null,
      )
    }
    try {
      for (const [file, text] of Object.entries(projectFiles(creation.id, title, name, body.engine))) {
        mkdirSync(join(dir, file, '..'), { recursive: true })
        writeFileSync(join(dir, file), text, { flag: 'wx' })
      }
    } catch (error) {
      return failed(
        withDetail(copyOf(projectCreationCopy).writeFailed, (error as Error).message),
        this.#leftover(creation),
        'files',
        null,
      )
    }
    return this.#build(creation)
  }

  async retry(name: string, expectedParent?: string, id?: ProjectId, recover = false): Promise<CreateProjectResponse> {
    if (!SLUG_PATTERN.test(name)) throw new ProjectError(400, copyOf(projectCreationCopy).badRetryDir)
    const dir = this.#target(name, expectedParent)
    const shown = tildePath(dir, this.#projects.home)
    const running = this.#running.get(name)
    const file = readIdFile(dir)
    const refused = new ProjectError(409, copyOf(projectCreationCopy).notRetryable(shown))
    if (file.kind !== 'ok') throw refused
    if (!id || file.id !== id || (running && (running.id !== id || running.dir !== dir)))
      throw new ProjectError(409, copyOf(newProjectCopy).unverified)
    if (running)
      return { ...failed(copyOf(projectCreationCopy).creating(shown), null, null, name), retryId: id, running: true }
    if (this.#projects.dirs().includes(dir)) {
      if (
        recover &&
        !existsSync(join(dir, RETRY_FILE)) &&
        (await this.#committed(dir)) &&
        this.#projects.resolve(id).dir === dir
      )
        return { ok: true, id, name }
      throw new ProjectError(409, copyOf(projectCreationCopy).alreadyListed(shown))
    }
    const creation = unfinishedProject(dir, name, shown)
    if (!creation || id !== creation.id) throw refused
    if (!newProjectEngine(creation.engine)) throw new ProjectError(409, NO_REMOTION())
    return this.#build(creation, true)
  }

  async #committed(dir: string) {
    if (!existsSync(join(dir, '.git'))) return false
    return (await runGit(['rev-parse', '--verify', '-q', 'HEAD'], dir, gitEnvironment(this.#env))) === null
  }

  #leftover({ shown, dir }: Creation) {
    return copyOf(projectCreationCopy).leftoverDir(shown, dir)
  }

  #retryable(creation: Creation) {
    return copyOf(projectCreationCopy).leftoverRetry(creation.shown, creation.dir)
  }

  #progress(creation: Creation, step: CreationStep, line: string | null = null) {
    this.#publish({ type: 'creation', creation: { name: creation.name, engine: creation.engine, step, line } })
  }

  async #build(creation: Creation, retry = false): Promise<CreateProjectResponse> {
    const { dir, name, shown, id } = creation
    this.#running.set(name, creation)
    try {
      if (retry) {
        if (await this.#committed(dir)) throw new ProjectError(409, copyOf(projectCreationCopy).committed(shown))
        const refused = new ProjectError(409, copyOf(projectCreationCopy).notRetryable(shown))
        if (this.#projects.dirs().includes(dir) || unfinishedProject(dir, name, shown)?.id !== id) throw refused
        try {
          unlinkSync(join(dir, RETRY_FILE))
        } catch {
          throw refused
        }
      }
      return await this.#steps(creation)
    } finally {
      this.#running.delete(name)
    }
  }

  async #steps(creation: Creation): Promise<CreateProjectResponse> {
    const { dir, name, title, engine } = creation
    const env = gitEnvironment(this.#env)
    const stop = (step: CreationStep, error: string) => {
      try {
        writeFileSync(join(dir, RETRY_FILE), retryMarker(creation), { flag: 'wx' })
      } catch {
        return failed(error, this.#leftover(creation), step, null)
      }
      return { ...failed(error, this.#retryable(creation), step, name), retryId: creation.id }
    }
    this.#progress(creation, 'git')
    const init = await runGit(['init', '-q', '-b', 'main'], dir, env)
    if (init) return stop('git', copyOf(projectCreationCopy).gitInitFailed(init))
    for (const args of projectGitConfig()) {
      const configured = await runGit(args, dir, env)
      if (configured) return stop('git', copyOf(projectCreationCopy).gitInitFailed(configured))
    }
    const scaffold = { projectDir: dir, engineDir: NEW_ENGINE_DIR, env, run: this.#run }
    this.#progress(creation, 'engine')
    rmSync(join(dir, NEW_ENGINE_DIR), { recursive: true, force: true })
    const engineProblem = await scaffoldEngine({
      ...scaffold,
      engine,
      onLine: (line) => this.#progress(creation, 'engine', line),
    })
    if (engineProblem) return stop('engine', engineProblem)
    if (engine === 'hyperframes') {
      this.#progress(creation, 'gsap')
      const gsapProblem = await installGsap({ ...scaffold, onLine: (line) => this.#progress(creation, 'gsap', line) })
      if (gsapProblem) return stop('gsap', gsapProblem)
    }
    this.#progress(creation, 'commit')
    for (const args of [
      ['add', '-A'],
      ['commit', '-q', '-m', firstCommitMessage(title ?? name)],
    ]) {
      const gitProblem = await runGit(args, dir, env)
      if (gitProblem) return stop('commit', copyOf(projectCreationCopy).commitFailed(gitProblem))
    }
    rememberNewProjectEngine(this.#db, engine)
    try {
      return { ok: true, id: this.#projects.add(dir).id, name }
    } catch (error) {
      return failed(
        withDetail(copyOf(projectCreationCopy).listFailed, (error as Error).message),
        copyOf(projectCreationCopy).addByHand(creation.shown),
        'commit',
        null,
      )
    }
  }
}
