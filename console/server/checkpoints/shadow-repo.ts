import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { TurnFile, TurnFileStatus } from '../../shared/api.ts'
import { gitEnvironment, runGit, splitNul } from './git.ts'

export const EXCLUDED_PATTERNS = [
  'node_modules/',
  '.cache/',
  'out/',
  'resources/',
  '*.mp4',
  '*.MP4',
  '*.mov',
  '*.MOV',
  '*.mkv',
  '*.MKV',
  '*.webm',
  '*.WEBM',
  '*.wav',
  '*.WAV',
  '*.mp3',
  '*.MP3',
]

export const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904'

export interface TreeEntry {
  mode: string
  oid: string
}

export type Listing = Map<string, TreeEntry>

const PATCH_LIMIT = 200_000
const LISTING_CACHE = 16

const STATUS_CODES: Record<string, TurnFileStatus> = {
  A: 'added',
  D: 'deleted',
  M: 'modified',
  T: 'modified',
  R: 'renamed',
  C: 'added',
}

export async function dropRefs(gitDir: string, prefix: string, globalConfig: string) {
  if (!existsSync(join(gitDir, 'HEAD'))) return []
  const env = gitEnvironment(globalConfig)
  const listed = await runGit(['--git-dir', gitDir, 'for-each-ref', '--format=%(refname)', prefix], {
    cwd: gitDir,
    env,
  })
  const refs = listed.stdout.toString('utf8').split('\n').filter(Boolean)
  if (!refs.length) return []
  await runGit(['--git-dir', gitDir, 'update-ref', '--stdin'], {
    cwd: gitDir,
    env,
    input: refs.map((ref) => `delete ${ref}\n`).join(''),
  })
  return refs
}

export function sameEntry(a: TreeEntry | null | undefined, b: TreeEntry | null | undefined) {
  if (!a || !b) return !a && !b
  return a.mode === b.mode && a.oid === b.oid
}

export class GitQueue {
  #tail: Promise<unknown> = Promise.resolve()

  run<T>(work: () => Promise<T>): Promise<T> {
    const next = this.#tail.then(work, work)
    this.#tail = next.catch(() => {})
    return next
  }
}

export function worktreeIndex(gitDir: string, worktree: string) {
  return join(gitDir, `index-${worktree}`)
}

export interface ShadowRepoOptions {
  globalConfig: string
  worktree?: string | null
  queue?: GitQueue
}

export class ShadowRepo {
  readonly gitDir: string
  readonly workTree: string
  readonly #env: ReturnType<typeof gitEnvironment>
  readonly #indexFile: string
  readonly #listings = new Map<string, Listing>()
  readonly #queue: GitQueue
  #ready = false

  constructor(gitDir: string, workTree: string, options: ShadowRepoOptions) {
    this.gitDir = gitDir
    this.workTree = workTree
    this.#queue = options.queue ?? new GitQueue()
    const env = gitEnvironment(options.globalConfig)
    this.#indexFile = options.worktree ? worktreeIndex(gitDir, options.worktree) : join(gitDir, 'index')
    this.#env = options.worktree ? { ...env, GIT_INDEX_FILE: this.#indexFile } : env
  }

  exclusive<T>(run: () => Promise<T>): Promise<T> {
    return this.#queue.run(run)
  }

  #git(
    args: string[],
    options: { input?: string | Buffer; okCodes?: (code: number) => boolean; signal?: AbortSignal } = {},
  ) {
    return runGit(['--git-dir', this.gitDir, '--work-tree', this.workTree, '-c', 'core.quotePath=false', ...args], {
      cwd: this.workTree,
      env: this.#env,
      ...options,
    })
  }

  async #text(args: string[], input?: string | Buffer) {
    return (await this.#git(args, { input })).stdout.toString('utf8').trim()
  }

  async ensure(signal?: AbortSignal) {
    if (this.#ready) return
    if (!existsSync(join(this.gitDir, 'HEAD'))) {
      mkdirSync(this.gitDir, { recursive: true })
      await runGit(['--git-dir', this.gitDir, 'init', '--quiet', '--template='], {
        cwd: this.gitDir,
        env: this.#env,
        signal,
      })
    }
    mkdirSync(join(this.gitDir, 'info'), { recursive: true })
    writeFileSync(join(this.gitDir, 'info', 'exclude'), `${EXCLUDED_PATTERNS.join('\n')}\n`)
    await runGit(['--git-dir', this.gitDir, 'config', 'core.autocrlf', 'false'], {
      cwd: this.gitDir,
      env: this.#env,
      signal,
    })
    this.#ready = true
  }

  #dropStaleLock() {
    try {
      rmSync(`${this.#indexFile}.lock`, { force: true })
    } catch {}
  }

  async snapshot(signal?: AbortSignal) {
    await this.ensure(signal)
    this.#dropStaleLock()
    await this.#git(['-c', 'advice.addEmbeddedRepo=false', 'add', '--all', '--', '.'], { signal })
    const ignored = (await this.#git(['ls-files', '-z', '--cached', '--ignored', '--exclude-standard'], { signal }))
      .stdout
    if (ignored.length) {
      await this.#git(['update-index', '--force-remove', '-z', '--stdin'], { input: ignored, signal })
    }
    return (await this.#git(['write-tree'], { signal })).stdout.toString('utf8').trim()
  }

  commit(tree: string, parent: string | null, message: string) {
    return this.#text(['commit-tree', tree, ...(parent ? ['-p', parent] : []), '-m', message])
  }

  treeOf(commit: string) {
    return this.#text(['rev-parse', `${commit}^{tree}`])
  }

  async updateRef(ref: string, commit: string) {
    await this.#git(['update-ref', ref, commit])
  }

  async changedPaths(from: string, to: string) {
    if (from === to) return []
    const out = await this.#git(['diff-tree', '-r', '-z', '--no-renames', '--name-only', from, to])
    return splitNul(out.stdout)
  }

  async fileStats(from: string, to: string): Promise<TurnFile[]> {
    const base = ['diff-tree', '-r', '-z', '-M', '--no-ext-diff']
    const statuses = splitNul((await this.#git([...base, '--name-status', from, to])).stdout)
    const numbers = splitNul((await this.#git([...base, '--numstat', from, to])).stdout)
    const counts = new Map<string, { additions: number | null; deletions: number | null }>()
    for (let i = 0; i < numbers.length; i++) {
      const [added = '-', deleted = '-', inline = ''] = numbers[i].split('\t')
      let path = inline
      if (!inline) {
        i += 2
        path = numbers[i] ?? ''
      }
      counts.set(path, {
        additions: added === '-' ? null : Number(added),
        deletions: deleted === '-' ? null : Number(deleted),
      })
    }
    const files: TurnFile[] = []
    for (let i = 0; i < statuses.length; i++) {
      const code = statuses[i] ?? ''
      const status = STATUS_CODES[code[0] ?? ''] ?? 'modified'
      let previousPath: string | null = null
      let path = statuses[++i] ?? ''
      if (code[0] === 'R' || code[0] === 'C') {
        previousPath = code[0] === 'R' ? path : null
        path = statuses[++i] ?? ''
      }
      const count = counts.get(path) ?? { additions: null, deletions: null }
      files.push({ path, previousPath, status, ...count })
    }
    return files.sort((a, b) => a.path.localeCompare(b.path))
  }

  async patch(from: string, to: string, paths: string[]) {
    const out = await this.#git([
      'diff',
      '-M',
      '--no-color',
      '--no-ext-diff',
      '--no-textconv',
      from,
      to,
      '--',
      ...paths,
    ])
    const text = out.stdout.toString('utf8')
    const truncated = text.length > PATCH_LIMIT
    return { patch: truncated ? text.slice(0, PATCH_LIMIT) : text, truncated }
  }

  async listing(treeish: string): Promise<Listing> {
    const cached = this.#listings.get(treeish)
    if (cached) return cached
    const out = await this.#git(['ls-tree', '-r', '-z', '--full-tree', treeish])
    const listing: Listing = new Map()
    for (const line of splitNul(out.stdout)) {
      const tab = line.indexOf('\t')
      const [mode = '', , oid = ''] = line.slice(0, tab).split(' ')
      listing.set(line.slice(tab + 1), { mode, oid })
    }
    if (/^[0-9a-f]{40,64}$/.test(treeish)) {
      this.#listings.set(treeish, listing)
      if (this.#listings.size > LISTING_CACHE) this.#listings.delete(this.#listings.keys().next().value as string)
    }
    return listing
  }

  async hasDirectory(treeish: string, dir: string) {
    const out = await this.#git(['ls-tree', '-d', '-z', treeish, '--', dir])
    return out.stdout.length > 0
  }

  async readBlob(oid: string) {
    return (await this.#git(['cat-file', 'blob', oid])).stdout
  }

  async mergeBlobs(ours: string, base: string, theirs: string) {
    const result = await this.#git(
      ['merge-file', '--object-id', '-L', 'current', '-L', 'after', '-L', 'before', ours, base, theirs],
      { okCodes: (code) => code >= 0 && code < 128 },
    )
    return { oid: result.stdout.toString('utf8').trim(), conflicts: result.exitCode }
  }

  async gc() {
    await runGit(['--git-dir', this.gitDir, '-c', 'gc.autoDetach=false', 'gc', '--auto', '--quiet'], {
      cwd: this.gitDir,
      env: this.#env,
    })
  }
}
