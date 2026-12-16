import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { readFile, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { colon, copyOf } from '@dfs/contracts'
import { killChildTree, spawnCommand } from '@dfs/contracts/process'
import { EFFECT_STYLE, type EffectFile } from '../../shared/effects.ts'
import type { Blobs } from '../blobs.ts'
import { benchCopy } from '../copy/effects/bench.ts'

export const HYPERFRAMES_VERSION = '0.10.6'
export const EFFECT_DIR = 'effect'
export const HARNESS_DIR = 'bench'
const TEMPLATE_DIR = fileURLToPath(new URL('../../bench/', import.meta.url))
const HARNESS_FILES = ['bench.js', 'bench.css', 'content.js', 'placeholder.svg']
const GSAP_FILE = createRequire(import.meta.url).resolve('gsap/dist/gsap.min.js')
const SNAPSHOT_TIMEOUT_MS = 30_000
const RUN_TIMEOUT_MS = 240_000
const OUTPUT_LIMIT = 256 * 1024

export const HYPERFRAMES_ENV = {
  HYPERFRAMES_NO_TELEMETRY: '1',
  DO_NOT_TRACK: '1',
  HYPERFRAMES_NO_UPDATE_CHECK: '1',
  HYPERFRAMES_NO_AUTO_INSTALL: '1',
  HYPERFRAMES_RENDER_DETACHED: '1',
}

export function indexHtml(duration: number, hasStyle: boolean) {
  const template = readFileSync(path.join(TEMPLATE_DIR, 'index.html'), 'utf8')
  return template
    .replaceAll('{{duration}}', String(duration))
    .replace(
      '    {{effectStyle}}\n',
      hasStyle ? `    <link rel="stylesheet" href="${EFFECT_DIR}/${EFFECT_STYLE}" />\n` : '',
    )
}

export function harnessFiles(duration: number, files: readonly EffectFile[]): Map<string, Buffer> {
  const wanted = new Map<string, Buffer>()
  wanted.set(
    'index.html',
    Buffer.from(
      indexHtml(
        duration,
        files.some((file) => file.path === EFFECT_STYLE),
      ),
    ),
  )
  wanted.set('package.json', readFileSync(path.join(TEMPLATE_DIR, 'package.json')))
  wanted.set(`${HARNESS_DIR}/gsap.min.js`, readFileSync(GSAP_FILE))
  for (const name of HARNESS_FILES) wanted.set(`${HARNESS_DIR}/${name}`, readFileSync(path.join(TEMPLATE_DIR, name)))
  return wanted
}

function sha(bytes: Buffer) {
  return createHash('sha256').update(bytes).digest('hex')
}

function listDir(dir: string, prefix = ''): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name
    if (entry.isDirectory()) return listDir(path.join(dir, entry.name), rel)
    return [rel]
  })
}

function sameFile(file: string, bytes: Buffer) {
  try {
    return statSync(file).size === bytes.length && sha(readFileSync(file)) === sha(bytes)
  } catch {
    return false
  }
}

export function syncBench(dir: string, blobs: Blobs, duration: number, files: readonly EffectFile[]) {
  const wanted = harnessFiles(duration, files)
  for (const file of files) {
    const bytes = blobs.read(file.hash)
    if (bytes) wanted.set(`${EFFECT_DIR}/${file.path}`, bytes)
  }
  mkdirSync(dir, { recursive: true })
  for (const rel of listDir(dir)) if (!wanted.has(rel)) rmSync(path.join(dir, rel), { force: true })
  for (const [rel, bytes] of wanted) {
    const target = path.join(dir, rel)
    if (sameFile(target, bytes)) continue
    mkdirSync(path.dirname(target), { recursive: true })
    writeFileSync(target, bytes)
  }
  removeEmptyDirs(dir, dir)
}

function removeEmptyDirs(dir: string, root: string) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) removeEmptyDirs(path.join(dir, entry.name), root)
  }
  if (dir !== root && readdirSync(dir).length === 0) rmSync(dir, { recursive: true, force: true })
}

export function hyperframesCommand() {
  return ['npx', '--yes', `hyperframes@${HYPERFRAMES_VERSION}`]
}

interface Ran {
  code: number | null
  stdout: string
  stderr: string
  timedOut: boolean
}

export type Runner = (args: string[], cwd: string, env: NodeJS.ProcessEnv, timeoutMs: number) => Promise<Ran>

export const runHyperframes: Runner = (args, cwd, env, timeoutMs) =>
  new Promise((resolve) => {
    const [file, ...rest] = [...hyperframesCommand(), ...args]
    const child = spawnCommand(file as string, rest, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'], group: true })
    let stdout = ''
    let stderr = ''
    let timedOut = false
    const keep = (current: string, chunk: Buffer) => (current + chunk.toString()).slice(-OUTPUT_LIMIT)
    child.stdout?.on('data', (chunk: Buffer) => {
      stdout = keep(stdout, chunk)
    })
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr = keep(stderr, chunk)
    })
    const timer = setTimeout(() => {
      timedOut = true
      killChildTree(child, 'SIGKILL')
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

function tail(text: string, lines = 6) {
  return text
    .trim()
    .split('\n')
    .filter((line) => line.trim() && !line.includes('hyperframes.studio'))
    .slice(-lines)
    .join('\n')
}

export function snapshotArgs(dir: string, times: readonly number[], output: string) {
  return [
    'snapshot',
    dir,
    '--at',
    times.map((time) => String(Math.max(0, Math.round(time * 1000) / 1000))).join(','),
    '--no-end',
    '--output',
    output,
    '--json',
    '--timeout',
    String(SNAPSHOT_TIMEOUT_MS),
  ]
}

interface SnapshotJson {
  ok?: unknown
  frames?: { path?: unknown; time?: unknown }[]
  error?: unknown
  errors?: unknown
  consoleErrors?: unknown
}

export function parseSnapshot(
  stdout: string,
): { ok: true; files: string[]; notes: string[] } | { ok: false; error: string } {
  const start = stdout.search(/^\{/m)
  let parsed: SnapshotJson | null = null
  try {
    parsed = start < 0 ? null : (JSON.parse(stdout.slice(start)) as SnapshotJson)
  } catch {
    parsed = null
  }
  const files = (parsed?.frames ?? []).map((frame) => frame.path)
  const notes = [parsed?.errors, parsed?.consoleErrors]
    .flatMap((value) => (Array.isArray(value) ? value : []))
    .map((value) => (typeof value === 'string' ? value : JSON.stringify(value)))
  if (parsed?.ok === true && files.length && files.every((file) => typeof file === 'string'))
    return { ok: true, files: files as string[], notes }
  const reason = typeof parsed?.error === 'string' ? parsed.error : null
  return { ok: false, error: reason ? copyOf(benchCopy).shotFailedWith(reason) : copyOf(benchCopy).shotFailed }
}

export interface BenchOptions {
  workDir: string
  run?: Runner
}

export type Stills = { ok: true; pngs: Buffer[]; notes: string[] } | { ok: false; error: string }
export type Rendered = { ok: true; file: string } | { ok: false; error: string }

export class BenchRunner {
  readonly #options: BenchOptions
  readonly #run: Runner
  #queue: Promise<unknown> = Promise.resolve()
  #next = 0
  #pending = 0

  constructor(options: BenchOptions) {
    this.#options = options
    this.#run = options.run ?? runHyperframes
  }

  get busy() {
    return this.#pending > 0
  }

  #serial<T>(task: () => Promise<T>): Promise<T> {
    this.#pending++
    const result = this.#queue.then(task).finally(() => {
      this.#pending--
    })
    this.#queue = result.catch(() => null)
    return result
  }

  #scratch() {
    const dir = path.join(this.#options.workDir, `${process.pid}-${this.#next++}`)
    mkdirSync(path.join(dir, 'tmp'), { recursive: true })
    return dir
  }

  #env(scratch: string): NodeJS.ProcessEnv {
    return { ...process.env, ...HYPERFRAMES_ENV, TMPDIR: path.join(scratch, 'tmp') }
  }

  stills(dir: string, times: readonly number[]): Promise<Stills> {
    return this.#serial(async () => {
      const scratch = this.#scratch()
      try {
        const output = path.join(scratch, 'stills')
        const ran = await this.#run(
          snapshotArgs(dir, times, output),
          dir,
          this.#env(scratch),
          RUN_TIMEOUT_MS + times.length * SNAPSHOT_TIMEOUT_MS,
        )
        if (ran.timedOut) return { ok: false, error: copyOf(benchCopy).shotTimeout }
        const parsed = parseSnapshot(ran.stdout)
        if (!parsed.ok) {
          const detail = tail(ran.stderr)
          return { ok: false, error: detail ? `${parsed.error}\n${detail}` : parsed.error }
        }
        const pngs = await Promise.all(parsed.files.map((file) => readFile(file)))
        return { ok: true, pngs, notes: parsed.notes }
      } catch (error) {
        return { ok: false, error: copyOf(benchCopy).shotFailedWith((error as Error).message) }
      } finally {
        await rm(scratch, { recursive: true, force: true }).catch(() => {})
      }
    })
  }

  render(dir: string, output: string): Promise<Rendered> {
    return this.#serial(async () => {
      const scratch = this.#scratch()
      try {
        const args = ['render', dir, '--output', output, '--format', 'mp4', '--quality', 'standard']
        const ran = await this.#run(args, dir, this.#env(scratch), RUN_TIMEOUT_MS)
        if (ran.timedOut) return { ok: false, error: copyOf(benchCopy).demoTimeout(RUN_TIMEOUT_MS / 1000) }
        if (ran.code !== 0 || !existsSync(output)) {
          const detail = tail(`${ran.stdout}\n${ran.stderr}`)
          return { ok: false, error: copyOf(benchCopy).demoFailed(detail ? `${colon()}\n${detail}` : '') }
        }
        return { ok: true, file: output }
      } catch (error) {
        return { ok: false, error: copyOf(benchCopy).demoFailedWith((error as Error).message) }
      } finally {
        await rm(scratch, { recursive: true, force: true }).catch(() => {})
      }
    })
  }
}

export function sameImages(a: readonly Buffer[], b: readonly Buffer[]) {
  return a.length === b.length && a.every((image, index) => image.equals(b[index] as Buffer))
}
