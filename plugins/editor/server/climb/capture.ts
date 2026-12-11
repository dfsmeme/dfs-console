import { spawn } from 'node:child_process'
import { mkdir, rm } from 'node:fs/promises'
import path from 'node:path'
import {
  type ClimbCapturedFrame,
  type ClimbCaptureRequest,
  type ClimbCaptureResponse,
  copyOf,
  ENGINE_NAMES,
  type EngineProject,
} from '@dfs/contracts'
import type { CheckManager } from '../checks/manager.ts'
import type { RunOutcome } from '../checks/run.ts'
import { defaultThresholds } from '../checks/thresholds.ts'
import { climbCaptureCopy } from '../copy/climb/capture.ts'
import { kindsOf, type PlannedFrame, planFrames } from './plan.ts'

export const FRAME_LONG_SIDE = 960
const JPEG_QUALITY = 4
const KEEP_DONE_MS = 10 * 60 * 1000

export type Stills =
  | { ok: true; images: { data: Uint8Array; mimeType: 'image/jpeg' | 'image/png' }[] }
  | {
      ok: false
      error: string
    }

export interface ClimbCaptureDeps {
  target(): EngineProject | null
  checks: Pick<CheckManager, 'submit' | 'wait'>
  stills(project: EngineProject, root: string, seconds: readonly number[], workDir: string): Promise<Stills>
  release(root: string): Promise<void>
  workDir: string
  now?: () => number
}

interface Job {
  key: string
  progress: string
  result: ClimbCaptureResponse | null
  done: Promise<void>
  finishedAt: number | null
}

function shrink(png: Uint8Array, maxSide: number): Promise<Uint8Array | null> {
  return new Promise((resolve) => {
    const child = spawn(
      'ffmpeg',
      [
        '-v',
        'error',
        '-nostdin',
        '-f',
        'png_pipe',
        '-i',
        'pipe:0',
        '-vf',
        `scale='min(iw,${maxSide})':'min(ih,${maxSide})':force_original_aspect_ratio=decrease`,
        '-frames:v',
        '1',
        '-q:v',
        String(JPEG_QUALITY),
        '-f',
        'mjpeg',
        'pipe:1',
      ],
      { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] },
    )
    const chunks: Buffer[] = []
    child.stdout.on('data', (chunk: Buffer) => chunks.push(chunk))
    child.on('error', () => resolve(null))
    child.on('close', (code) => resolve(code === 0 && chunks.length ? new Uint8Array(Buffer.concat(chunks)) : null))
    child.stdin.on('error', () => {})
    child.stdin.end(png)
  })
}

export async function jpegOf(png: Uint8Array, maxSide = FRAME_LONG_SIDE) {
  const jpeg = await shrink(png, maxSide)
  return jpeg ? { data: jpeg, mimeType: 'image/jpeg' as const } : { data: png, mimeType: 'image/png' as const }
}

function keyOf(request: ClimbCaptureRequest) {
  return JSON.stringify({
    root: path.resolve(request.root),
    scope: [...request.scope].sort(),
    dimensions: [...request.dimensions].sort(),
  })
}

function failedReport(outcome: RunOutcome | null) {
  if (!outcome) return copyOf(climbCaptureCopy).notRun
  return outcome.ok ? outcome.text : copyOf(climbCaptureCopy).failed(outcome.error)
}

export class ClimbCaptures {
  readonly #deps: ClimbCaptureDeps
  readonly #jobs = new Map<string, Job>()
  #next = 0

  constructor(deps: ClimbCaptureDeps) {
    this.#deps = deps
  }

  #now() {
    return this.#deps.now?.() ?? Date.now()
  }

  async request(request: ClimbCaptureRequest): Promise<ClimbCaptureResponse> {
    this.#prune()
    const key = keyOf(request)
    let job = this.#jobs.get(key)
    if (!job) {
      job = this.#start(key, request)
      this.#jobs.set(key, job)
    }
    if (!job.result && request.waitSeconds > 0) {
      let timer: NodeJS.Timeout | undefined
      await Promise.race([
        job.done,
        new Promise<void>((resolve) => {
          timer = setTimeout(resolve, request.waitSeconds * 1000)
        }),
      ])
      clearTimeout(timer)
    }
    if (!job.result) return { done: false, progress: job.progress }
    this.#jobs.delete(key)
    return job.result
  }

  #prune() {
    const now = this.#now()
    for (const [key, job] of this.#jobs)
      if (job.finishedAt !== null && now - job.finishedAt > KEEP_DONE_MS) this.#jobs.delete(key)
  }

  #start(key: string, request: ClimbCaptureRequest): Job {
    const job: Job = {
      key,
      progress: copyOf(climbCaptureCopy).prepare,
      result: null,
      done: Promise.resolve(),
      finishedAt: null,
    }
    job.done = this.#run(job, request)
      .catch((error: Error) => ({
        done: true as const,
        frames: [],
        report: '',
        failed: null,
        problem: error.message,
      }))
      .then((result) => {
        job.result = result
        job.finishedAt = this.#now()
      })
    return job
  }

  async #run(job: Job, request: ClimbCaptureRequest): Promise<ClimbCaptureResponse> {
    const project = this.#deps.target()
    if (!project)
      return { done: true, frames: [], report: '', failed: null, problem: copyOf(climbCaptureCopy).noProject }
    const workDir = path.join(this.#deps.workDir, `climb-${this.#next++}`)
    await mkdir(workDir, { recursive: true })
    try {
      job.progress = copyOf(climbCaptureCopy).checking(ENGINE_NAMES[project.engine], project.dir)
      const { job: check } = await this.#deps.checks.submit({
        engine: project.engine,
        dir: project.dir,
        root: request.root,
        composition: null,
        shots: request.scope.length ? [...request.scope] : null,
        kinds: kindsOf(request.dimensions),
        thresholds: defaultThresholds(),
        voice: null,
      })
      while (check.state !== 'done') {
        job.progress = copyOf(climbCaptureCopy).progress(check.progress)
        await this.#deps.checks.wait(check, 1000)
      }
      const outcome = check.outcome
      const report = failedReport(outcome)
      const failed = outcome?.ok ? outcome.failed : null
      if (!outcome?.ok || !outcome.groups || outcome.duration === undefined)
        return {
          done: true,
          frames: [],
          report,
          failed,
          problem: outcome?.ok ? copyOf(climbCaptureCopy).noSegments : report,
        }
      const planned = planFrames(outcome.groups, outcome.duration)
      if (!planned.length)
        return { done: true, frames: [], report, failed, problem: copyOf(climbCaptureCopy).nothingToGrab }
      job.progress = copyOf(climbCaptureCopy).grabbing(planned.length)
      const stills = await this.#deps.stills(
        project,
        request.root,
        planned.map((frame) => frame.at),
        workDir,
      )
      if (!stills.ok) return { done: true, frames: [], report, failed, problem: stills.error }
      return { done: true, frames: framesOf(planned, stills.images), report, failed, problem: null }
    } finally {
      await this.#deps.release(request.root).catch(() => {})
      await rm(workDir, { recursive: true, force: true }).catch(() => {})
    }
  }
}

function framesOf(planned: readonly PlannedFrame[], images: Extract<Stills, { ok: true }>['images']) {
  return planned.flatMap((frame, index): ClimbCapturedFrame[] => {
    const image = images[index]
    if (!image) return []
    return [
      {
        label: frame.label,
        at: frame.at,
        scope: frame.scope,
        mimeType: image.mimeType,
        data: Buffer.from(image.data).toString('base64'),
      },
    ]
  })
}
