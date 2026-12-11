import { execFile, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { setPriority } from 'node:os'

export const MEDIA_JOB_CONCURRENCY = 2
const ERROR_TAIL = 2000

export function derivedKey(parts: readonly (string | number)[]) {
  return createHash('sha256').update(parts.map(String).join('\0')).digest('hex').slice(0, 32)
}

export class JobQueue {
  private running = 0
  private waiting: (() => void)[] = []
  private inflight = new Map<string, Promise<unknown>>()
  private readonly concurrency: number

  constructor(concurrency = MEDIA_JOB_CONCURRENCY) {
    this.concurrency = concurrency
  }

  run<T>(key: string, job: () => Promise<T>): Promise<T> {
    const existing = this.inflight.get(key)
    if (existing) return existing as Promise<T>
    const promise = this.acquire()
      .then(job)
      .finally(() => {
        this.inflight.delete(key)
        this.release()
      })
    this.inflight.set(key, promise)
    return promise
  }

  private acquire() {
    if (this.running < this.concurrency) {
      this.running += 1
      return Promise.resolve()
    }
    return new Promise<void>((resolve) => this.waiting.push(resolve))
  }

  private release() {
    const next = this.waiting.shift()
    if (next) next()
    else this.running -= 1
  }
}

export type FfmpegResult = { ok: true } | { ok: false; error: string }

function lowerPriority(pid: number | undefined) {
  if (!pid) return
  try {
    setPriority(pid, 10)
  } catch {}
}

export function runFfmpeg(args: string[], onStdout?: (chunk: Buffer) => void): Promise<FfmpegResult> {
  return new Promise((resolve) => {
    const child = spawn('ffmpeg', args, { windowsHide: true, stdio: ['ignore', onStdout ? 'pipe' : 'ignore', 'pipe'] })
    lowerPriority(child.pid)
    let stderr = ''
    if (onStdout) child.stdout?.on('data', onStdout)
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr = (stderr + chunk.toString()).slice(-ERROR_TAIL)
    })
    child.on('error', (error) => resolve({ ok: false, error: `${stderr}\n${error.message}`.trim() }))
    child.on('close', (code) =>
      resolve(code === 0 ? { ok: true } : { ok: false, error: stderr.trim() || `ffmpeg ${code}` }),
    )
  })
}

export function probeDuration(file: string): Promise<number | null> {
  const args = ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', file]
  return new Promise((resolve) => {
    execFile('ffprobe', args, { windowsHide: true, timeout: 30_000 }, (error, stdout) => {
      const value = Number(stdout.trim())
      resolve(error || !Number.isFinite(value) || value <= 0 ? null : value)
    })
  })
}
