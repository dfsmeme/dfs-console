import { spawn } from 'node:child_process'
import { devNull } from 'node:os'
import { copyOf } from '@dfs/contracts'
import { gitCopy } from '../copy/checkpoints/git.ts'

type Env = Record<string, string | undefined>

export const GIT_IDENTITY = { name: 'dfs-console', email: 'dfs-console@localhost' }

export class GitError extends Error {
  readonly exitCode: number | null
  readonly stderr: string

  constructor(args: string[], exitCode: number | null, stderr: string) {
    super(
      copyOf(gitCopy).failed(
        args[0] ?? '',
        exitCode ?? copyOf(gitCopy).terminated,
        stderr.trim().split('\n').slice(-3).join(' '),
      ),
    )
    this.exitCode = exitCode
    this.stderr = stderr
  }
}

export function gitEnvironment(base: Env = process.env): Env {
  const env: Env = {}
  for (const [key, value] of Object.entries(base)) {
    if (value === undefined || key.startsWith('GIT_') || key.startsWith('DFS_')) continue
    env[key] = value
  }
  return {
    ...env,
    LC_ALL: 'C',
    GIT_CONFIG_GLOBAL: devNull,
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
  options: { cwd: string; env: Env; input?: string | Buffer; okCodes?: (code: number) => boolean },
): Promise<GitResult> {
  return new Promise((resolve, reject) => {
    const child = spawn('git', args, {
      cwd: options.cwd,
      env: options.env,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    })
    const out: Buffer[] = []
    const err: Buffer[] = []
    child.stdout.on('data', (chunk: Buffer) => out.push(chunk))
    child.stderr.on('data', (chunk: Buffer) => err.push(chunk))
    child.stdin.on('error', () => {})
    child.on('error', reject)
    child.on('close', (code) => {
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
