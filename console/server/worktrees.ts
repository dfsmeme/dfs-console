import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { copyFile, link, lstat, mkdir, readdir, rm, rmdir, symlink } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { copyOf, projectDeleteErrorReason } from '@dfs/contracts'
import { isWindows } from '@dfs/contracts/process'
import type { DeleteFailure, WorktreeLeftover } from '../shared/api.ts'
import { worktreesCopy } from './copy/worktrees.ts'
import { gitEnvironment } from './project-creation.ts'

export const WORKTREE_BRANCH_PREFIX = 'dfs/'
export const NOT_GIT_MESSAGE = (): string => copyOf(worktreesCopy).notGit
export const NO_COMMIT_MESSAGE = (): string => copyOf(worktreesCopy).noCommits
const GIT_TIMEOUT_MS = 60_000
const SHOWN = 20
export const LINKED_TREE_FILES_MAX = 3000
export const COPIED_FILE_MAX = 64 * 1024 * 1024
const RUNTIME_DIRS = new Set(['node_modules'])

export interface WorktreeRecord {
  owner: string
  branch: string
  root: string
  dir: string
  base: string
  from: string
}

export interface WorktreeReport {
  branch: string
  dir: string
  gone: boolean
  commits: string[]
  commitCount: number
  files: string[]
  fileCount: number
  uncommitted: string[]
  uncommittedCount: number
}

export class WorktreeError extends Error {}

type Env = Record<string, string | undefined>

function lastLine(text: string) {
  return text
    .split(/\r\n|\r|\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .at(-1)
}

function lines(text: string) {
  return text.split('\n').filter(Boolean)
}

function nulEntries(text: string) {
  return text.split('\0').filter(Boolean)
}

export function worktreeBranch(owner: string) {
  return `${WORKTREE_BRANCH_PREFIX}${owner}`
}

export function parseWorktree(text: string | null): WorktreeRecord | null {
  if (!text) return null
  try {
    const value = JSON.parse(text) as Partial<WorktreeRecord>
    const fields = [value.owner, value.branch, value.root, value.dir, value.base, value.from]
    return fields.every((field) => typeof field === 'string' && field) ? (value as WorktreeRecord) : null
  } catch {
    return null
  }
}

export class Worktrees {
  readonly dir: string
  readonly #env: Env
  readonly #queues = new Map<string, Promise<unknown>>()

  constructor(options: { dir: string; env?: Env }) {
    this.dir = options.dir
    this.#env = { ...gitEnvironment(options.env), LC_ALL: 'C' }
  }

  #git(args: string[], cwd: string) {
    return new Promise<string>((resolve, reject) => {
      execFile(
        'git',
        ['-c', 'core.quotePath=false', ...args],
        { cwd, env: this.#env, timeout: GIT_TIMEOUT_MS, maxBuffer: 16 * 1024 * 1024, windowsHide: true },
        (error, stdout, stderr) => {
          if (!error) return resolve(stdout)
          if ((error as NodeJS.ErrnoException).code === 'ENOENT' && !existsSync(cwd))
            return reject(new WorktreeError(copyOf(worktreesCopy).missing(cwd)))
          if ((error as NodeJS.ErrnoException).code === 'ENOENT')
            return reject(new WorktreeError(copyOf(worktreesCopy).noGit))
          reject(
            new WorktreeError(
              copyOf(worktreesCopy).gitFailed(args[0], lastLine(`${stdout}${stderr}`) ?? error.message),
            ),
          )
        },
      )
    })
  }

  #serial<T>(key: string, run: () => Promise<T>): Promise<T> {
    const next = (this.#queues.get(key) ?? Promise.resolve()).then(run, run)
    const tail = next.catch(() => {})
    this.#queues.set(key, tail)
    void tail.then(() => {
      if (this.#queues.get(key) === tail) this.#queues.delete(key)
    })
    return next
  }

  projectDir(projectId: string) {
    return join(this.dir, projectId)
  }

  create(input: { projectId: string; owner: string; from: string }) {
    return this.#serial(input.projectId, async () => {
      let top: string
      try {
        top = await this.#git(['rev-parse', '--show-toplevel', '--show-prefix'], input.from)
      } catch {
        throw new WorktreeError(NOT_GIT_MESSAGE())
      }
      const prefix = (top.split('\n')[1] ?? '').trim().replace(/\/+$/, '')
      const base = (
        await this.#git(['rev-parse', '--verify', '-q', 'HEAD^{commit}'], input.from).catch(() => '')
      ).trim()
      if (!base) throw new WorktreeError(NO_COMMIT_MESSAGE())
      const root = join(this.projectDir(input.projectId), input.owner)
      const branch = worktreeBranch(input.owner)
      await mkdir(dirname(root), { recursive: true })
      try {
        await this.#git(['worktree', 'add', '--quiet', '-b', branch, root, base], input.from)
      } catch (error) {
        throw new WorktreeError(copyOf(worktreesCopy).openFailed((error as Error).message))
      }
      const pending = nulEntries(
        await this.#git(
          ['status', '--porcelain=v1', '-z', '--no-renames', '--untracked-files=normal', '--', '.'],
          input.from,
        ).catch(() => ''),
      ).length
      const record: WorktreeRecord = {
        owner: input.owner,
        branch,
        root,
        dir: prefix ? join(root, prefix) : root,
        base,
        from: input.from,
      }
      return { record, pending }
    })
  }

  async #top(dir: string) {
    return (await this.#git(['rev-parse', '--show-toplevel'], dir)).trim()
  }

  provision(projectId: string, from: string, root: string) {
    return this.#serial(projectId, async () => {
      const source = await this.#top(from)
      const out = await this.#git(
        ['ls-files', '--others', '--ignored', '--exclude-standard', '--directory', '-z'],
        source,
      ).catch(() => '')
      let linked = 0
      for (const entry of nulEntries(out)) {
        const relative = entry.replace(/\/+$/, '')
        if (!relative || relative.split('/').some((part) => part === '.git')) continue
        const target = join(root, relative)
        if (existsSync(target)) continue
        if (entry.endsWith('/')) {
          if (!RUNTIME_DIRS.has(basename(relative))) continue
          await mkdir(dirname(target), { recursive: true })
          await linkTree(join(source, relative), target)
          linked += 1
          continue
        }
        await mkdir(dirname(target), { recursive: true })
        if (await linkFile(join(source, relative), target)) linked += 1
      }
      return linked
    })
  }

  commitAll(projectId: string, root: string, message: string, since: string) {
    return this.#serial(projectId, async () => {
      await this.#git(['add', '-A'], root)
      const staged = await this.#git(['diff', '--cached', '--quiet'], root)
        .then(() => false)
        .catch(() => true)
      if (staged) await this.#git(['commit', '--quiet', '--no-verify', '-m', message], root)
      const commit = (await this.#git(['rev-parse', 'HEAD'], root)).trim()
      const files = nulEntries(await this.#git(['diff', '--name-only', '-z', since, commit], root).catch(() => ''))
      return { commit, files }
    })
  }

  head(dir: string) {
    return this.#git(['rev-parse', '--verify', '-q', 'HEAD^{commit}'], dir).then((out) => out.trim())
  }

  async contains(dir: string, commit: string) {
    if (!existsSync(dir)) return false
    return this.#git(['merge-base', '--is-ancestor', commit, 'HEAD'], dir)
      .then(() => true)
      .catch(() => false)
  }

  checkout(projectId: string, input: { from: string; root: string; commit: string }) {
    return this.#serial(projectId, async () => {
      if (existsSync(input.root)) return false
      await mkdir(dirname(input.root), { recursive: true })
      try {
        await this.#git(['worktree', 'add', '--quiet', '--detach', input.root, input.commit], input.from)
      } catch (error) {
        throw new WorktreeError(copyOf(worktreesCopy).roundDirFailed((error as Error).message))
      }
      return true
    })
  }

  removeDir(projectId: string, root: string, repoDir: string | null) {
    return this.#serial(projectId, async () => {
      const repo = repoDir && existsSync(repoDir) ? repoDir : null
      if (repo) await this.#git(['worktree', 'remove', '--force', '--force', root], repo).catch(() => {})
      await rm(root, { recursive: true, force: true, maxRetries: 2 }).catch(() => {})
      if (repo) await this.#git(['worktree', 'prune'], repo).catch(() => {})
    })
  }

  async #uncommitted(root: string) {
    const out = await this.#git(['status', '--porcelain=v1', '-z', '--no-renames', '--untracked-files=normal'], root)
    return nulEntries(out).map((entry) => `${entry.slice(0, 2).trim()} ${entry.slice(3)}`)
  }

  async report(record: WorktreeRecord): Promise<WorktreeReport> {
    const empty = { commits: [], commitCount: 0, files: [], fileCount: 0, uncommitted: [], uncommittedCount: 0 }
    if (!existsSync(record.root)) return { branch: record.branch, dir: record.dir, gone: true, ...empty }
    const target = existsSync(record.from)
      ? (await this.#git(['rev-parse', '--verify', '-q', 'HEAD^{commit}'], record.from).catch(() => '')).trim()
      : ''
    const since =
      (target ? (await this.#git(['merge-base', target, record.branch], record.root).catch(() => '')).trim() : '') ||
      record.base
    const range = `${since}..${record.branch}`
    const [count, log, diff, uncommitted] = await Promise.all([
      this.#git(['rev-list', '--count', range], record.root).catch(() => '0'),
      this.#git(['log', `-n${SHOWN}`, '--format=%h %s', range], record.root).catch(() => ''),
      this.#git(['diff', '--name-status', '--no-renames', '-z', since, record.branch], record.root).catch(() => ''),
      this.#uncommitted(record.root).catch(() => []),
    ])
    const parts = nulEntries(diff)
    const files: string[] = []
    for (let i = 0; i + 1 < parts.length; i += 2) files.push(`${parts[i]} ${parts[i + 1]}`)
    return {
      branch: record.branch,
      dir: record.dir,
      gone: false,
      commits: lines(log),
      commitCount: Number(count.trim()) || 0,
      files: files.slice(0, SHOWN),
      fileCount: files.length,
      uncommitted: uncommitted.slice(0, SHOWN),
      uncommittedCount: uncommitted.length,
    }
  }

  async leftover(record: WorktreeRecord, repoDir: string | null): Promise<WorktreeLeftover | null> {
    const cwd = repoDir && existsSync(repoDir) ? repoDir : existsSync(record.root) ? record.root : null
    if (!cwd) return null
    const exists = await this.#git(['rev-parse', '--verify', '-q', `refs/heads/${record.branch}`], cwd)
      .then(() => true)
      .catch(() => false)
    const only = exists
      ? [record.branch, '--not', `--exclude=${record.branch}`, '--branches', ...(cwd === repoDir ? ['HEAD'] : [])]
      : null
    const [count, log, uncommitted] = await Promise.all([
      only ? this.#git(['rev-list', '--count', ...only], cwd).catch(() => '0') : '0',
      only ? this.#git(['log', `-n${SHOWN}`, '--format=%h %s', ...only], cwd).catch(() => '') : '',
      existsSync(record.root) ? this.#uncommitted(record.root).catch(() => []) : [],
    ])
    const commitCount = Number(count.trim()) || 0
    if (!commitCount && !uncommitted.length) return null
    return {
      branch: record.branch,
      dir: record.dir,
      commits: lines(log),
      commitCount,
      uncommitted: uncommitted.slice(0, SHOWN),
      uncommittedCount: uncommitted.length,
    }
  }

  remove(projectId: string, record: Pick<WorktreeRecord, 'branch' | 'root'>, repoDir: string | null) {
    return this.#serial(projectId, () => this.#remove(record, repoDir))
  }

  async #remove(record: Pick<WorktreeRecord, 'branch' | 'root'>, repoDir: string | null) {
    const failures: DeleteFailure[] = []
    const repo = repoDir && existsSync(repoDir) ? repoDir : null
    if (repo) await this.#git(['worktree', 'remove', '--force', '--force', record.root], repo).catch(() => {})
    try {
      await rm(record.root, { recursive: true, force: true, maxRetries: 2 })
    } catch (error) {
      failures.push({ text: copyOf(worktreesCopy).removeFailed(projectDeleteErrorReason(error)), path: record.root })
    }
    if (repo) {
      await this.#git(['worktree', 'prune'], repo).catch(() => {})
      const exists = await this.#git(['rev-parse', '--verify', '-q', `refs/heads/${record.branch}`], repo)
        .then(() => true)
        .catch(() => false)
      if (exists)
        await this.#git(['branch', '-D', record.branch], repo).catch((error: Error) => {
          failures.push({ text: copyOf(worktreesCopy).branchFailed(record.branch, error.message), path: repo })
        })
    }
    await rmdir(dirname(record.root)).catch(() => {})
    return failures
  }

  async list(projectId: string) {
    const entries = await readdir(this.projectDir(projectId), { withFileTypes: true }).catch(() => [])
    return entries
      .filter((entry) => entry.isDirectory())
      .map((entry) => ({ branch: worktreeBranch(entry.name), root: join(this.projectDir(projectId), entry.name) }))
  }

  removeProject(projectId: string, repoDir: string | null) {
    return this.#serial(projectId, async () => {
      const failures: DeleteFailure[] = []
      for (const record of await this.list(projectId)) failures.push(...(await this.#remove(record, repoDir)))
      if (!failures.length) await rm(this.projectDir(projectId), { recursive: true, force: true }).catch(() => {})
      return failures
    })
  }
}

async function countFiles(dir: string, limit: number): Promise<number> {
  let count = 0
  const pending = [dir]
  while (pending.length) {
    const current = pending.pop() as string
    const entries = await readdir(current, { withFileTypes: true }).catch(() => [])
    for (const entry of entries) {
      count += 1
      if (count > limit) return count
      if (entry.isDirectory()) pending.push(join(current, entry.name))
    }
  }
  return count
}

async function linkFile(source: string, target: string) {
  const stat = await lstat(source).catch(() => null)
  if (!stat) return false
  if (stat.isSymbolicLink() || stat.isDirectory()) {
    await symlink(source, target, stat.isDirectory() && isWindows() ? 'junction' : undefined).catch(() => {})
    return true
  }
  try {
    await link(source, target)
    return true
  } catch {}
  if (stat.size <= COPIED_FILE_MAX) {
    await copyFile(source, target).catch(() => {})
    return true
  }
  await symlink(source, target).catch(() => {})
  return true
}

async function hardlinkTree(source: string, target: string) {
  await mkdir(target, { recursive: true })
  for (const entry of await readdir(source, { withFileTypes: true }).catch(() => [])) {
    const from = join(source, entry.name)
    const to = join(target, entry.name)
    if (entry.isDirectory()) await hardlinkTree(from, to)
    else await linkFile(from, to)
  }
}

async function linkTree(source: string, target: string) {
  if ((await countFiles(source, LINKED_TREE_FILES_MAX)) <= LINKED_TREE_FILES_MAX) {
    await hardlinkTree(source, target)
    return
  }
  await mkdir(target, { recursive: true })
  for (const entry of await readdir(source, { withFileTypes: true }).catch(() => []))
    await symlink(
      join(source, entry.name),
      join(target, entry.name),
      entry.isDirectory() && isWindows() ? 'junction' : undefined,
    ).catch(() => {})
}
