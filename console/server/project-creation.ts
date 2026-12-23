import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  ambientLanguage,
  copyOf,
  type Language,
  NEW_ENGINE_DIR,
  NEW_PROJECT_ENGINE,
  newProjectId,
  ProjectId,
  WEB_ENTRY,
  withDetail,
} from '@dfs/contracts'
import { isWindows } from '@dfs/contracts/process'
import { writeNewVideo } from '@dfs/plugin-server/new-video'
import type {
  ConsoleEvent,
  CreateProjectBody,
  CreateProjectResponse,
  CreationStep,
  NewProjectInfo,
} from '../shared/api.ts'
import { newProjectCopy } from '../shared/copy/new-project.ts'
import { tildePath } from '../shared/home-path.ts'
import { SLUG_PATTERN, SLUG_RULE, TITLE_LIMIT } from '../shared/new-project.ts'
import { projectCreationAgentText } from './agent-text/project-creation.ts'
import { agentEnvironment } from './agents/env.ts'
import { newProjectsDirProblem } from './console-settings.ts'
import { projectCreationCopy } from './copy/project-creation.ts'
import { PROJECT_FILE, ProjectError, type Projects, readIdFile } from './projects.ts'

type Env = Record<string, string | undefined>

const GIT_TIMEOUT_MS = 60_000
const INHERITED_GIT_VARIABLES = ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_OBJECT_DIRECTORY', 'GIT_COMMON_DIR']
const GITIGNORE = ['node_modules/', '.DS_Store', '.env']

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

export function projectAgentsText(name: string, language: Language = ambientLanguage()) {
  const text = projectCreationAgentText[language]
  return [`# ${name}`, '', text.intro(name), '', text.video(NEW_ENGINE_DIR), text.storyboard, text.editor, ''].join(
    '\n',
  )
}

export function projectFiles(id: ProjectId, title: string | null, name: string): Record<string, string> {
  const fields = { id, ...(title ? { title } : {}), engine: NEW_PROJECT_ENGINE, engineDir: NEW_ENGINE_DIR }
  return {
    [PROJECT_FILE]: `${JSON.stringify(fields, null, 2)}\n`,
    'AGENTS.md': projectAgentsText(title ?? name),
    'CLAUDE.md': '@AGENTS.md\n',
    '.gitignore': [...GITIGNORE, ''].join('\n'),
  }
}

export interface ProjectCreatorOptions {
  projects: Projects
  newProjectsDir: () => string
  env?: Env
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
    if (data.engine !== NEW_PROJECT_ENGINE || data.engineDir !== NEW_ENGINE_DIR) return null
    if (!existsSync(join(dir, NEW_ENGINE_DIR, WEB_ENTRY))) return null
    if (readFileSync(join(dir, RETRY_FILE), 'utf8') !== retryMarker({ dir, id })) return null
    return { dir, id, name, shown, title: typeof data.title === 'string' ? data.title : null }
  } catch {
    return null
  }
}

export class ProjectCreator {
  readonly #projects: Projects
  readonly #newProjectsDir: () => string
  readonly #env: Env
  readonly #publish: (event: ConsoleEvent) => void
  readonly #running = new Map<string, Creation>()

  constructor({ projects, newProjectsDir, env = process.env, publish }: ProjectCreatorOptions) {
    this.#projects = projects
    this.#newProjectsDir = newProjectsDir
    this.#env = env
    this.#publish = publish ?? (() => {})
  }

  #problem(dir: string) {
    const problem = newProjectsDirProblem(dir, this.#projects.home)
    return problem ? copyOf(projectCreationCopy).badDir(problem) : null
  }

  info(): NewProjectInfo {
    const dir = this.#newProjectsDir()
    const problem = this.#problem(dir)
    return { dir, problem, problemInSettings: problem !== null }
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
    const dir = this.#target(name, body.dir)
    const creation: Creation = {
      id: newProjectId(),
      dir,
      name,
      title,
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
      for (const [file, text] of Object.entries(projectFiles(creation.id, title, name))) {
        mkdirSync(join(dir, file, '..'), { recursive: true })
        writeFileSync(join(dir, file), text, { flag: 'wx' })
      }
      writeNewVideo(join(dir, NEW_ENGINE_DIR))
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

  #progress(creation: Creation, step: CreationStep) {
    this.#publish({ type: 'creation', creation: { name: creation.name, step } })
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
    const { dir, name, title } = creation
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
    this.#progress(creation, 'commit')
    for (const args of [
      ['add', '-A'],
      ['commit', '-q', '-m', firstCommitMessage(title ?? name)],
    ]) {
      const gitProblem = await runGit(args, dir, env)
      if (gitProblem) return stop('commit', copyOf(projectCreationCopy).commitFailed(gitProblem))
    }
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
