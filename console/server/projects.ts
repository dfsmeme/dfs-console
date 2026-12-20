import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'
import { copyOf, type Engine, isInsideHostPath, newProjectId, ProjectId, projectEngine } from '@dfs/contracts'
import type { ProjectSummary } from '../shared/api.ts'
import { tildePath } from '../shared/home-path.ts'
import { projectsCopy } from './copy/projects.ts'
import type { Database } from './db.ts'
import { absolutePath, HOST_PLATFORM, NOT_ABSOLUTE } from './paths.ts'

export const PROJECT_FILE = join('.dfs', 'project.json')

export class ProjectError extends Error {
  readonly status: 400 | 404 | 409

  constructor(status: 400 | 404 | 409, message: string) {
    super(message)
    this.status = status
  }
}

export interface ResolvedProject {
  id: ProjectId
  name: string
  dir: string
}

type IdFile = { kind: 'none' } | { kind: 'ok'; id: ProjectId } | { kind: 'invalid' }

interface ProjectRow {
  id: string
  dir: string
  name: string
  opened_at: number | null
}

export function projectEngineOf(dir: string): Engine | null {
  return readEngineProject(dir)?.engine ?? null
}

export function readEngineProject(dir: string) {
  let projectFile: string | null
  try {
    projectFile = readFileSync(join(dir, PROJECT_FILE), 'utf8')
  } catch {
    projectFile = null
  }
  const read = projectEngine(projectFile, (engineDir) => isDirectory(join(dir, engineDir)))
  return read.ok ? read.project : null
}

export function isVideoRepo(dir: string) {
  return existsSync(join(dir, PROJECT_FILE))
}

export function readIdFile(dir: string): IdFile {
  let text: string
  try {
    text = readFileSync(join(dir, PROJECT_FILE), 'utf8')
  } catch {
    return { kind: 'none' }
  }
  try {
    const parsed = ProjectId.safeParse((JSON.parse(text) as { id?: unknown }).id)
    return parsed.success ? { kind: 'ok', id: parsed.data } : { kind: 'invalid' }
  } catch {
    return { kind: 'invalid' }
  }
}

const INVALID_ID_FILE = (): string => copyOf(projectsCopy).badFile(PROJECT_FILE)

function writeIdFile(dir: string, id: ProjectId) {
  mkdirSync(join(dir, '.dfs'), { recursive: true })
  try {
    writeFileSync(join(dir, PROJECT_FILE), `${JSON.stringify({ id }, null, 2)}\n`, { flag: 'wx' })
    return id
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    const existing = readIdFile(dir)
    if (existing.kind === 'ok') return existing.id
    throw new ProjectError(409, INVALID_ID_FILE())
  }
}

function isDirectory(dir: string) {
  try {
    return statSync(dir).isDirectory()
  } catch {
    return false
  }
}

export function isInside(dir: string, parent: string, platform = HOST_PLATFORM) {
  return isInsideHostPath(dir, parent, platform)
}

function compareNames(a: string, b: string) {
  return b.localeCompare(a, 'en', { numeric: true })
}

export const PROJECT_TITLE_LIMIT = 100

function readTitle(file: string): unknown {
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'))
    return (parsed as { title?: unknown } | null)?.title
  } catch {
    return undefined
  }
}

export function projectTitle(dir: string): string | null {
  const title = readTitle(join(dir, PROJECT_FILE))
  if (typeof title !== 'string') return null
  const line = title.replace(/\s+/g, ' ').trim()
  return line && line.length <= PROJECT_TITLE_LIMIT ? line : null
}

export function projectProblem(id: string, dir: string, home = homedir()): string | null {
  const shown = tildePath(dir, home)
  if (!isDirectory(dir)) return copyOf(projectsCopy).missing(shown)
  const idFile = readIdFile(dir)
  if (idFile.kind !== 'ok' || idFile.id !== id) return copyOf(projectsCopy).idMismatch(shown)
  return null
}

export const HOME_DIR_TEXT = (): string => copyOf(projectsCopy).homeDir

export function containsHome(dir: string, home: string) {
  try {
    return isInside(realpathSync(home), realpathSync(dir))
  } catch {
    return false
  }
}

export interface ProjectsOptions {
  isolatedRoot?: string
  home?: string
}

export class Projects {
  readonly #db: Database
  readonly #home: string
  readonly #isolatedRoot?: string

  constructor(db: Database, { home = homedir(), isolatedRoot }: ProjectsOptions = {}) {
    this.#db = db
    this.#isolatedRoot = isolatedRoot
    if (isolatedRoot) for (const dir of this.dirs()) this.checkIsolated(dir)
    this.#home = home
  }

  checkIsolated(dir: string) {
    const root = this.#isolatedRoot
    if (!root) return
    const reject = () => {
      throw new ProjectError(400, copyOf(projectsCopy).isolated(root))
    }
    if (root === dir || !isInside(dir, root) || realpathSync(root) !== root) reject()
    const entry = lstatSync(dir, { throwIfNoEntry: false })
    if (!entry) return
    if (!entry.isDirectory() || realpathSync(dir) !== dir) reject()
    for (const name of ['.dfs', '.git']) {
      const meta = lstatSync(join(dir, name), { throwIfNoEntry: false })
      if (meta && !meta.isDirectory()) reject()
    }
    for (const name of [PROJECT_FILE, '.dfs/assets.json']) {
      const file = lstatSync(join(dir, name), { throwIfNoEntry: false })
      if (file && (!file.isFile() || file.nlink !== 1)) reject()
    }
  }

  #row(id: string) {
    return this.#db.prepare('SELECT id, dir, name, opened_at FROM projects WHERE id = ?').get(id) as
      | ProjectRow
      | undefined
  }

  list(): ProjectSummary[] {
    const rows = this.#db.prepare('SELECT id, dir, name, opened_at FROM projects').all() as unknown as ProjectRow[]
    if (this.#isolatedRoot) for (const row of rows) this.checkIsolated(row.dir)
    return rows
      .map((row) => ({
        id: row.id,
        name: row.name,
        title: projectTitle(row.dir),
        dir: row.dir,
        openedAt: row.opened_at,
        problem: projectProblem(row.id, row.dir, this.#home),
      }))
      .sort((a, b) => {
        if (a.openedAt !== null || b.openedAt !== null) return (b.openedAt ?? 0) - (a.openedAt ?? 0)
        return compareNames(basename(a.dir), basename(b.dir)) || compareNames(a.dir, b.dir)
      })
  }

  dirs() {
    return (this.#db.prepare('SELECT dir FROM projects').all() as { dir: string }[]).map((row) => row.dir)
  }

  get home() {
    return this.#home
  }

  #shown(path: string) {
    return tildePath(path, this.#home)
  }

  #realDir(input: string) {
    const dir = absolutePath(input, this.#home)
    if (!dir) throw new ProjectError(400, NOT_ABSOLUTE())
    let real: string
    try {
      real = realpathSync(dir)
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (code === 'ENOENT' || code === 'ENOTDIR')
        throw new ProjectError(404, copyOf(projectsCopy).missing(this.#shown(dir)))
      throw new ProjectError(
        400,
        copyOf(projectsCopy).unreadable(code ?? copyOf(projectsCopy).unknownReason, this.#shown(dir)),
      )
    }
    if (!isDirectory(real)) throw new ProjectError(400, copyOf(projectsCopy).notDir(this.#shown(real)))
    return real
  }

  add(input: string): { id: ProjectId; name: string; existed: boolean } {
    const dir = this.#realDir(input)
    this.checkIsolated(dir)
    if (containsHome(dir, this.#home))
      throw new ProjectError(400, copyOf(projectsCopy).homeLine(HOME_DIR_TEXT(), this.#shown(dir)))
    const idFile = readIdFile(dir)
    if (idFile.kind === 'invalid') throw new ProjectError(409, INVALID_ID_FILE())
    const id = idFile.kind === 'ok' ? idFile.id : writeIdFile(dir, newProjectId())
    const row = this.#row(id)
    const name = basename(dir)
    if (row?.dir === dir) return { id, name: row.name, existed: true }
    if (row) this.checkIsolated(row.dir)
    if (row && projectProblem(id, row.dir, this.#home) === null) {
      throw new ProjectError(409, copyOf(projectsCopy).duplicateId(row.dir, PROJECT_FILE))
    }
    this.#db
      .prepare(
        'INSERT INTO projects (id, dir, name) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET dir = excluded.dir, name = excluded.name',
      )
      .run(id, dir, name)
    return { id, name, existed: false }
  }

  remove(id: string) {
    const removed = this.#db.prepare('DELETE FROM projects WHERE id = ?').run(id)
    if (removed.changes === 0) throw new ProjectError(404, copyOf(projectsCopy).notListed)
  }

  resolve(id: string): ResolvedProject {
    const parsed = ProjectId.safeParse(id)
    const row = parsed.success ? this.#row(parsed.data) : undefined
    if (!parsed.success || !row) throw new ProjectError(404, copyOf(projectsCopy).addFirst)
    this.checkIsolated(row.dir)
    const problem = projectProblem(row.id, row.dir, this.#home)
    if (problem) throw new ProjectError(404, copyOf(projectsCopy).cantOpen(problem))
    return { id: parsed.data, name: row.name, dir: row.dir }
  }

  open(id: string, now = Date.now()): ResolvedProject {
    const project = this.resolve(id)
    this.#db.prepare('UPDATE projects SET opened_at = ? WHERE id = ?').run(now, project.id)
    return project
  }
}
