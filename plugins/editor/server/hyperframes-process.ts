import { closeSync, openSync } from 'node:fs'
import { type CommandOptions, killChildTree, spawnCommand } from '@dfs/contracts/process'
import { HYPERFRAMES_ENV } from './renders/engine-args.ts'

const OUTPUT_LIMIT = 64 * 1024
const SOCKET_PATH_BYTES = 107
const SOCKET_SUFFIX = '/org.chromium.Chromium.XXXXXX/SingletonSocket'

export function spawnWithChromeTemp(file: string, args: string[], tempDir: string, options: CommandOptions) {
  const start = (TMPDIR: string) =>
    spawnCommand(file, args, { ...options, env: { ...(options.env ?? process.env), TMPDIR } })
  if (process.platform !== 'linux' || Buffer.byteLength(tempDir + SOCKET_SUFFIX) <= SOCKET_PATH_BYTES)
    return start(tempDir)
  const fd = openSync(tempDir, 'r')
  try {
    const child = start(`/proc/${process.pid}/fd/${fd}`)
    child.once('close', () => closeSync(fd))
    return child
  } catch (error) {
    closeSync(fd)
    throw error
  }
}

interface CommandResult {
  code: number | null
  stdout: string
  stderr: string
  timedOut: boolean
  aborted: boolean
}

export function runHyperframes(
  command: string[],
  options: { cwd: string; tempDir: string; timeoutMs: number; signal?: AbortSignal },
) {
  return new Promise<CommandResult>((resolve) => {
    const [file, ...args] = command
    const child = spawnWithChromeTemp(file as string, args, options.tempDir, {
      cwd: options.cwd,
      env: { ...process.env, ...HYPERFRAMES_ENV },
      stdio: ['ignore', 'pipe', 'pipe'],
      group: true,
    })
    let stdout = ''
    let stderr = ''
    let timedOut = false
    let aborted = false
    const keep = (current: string, chunk: Buffer) => (current + chunk.toString()).slice(-OUTPUT_LIMIT)
    child.stdout?.on('data', (chunk: Buffer) => {
      stdout = keep(stdout, chunk)
    })
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr = keep(stderr, chunk)
    })
    const kill = () => {
      killChildTree(child, 'SIGKILL')
    }
    const timer = setTimeout(() => {
      timedOut = true
      kill()
    }, options.timeoutMs)
    const abort = () => {
      aborted = true
      kill()
    }
    options.signal?.addEventListener('abort', abort, { once: true })
    const done = (code: number | null) => {
      clearTimeout(timer)
      options.signal?.removeEventListener('abort', abort)
      resolve({ code, stdout, stderr, timedOut, aborted })
    }
    child.once('error', (error) => {
      stderr += error.message
    })
    child.once('exit', (code) => {
      if (code !== 0) kill()
    })
    child.once('close', done)
  })
}

export function lastLines(text: string) {
  return text.trim().split('\n').filter(Boolean).slice(-3).join('\n')
}
