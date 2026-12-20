import { lstatSync, realpathSync } from 'node:fs'
import { lstat, opendir, readdir, rm } from 'node:fs/promises'
import { dirname, isAbsolute, join, parse, resolve } from 'node:path'
import {
  ASSETS_PLUGIN_ID,
  copyOf,
  localized,
  PROJECT_REMOVED_EVENT,
  type ProjectId,
  projectDeleteErrorReason,
} from '@dfs/contracts'
import type {
  ConsoleEvent,
  DeleteFailure,
  DeleteProjectResponse,
  ProjectDeleteDir,
  ProjectDeletePluginPart,
  ProjectDeletePreview,
  ProjectSummary,
} from '../shared/api.ts'
import { tildePath } from '../shared/home-path.ts'
import { projectLabel } from '../shared/project-title.ts'
import { projectGoneMessage } from '../shared/thread-actions.ts'
import { projectDeletionCopy } from './copy/project-deletion.ts'
import type { PluginHost } from './plugins/host.ts'
import type { DeleteTarget, PluginDeleteReport, PluginDeleteSource } from './plugins/project-delete.ts'
import { isInside, PROJECT_FILE, ProjectError, type Projects, readIdFile } from './projects.ts'
import type { Conversations } from './threads/conversations.ts'
import type { Worktrees } from './worktrees.ts'

export const PROJECT_DELETED_REASON = (): string => copyOf(projectDeletionCopy).projectGone
export const DELETING_MESSAGE = (): string => copyOf(projectDeletionCopy).closing
export const CONFIRM_MISMATCH = (): string => copyOf(projectDeletionCopy).nameMismatch
export const MEASURE_LIMIT_MS = 10_000
export const DIR_GONE = (): string => copyOf(projectDeletionCopy).dirGone
export const NOTHING_TO_RETRY = (): string => copyOf(projectDeletionCopy).restarted

export interface DirProblemInput {
  dir: string
  projectId: string
  home: string
  guarded: readonly string[]
  roots: readonly string[]
  otherProjects: readonly string[]
}

function realOrNull(path: string) {
  try {
    return realpathSync(path)
  } catch {
    return null
  }
}

function overlaps(dir: string, other: string) {
  return isInside(dir, other) || isInside(other, dir)
}

export function dirDeleteProblem({
  dir,
  projectId,
  home,
  guarded,
  roots,
  otherProjects,
}: DirProblemInput): string | null {
  if (!isAbsolute(dir) || resolve(dir) !== dir || parse(dir).root === dir) return copyOf(projectDeletionCopy).badPath
  let stat: ReturnType<typeof lstatSync>
  try {
    stat = lstatSync(dir)
  } catch {
    return DIR_GONE()
  }
  if (stat.isSymbolicLink()) return copyOf(projectDeletionCopy).pathIsLink
  if (!stat.isDirectory()) return copyOf(projectDeletionCopy).pathNotDir
  if (realOrNull(dir) !== dir) return copyOf(projectDeletionCopy).pathHasLink
  const realHome = realOrNull(home) ?? home
  if (isInside(realHome, dir)) return copyOf(projectDeletionCopy).homeOrAbove
  for (const path of roots) {
    const real = realOrNull(path) ?? path
    if (isInside(real, dir)) return copyOf(projectDeletionCopy).projectsDirOrAbove(tildePath(real, home))
  }
  for (const path of guarded) {
    const real = realOrNull(path) ?? path
    if (overlaps(dir, real)) return copyOf(projectDeletionCopy).overlapsConsole(tildePath(real, home))
  }
  for (const path of otherProjects) {
    const real = realOrNull(path) ?? path
    if (isInside(real, dir)) return copyOf(projectDeletionCopy).containsProjects(tildePath(real, home))
  }
  const idFile = readIdFile(dir)
  if (idFile.kind !== 'ok' || idFile.id !== projectId) return copyOf(projectDeletionCopy).idMismatch
  return null
}

export async function measureDir(dir: string, deadline = Date.now() + MEASURE_LIMIT_MS) {
  let size = 0
  let files = 0
  const stack = [dir]
  while (stack.length) {
    if (Date.now() > deadline) return null
    const current = stack.pop() as string
    let handle: Awaited<ReturnType<typeof opendir>>
    try {
      handle = await opendir(current)
    } catch {
      continue
    }
    for await (const entry of handle) {
      const path = join(current, entry.name)
      if (entry.isDirectory()) {
        stack.push(path)
        continue
      }
      try {
        size += (await lstat(path)).size
        files += 1
      } catch {}
    }
  }
  return { size, files }
}

export interface ProjectDeletionOptions {
  projects: Pick<Projects, 'list' | 'remove' | 'resolve'>
  conversations: Pick<
    Conversations,
    'projectBusy' | 'projectBlocked' | 'closeProject' | 'reopenProject' | 'deleteProjectThreads'
  > & { store: Pick<Conversations['store'], 'list'> }
  plugins: PluginDeleteSource
  host: Pick<PluginHost, 'stopProject' | 'notify'>
  worktrees?: Pick<Worktrees, 'list' | 'removeProject'>
  publish: (event: ConsoleEvent) => void
  home: string
  guarded: () => readonly string[]
  roots: () => readonly string[]
}

interface Leftover {
  project: ProjectSummary
  plugins: Set<string>
  guard: boolean
  checkpoints: boolean
  worktrees: boolean
  dir: boolean
}

interface Outcome {
  failures: DeleteFailure[]
  leftover: Omit<Leftover, 'project'>
}

function pluginPart(answer: PluginDeleteReport): ProjectDeletePluginPart {
  return {
    plugin: answer.plugin,
    name: answer.name,
    global: answer.global,
    deletes: answer.report?.deletes ?? [],
    keeps: answer.report?.keeps ?? [],
  }
}

function pluginOutcome(answers: readonly PluginDeleteReport[]) {
  const failures: DeleteFailure[] = []
  const left = new Set<string>()
  for (const answer of answers) {
    const own = answer.report && !answer.error ? answer.report.failures : null
    if (own && !own.length) continue
    left.add(answer.plugin)
    failures.push(
      ...(own ?? [{ text: copyOf(projectDeletionCopy).pluginDataFailed(localized(answer.name)), path: null }]).map(
        ({ text, path }) => ({
          text,
          path,
        }),
      ),
    )
  }
  return { failures, left }
}

const ASSET_GUARD = new Set([ASSETS_PLUGIN_ID])

function blockedOf(answers: readonly PluginDeleteReport[], requireAssets = false) {
  const blocked = answers.find((answer) => answer.report?.blocked)?.report?.blocked
  if (blocked) return blocked
  const assets = answers.find((answer) => answer.plugin === ASSETS_PLUGIN_ID)
  return (assets || requireAssets) && (!assets?.report || assets.error)
    ? copyOf(projectDeletionCopy).assetsUnchecked
    : null
}

const ID_DIR = dirname(PROJECT_FILE)
const RM_OPTIONS = { recursive: true, force: true, maxRetries: 2 } as const

async function removeDir(dir: string) {
  const entries = await readdir(dir).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return null
    throw error
  })
  if (!entries) return
  let failed: unknown = null
  for (const name of entries) {
    if (name === ID_DIR) continue
    await rm(join(dir, name), RM_OPTIONS).catch((error: unknown) => {
      failed ??= error
    })
  }
  if (failed) throw failed
  await rm(dir, RM_OPTIONS)
}

export class ProjectDeletion {
  readonly #options: ProjectDeletionOptions
  readonly #running = new Set<string>()
  readonly #leftovers = new Map<string, Leftover>()

  constructor(options: ProjectDeletionOptions) {
    this.#options = options
  }

  #find(id: string): ProjectSummary {
    const project = this.#options.projects.list().find((candidate) => candidate.id === id)
    if (!project) throw new ProjectError(404, projectGoneMessage())
    return project
  }

  #target(project: ProjectSummary, listed: boolean): DeleteTarget {
    let opens = false
    if (listed)
      try {
        this.#options.projects.resolve(project.id)
        opens = true
      } catch {}
    return { id: project.id as ProjectId, dir: project.dir, opens }
  }

  #dirProblem(project: ProjectSummary) {
    return dirDeleteProblem({
      dir: project.dir,
      projectId: project.id,
      home: this.#options.home,
      guarded: this.#options.guarded(),
      roots: this.#options.roots(),
      otherProjects: this.#options.projects
        .list()
        .filter((other) => other.id !== project.id)
        .map((other) => other.dir),
    })
  }

  async preview(id: string): Promise<ProjectDeletePreview> {
    const project = this.#find(id)
    const { conversations } = this.#options
    const problem = this.#dirProblem(project)
    const [measured, answers, worktrees] = await Promise.all([
      problem ? Promise.resolve(null) : measureDir(project.dir),
      this.#options.plugins.ask(this.#target(project, true), 'check'),
      this.#options.worktrees?.list(project.id) ?? [],
    ])
    const dir: ProjectDeleteDir =
      problem === DIR_GONE()
        ? { state: 'gone' }
        : problem
          ? { state: 'keep', reason: problem }
          : { state: 'delete', size: measured?.size ?? null }
    return {
      project: { id: project.id, name: project.name, title: project.title, dir: project.dir },
      threads: conversations.store.list(project.id).length,
      worktrees: worktrees.map((worktree) => worktree.branch),
      busy: conversations.projectBusy(project.id),
      dir,
      plugins: answers.map(pluginPart),
      blocked: this.#running.has(project.id)
        ? DELETING_MESSAGE()
        : (conversations.projectBlocked(project.id) ?? blockedOf(answers)),
    }
  }

  async delete(id: string, confirm: string): Promise<DeleteProjectResponse> {
    const project = this.#find(id)
    if (confirm.trim() !== projectLabel(project)) return { ok: false, error: CONFIRM_MISMATCH(), busy: [] }
    return this.#exclusive(project.id, () => this.#delete(project))
  }

  async retry(id: string): Promise<DeleteProjectResponse> {
    const left = this.#leftovers.get(id)
    if (!left) {
      if (this.#options.projects.list().some((project) => project.id === id))
        return { ok: false, error: copyOf(projectDeletionCopy).notDeleted, busy: [] }
      return { ok: false, error: NOTHING_TO_RETRY(), busy: [] }
    }
    return this.#exclusive(id, () => this.#finish(left.project, left))
  }

  async #exclusive(id: string, run: () => Promise<DeleteProjectResponse>) {
    if (this.#running.has(id)) return { ok: false as const, error: DELETING_MESSAGE(), busy: [] }
    this.#running.add(id)
    try {
      return await run()
    } finally {
      this.#running.delete(id)
    }
  }

  async #apply(target: DeleteTarget, removeDir: boolean, left?: Leftover) {
    const { plugins } = this.#options
    const only = left?.plugins
    const checks = only && new Set(only)
    let guard = left?.guard ?? false
    if (removeDir) {
      const prepared = await plugins.ask({ ...target, prepareOnly: true }, 'apply', ASSET_GUARD)
      const refused = blockedOf(prepared, guard)
      if (refused) return { ok: false as const, error: refused, busy: [] }
      guard = prepared.some((answer) => answer.plugin === ASSETS_PLUGIN_ID)
      checks?.add(ASSETS_PLUGIN_ID)
    }
    const checked = !checks || checks.size ? await plugins.ask(target, 'check', checks) : []
    const blocked = blockedOf(checked, guard && (!checks || checks.has(ASSETS_PLUGIN_ID)))
    if (blocked) return { ok: false as const, error: blocked, busy: [] }
    guard ||= checked.some((answer) => answer.plugin === ASSETS_PLUGIN_ID)
    const answers = !only || only.size ? await plugins.ask(target, 'apply', only) : []
    const refused = blockedOf(answers, guard && (!only || only.has(ASSETS_PLUGIN_ID)))
    if (refused) return { ok: false as const, error: refused, busy: [] }
    return { ok: true as const, guard, ...pluginOutcome(answers) }
  }

  async #delete(project: ProjectSummary): Promise<DeleteProjectResponse> {
    const { conversations, host, projects } = this.#options
    const projectId = project.id as ProjectId
    const closed = await conversations.closeProject(projectId)
    if (!closed.ok) return closed
    try {
      const target = this.#target(project, true)
      const dirProblem = this.#dirProblem(project)
      const applied = await this.#apply(target, dirProblem === null)
      if (!applied.ok) return applied
      await host.stopProject(projectId, PROJECT_DELETED_REASON())
      projects.remove(projectId)
      this.#options.publish({ type: 'project-deleted', projectId })
      const rest = await this.#cleanUp(project, {
        guard: applied.guard,
        checkpoints: true,
        worktrees: true,
        dir: dirProblem === null ? null : false,
      })
      await host.notify({ type: PROJECT_REMOVED_EVENT, projectId })
      return this.#record(project, {
        failures: [...applied.failures, ...rest.failures],
        leftover: { ...rest.leftover, plugins: applied.left },
      })
    } finally {
      conversations.reopenProject(projectId)
    }
  }

  async #finish(project: ProjectSummary, left: Leftover): Promise<DeleteProjectResponse> {
    const target = this.#target(project, false)
    const applied = await this.#apply(target, left.dir, left)
    if (!applied.ok) return applied
    const rest = await this.#cleanUp(project, {
      guard: applied.guard,
      checkpoints: left.checkpoints,
      worktrees: left.worktrees,
      dir: left.dir ? this.#dirProblem(project) : false,
    })
    return this.#record(project, {
      failures: [...applied.failures, ...rest.failures],
      leftover: { ...rest.leftover, plugins: applied.left },
    })
  }

  #record(project: ProjectSummary, outcome: Outcome): DeleteProjectResponse {
    const { leftover } = outcome
    if (leftover.plugins.size || leftover.checkpoints || leftover.worktrees || leftover.dir)
      this.#leftovers.set(project.id, { project, ...leftover })
    else this.#leftovers.delete(project.id)
    return { ok: true, failures: outcome.failures }
  }

  async #cleanUp(
    project: ProjectSummary,
    todo: { guard: boolean; checkpoints: boolean; worktrees: boolean; dir: string | null | false },
  ) {
    const failures: DeleteFailure[] = []
    const leftover = { guard: todo.guard, checkpoints: false, worktrees: false, dir: false }
    if (todo.checkpoints) {
      const { checkpoints } = await this.#options.conversations.deleteProjectThreads(project.id)
      if (checkpoints?.error) {
        leftover.checkpoints = true
        failures.push({ text: copyOf(projectDeletionCopy).undoRecordsFailed(checkpoints.error), path: checkpoints.dir })
      }
    }
    if (todo.worktrees && this.#options.worktrees) {
      const left = await this.#options.worktrees
        .removeProject(project.id, project.dir)
        .catch((error: Error) => [{ text: copyOf(projectDeletionCopy).worktreeFailed(error.message), path: null }])
      if (left.length) {
        leftover.worktrees = true
        failures.push(...left)
      }
    }
    if (todo.dir === false || todo.dir === DIR_GONE()) return { failures, leftover }
    let reason = todo.dir ?? this.#dirProblem(project)
    if (reason === DIR_GONE()) return { failures, leftover }
    if (reason === null)
      try {
        await removeDir(project.dir)
      } catch (error) {
        reason = projectDeleteErrorReason(error)
      }
    if (reason !== null) {
      leftover.dir = true
      failures.push({ text: copyOf(projectDeletionCopy).dirFailed(reason), path: project.dir })
    }
    return { failures, leftover }
  }
}
