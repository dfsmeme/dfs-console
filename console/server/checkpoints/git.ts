import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { copyOf } from '@dfs/contracts'
import { gitCopy } from '../copy/checkpoints/git.ts'

type Env = Record<string, string | undefined>

export const GIT_IDENTITY = { name: 'dfs-console', email: 'dfs-console@localhost' }

const VALUED_OPTIONS = new Set(['--git-dir', '--work-tree', '-c', '-C', '--namespace'])

export function gitSubcommand(args: readonly string[]) {
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] as string
    if (VALUED_OPTIONS.has(arg)) i++
    else if (!arg.startsWith('-')) return arg
  }
  return args[0] ?? ''
}

export function stderrSummary(stderr: string) {
  const lines = stderr
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
  const marked = lines.filter((line) => /^(fatal|error):/.test(line))
  return (marked.length ? marked : lines.slice(-3)).join(' ')
}

export class GitError extends Error {
  readonly exitCode: number | null
  readonly stderr: string

  constructor(args: string[], exitCode: number | null, stderr: string) {
    super(copyOf(gitCopy).failed(gitSubcommand(args), exitCode ?? copyOf(gitCopy).terminated, stderrSummary(stderr)))
    this.exitCode = exitCode
    this.stderr = stderr
  }
}

export class GitSpawnError extends Error {
  readonly reason: 'no-git' | 'no-directory'
  readonly directory: string

  constructor(reason: 'no-git' | 'no-directory', directory: string) {
    super(reason === 'no-git' ? copyOf(gitCopy).noGit : copyOf(gitCopy).noDirectory(directory))
    this.reason = reason
    this.directory = directory
  }
}

export function gitEnvironment(globalConfig: string, base: Env = process.env): Env {
  const env: Env = {}
  for (const [key, value] of Object.entries(base)) {
    if (value === undefined || key.startsWith('GIT_') || key.startsWith('DFS_')) continue
    env[key] = value
  }
  return {
    ...env,
    LC_ALL: 'C',
    GIT_CONFIG_GLOBAL: globalConfig,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_TERMINAL_PROMPT: '0',
    GIT_OPTIONAL_LOCKS: '0',
    GIT_LITERAL_PATHSPECS: '1',
    GIT_AUTHOR_NAME: GIT_IDENTITY.name,
    GIT_AUTHOR_EMAIL: GIT_IDENTITY.email,
    GIT_COMMITTER_NAME: GIT_IDENTITY.name,
    GIT_COMMITTER_EMAIL: GIT_IDENTITY.email,
  }
}

export interface GitResult {
  stdout: Buffer
  exitCode: number
}

export function runGit(
  args: string[],
  options: {
    cwd: string
    env: Env
    input?: string | Buffer
    okCodes?: (code: number) => boolean
    signal?: AbortSignal
  },
): Promise<GitResult> {
  return new Promise((resolve, reject) => {
    if (options.signal?.aborted) return reject(options.signal.reason)
    if (!existsSync(options.cwd)) return reject(new GitSpawnError('no-directory', options.cwd))
    const child = spawn('git', args, {
      cwd: options.cwd,
      env: options.env,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    })
    const out: Buffer[] = []
    const err: Buffer[] = []
    let aborted = false
    const abort = () => {
      aborted = true
      child.kill()
    }
    options.signal?.addEventListener('abort', abort, { once: true })
    child.stdout.on('data', (chunk: Buffer) => out.push(chunk))
    child.stderr.on('data', (chunk: Buffer) => err.push(chunk))
    child.stdin.on('error', () => {})
    child.on('error', (error: NodeJS.ErrnoException) => {
      options.signal?.removeEventListener('abort', abort)
      if (error.code !== 'ENOENT') return reject(error)
      reject(new GitSpawnError(existsSync(options.cwd) ? 'no-git' : 'no-directory', options.cwd))
    })
    child.on('close', (code) => {
      options.signal?.removeEventListener('abort', abort)
      if (aborted) return reject(options.signal?.reason)
      const exitCode = code ?? -1
      const ok = options.okCodes ? options.okCodes(exitCode) : exitCode === 0
      if (!ok) return reject(new GitError(args, code, Buffer.concat(err).toString('utf8')))
      resolve({ stdout: Buffer.concat(out), exitCode })
    })
    child.stdin.end(options.input ?? '')
  })
}

export function splitNul(buffer: Buffer) {
  const text = buffer.toString('utf8')
  const parts = text.split('\0')
  if (parts.at(-1) === '') parts.pop()
  return parts
}
