import { spawn } from 'node:child_process'
import { mkdir, readFile, rm } from 'node:fs/promises'
import path from 'node:path'
import { copyOf } from '@dfs/contracts'
import { hyperframesStillsCopy } from './copy/hyperframes-stills.ts'
import { hyperframesCommand } from './renders/engine.ts'
import { HYPERFRAMES_ENV } from './renders/engine-args.ts'

export type FrameStill = { ok: true; png: Uint8Array } | { ok: false; error: string }

const TIMEOUT_MS = 90_000
const SEEK_TIMEOUT_MS = 30_000
const OUTPUT_LIMIT = 64 * 1024
const KEEP = 8

interface Snapshot {
  ok?: unknown
  frames?: { path?: unknown }[]
  error?: unknown
}

export function snapshotArgs(engineDir: string, seconds: number | readonly number[], output: string) {
  const times = typeof seconds === 'number' ? [seconds] : seconds
  return [
    'snapshot',
    engineDir,
    '--at',
    times.map((time) => String(Math.max(0, Math.round(time * 1000) / 1000))).join(','),
    '--no-end',
    '--output',
    output,
    '--json',
    '--timeout',
    String(SEEK_TIMEOUT_MS),
  ]
}

export function parseSnapshots(stdout: string): { ok: true; files: string[] } | { ok: false; error: string } {
  const start = stdout.search(/^\{/m)
  let parsed: Snapshot | null = null
  try {
    parsed = start < 0 ? null : (JSON.parse(stdout.slice(start)) as Snapshot)
  } catch {
    parsed = null
  }
  const files = (parsed?.frames ?? []).map((frame) => frame.path)
  if (parsed?.ok === true && files.length && files.every((file) => typeof file === 'string'))
    return { ok: true, files: files as string[] }
  const reason = typeof parsed?.error === 'string' ? parsed.error : null
  return {
    ok: false,
    error: reason ? copyOf(hyperframesStillsCopy).failedWhy(reason) : copyOf(hyperframesStillsCopy).failed,
  }
}

export function parseSnapshot(stdout: string): { ok: true; file: string } | { ok: false; error: string } {
  const parsed = parseSnapshots(stdout)
  return parsed.ok ? { ok: true, file: parsed.files[0] as string } : parsed
}

function tail(text: string) {
  const lines = text.trim().split('\n').filter(Boolean)
  return lines.slice(-3).join('\n')
}

function run(command: string[], cwd: string, env: NodeJS.ProcessEnv, timeoutMs = TIMEOUT_MS) {
  return new Promise<{ code: number | null; stdout: string; stderr: string; timedOut: boolean }>((resolve) => {
    const [file, ...args] = command
    const child = spawn(file as string, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'], detached: true })
    let stdout = ''
    let stderr = ''
    let timedOut = false
    const keep = (current: string, chunk: Buffer) => (current + chunk.toString()).slice(-OUTPUT_LIMIT)
    child.stdout.on('data', (chunk: Buffer) => {
      stdout = keep(stdout, chunk)
    })
    child.stderr.on('data', (chunk: Buffer) => {
      stderr = keep(stderr, chunk)
    })
    const timer = setTimeout(() => {
      timedOut = true
      try {
        if (child.pid) process.kill(-child.pid, 'SIGKILL')
      } catch {}
    }, timeoutMs)
    const done = (code: number | null) => {
      clearTimeout(timer)
      resolve({ code, stdout, stderr, timedOut })
    }
    child.on('error', (error) => {
      stderr += error.message
      done(null)
    })
    child.on('close', done)
  })
}

export class FrameStills {
  readonly #cacheDir: string
  #queue: Promise<unknown> = Promise.resolve()
  #next = 0
  readonly #recent = new Map<string, Promise<FrameStill>>()

  constructor(cacheDir: string) {
    this.#cacheDir = cacheDir
  }

  still(engineDir: string, seconds: number, version: string): Promise<FrameStill> {
    const key = JSON.stringify([engineDir, seconds, version])
    const known = this.#recent.get(key)
    if (known) return known
    const result = this.#queue.then(() => this.#capture(engineDir, seconds))
    this.#queue = result.catch(() => null)
    this.#recent.set(key, result)
    void result.then((still) => {
      if (!still.ok) this.#recent.delete(key)
    })
    while (this.#recent.size > KEEP) this.#recent.delete(this.#recent.keys().next().value as string)
    return result
  }

  async #capture(engineDir: string, seconds: number): Promise<FrameStill> {
    const command = hyperframesCommand(engineDir)
    if (!command.ok) return { ok: false, error: command.message }
    const output = path.join(this.#cacheDir, 'hf-stills', String(this.#next++))
    const tmp = path.join(this.#cacheDir, 'hf-stills', 'tmp')
    await rm(output, { recursive: true, force: true })
    await mkdir(tmp, { recursive: true })
    try {
      const env = { ...process.env, ...HYPERFRAMES_ENV, TMPDIR: tmp }
      const ran = await run([...command.command, ...snapshotArgs(engineDir, seconds, output)], engineDir, env)
      if (ran.timedOut) return { ok: false, error: copyOf(hyperframesStillsCopy).timeout(TIMEOUT_MS / 1000) }
      const parsed = parseSnapshot(ran.stdout)
      if (!parsed.ok) {
        const detail = tail(ran.stderr)
        return { ok: false, error: detail ? `${parsed.error}\n${detail}` : parsed.error }
      }
      return { ok: true, png: new Uint8Array(await readFile(parsed.file)) }
    } catch (error) {
      return { ok: false, error: copyOf(hyperframesStillsCopy).failedWhy((error as Error).message) }
    } finally {
      await rm(output, { recursive: true, force: true }).catch(() => {})
    }
  }
}

export async function hyperframesStills(
  engineDir: string,
  seconds: readonly number[],
  workDir: string,
): Promise<{ ok: true; pngs: Uint8Array[] } | { ok: false; error: string }> {
  const command = hyperframesCommand(engineDir)
  if (!command.ok) return { ok: false, error: command.message }
  const output = path.join(workDir, 'stills')
  const tmp = path.join(workDir, 'tmp')
  await rm(output, { recursive: true, force: true })
  await mkdir(tmp, { recursive: true })
  const timeoutMs = TIMEOUT_MS + seconds.length * SEEK_TIMEOUT_MS
  try {
    const env = { ...process.env, ...HYPERFRAMES_ENV, TMPDIR: tmp }
    const ran = await run([...command.command, ...snapshotArgs(engineDir, seconds, output)], engineDir, env, timeoutMs)
    if (ran.timedOut) return { ok: false, error: copyOf(hyperframesStillsCopy).timeout(Math.round(timeoutMs / 1000)) }
    const parsed = parseSnapshots(ran.stdout)
    if (!parsed.ok) {
      const detail = tail(ran.stderr)
      return { ok: false, error: detail ? `${parsed.error}\n${detail}` : parsed.error }
    }
    if (parsed.files.length !== seconds.length)
      return { ok: false, error: copyOf(hyperframesStillsCopy).short(seconds.length, parsed.files.length) }
    return { ok: true, pngs: await Promise.all(parsed.files.map(async (file) => new Uint8Array(await readFile(file)))) }
  } catch (error) {
    return { ok: false, error: copyOf(hyperframesStillsCopy).failedWhy((error as Error).message) }
  } finally {
    await rm(output, { recursive: true, force: true }).catch(() => {})
  }
}
