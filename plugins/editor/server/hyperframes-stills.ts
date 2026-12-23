import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import path from 'node:path'
import { copyOf, type Engine } from '@dfs/contracts'
import { hyperframesStillsCopy } from './copy/hyperframes-stills.ts'
import { lastLines, runHyperframes } from './hyperframes-process.ts'
import { hyperframesCommand } from './renders/engine.ts'
import { filmStills } from './web/film.ts'

export type FrameStill = { ok: true; png: Uint8Array } | { ok: false; error: string }

const TIMEOUT_MS = 90_000
const SEEK_TIMEOUT_MS = 30_000
const KEEP = 8

interface Snapshot {
  ok?: unknown
  frames?: { path?: unknown }[]
  error?: unknown
}

export function snapshotArgs(engineDir: string, seconds: readonly number[], output: string) {
  return [
    'snapshot',
    engineDir,
    '--at',
    seconds.map((time) => String(Math.max(0, Math.round(time * 1000) / 1000))).join(','),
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

export class FrameStills {
  readonly #cacheDir: string
  #queue: Promise<unknown> = Promise.resolve()
  readonly #recent = new Map<string, Promise<FrameStill>>()

  constructor(cacheDir: string) {
    this.#cacheDir = cacheDir
  }

  still(engine: Engine, engineDir: string, seconds: number, version: string): Promise<FrameStill> {
    const key = JSON.stringify([engine, engineDir, seconds, version])
    const known = this.#recent.get(key)
    if (known) return known
    const result = this.#queue.then(() => this.#capture(engine, engineDir, seconds))
    this.#queue = result.catch(() => null)
    this.#recent.set(key, result)
    void result.then((still) => {
      if (!still.ok) this.#recent.delete(key)
    })
    while (this.#recent.size > KEEP) this.#recent.delete(this.#recent.keys().next().value as string)
    return result
  }

  async #capture(engine: Engine, engineDir: string, seconds: number): Promise<FrameStill> {
    const workDir = path.join(this.#cacheDir, 'stills')
    const result =
      engine === 'web'
        ? await webStills(engineDir, [seconds], workDir)
        : await hyperframesStills(engineDir, [seconds], workDir, TIMEOUT_MS)
    return result.ok ? { ok: true, png: result.pngs[0] as Uint8Array } : result
  }
}

export async function webStills(
  engineDir: string,
  seconds: readonly number[],
  workDir: string,
): Promise<{ ok: true; pngs: Uint8Array[] } | { ok: false; error: string }> {
  try {
    await mkdir(workDir, { recursive: true })
    const pngs = await filmStills(engineDir, seconds, await mkdtemp(path.join(workDir, 'web-')))
    return { ok: true, pngs }
  } catch (error) {
    return { ok: false, error: (error as Error).message }
  }
}

export async function hyperframesStills(
  engineDir: string,
  seconds: readonly number[],
  workDir: string,
  timeoutMs = TIMEOUT_MS + seconds.length * SEEK_TIMEOUT_MS,
): Promise<{ ok: true; pngs: Uint8Array[] } | { ok: false; error: string }> {
  const command = hyperframesCommand(engineDir)
  if (!command.ok) return { ok: false, error: command.message }
  let tempDir: string | undefined
  try {
    await mkdir(workDir, { recursive: true })
    tempDir = await mkdtemp(path.join(workDir, 'snapshot-'))
    const output = path.join(tempDir, 'stills')
    const ran = await runHyperframes([...command.command, ...snapshotArgs(engineDir, seconds, output)], {
      cwd: engineDir,
      tempDir,
      timeoutMs,
    })
    if (ran.timedOut) return { ok: false, error: copyOf(hyperframesStillsCopy).timeout(Math.round(timeoutMs / 1000)) }
    const parsed = parseSnapshots(ran.stdout)
    if (!parsed.ok || ran.code !== 0) {
      const error = parsed.ok ? copyOf(hyperframesStillsCopy).failed : parsed.error
      const detail = lastLines(ran.stderr)
      return { ok: false, error: detail ? `${error}\n${detail}` : error }
    }
    if (parsed.files.length !== seconds.length)
      return { ok: false, error: copyOf(hyperframesStillsCopy).short(seconds.length, parsed.files.length) }
    return { ok: true, pngs: await Promise.all(parsed.files.map(async (file) => new Uint8Array(await readFile(file)))) }
  } catch (error) {
    return { ok: false, error: copyOf(hyperframesStillsCopy).failedWhy((error as Error).message) }
  } finally {
    if (tempDir) await rm(tempDir, { recursive: true, force: true, maxRetries: 3 }).catch(() => {})
  }
}
