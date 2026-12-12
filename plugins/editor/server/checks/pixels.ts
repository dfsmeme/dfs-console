import { spawn } from 'node:child_process'
import { agentCopy } from '@dfs/plugin-server/agent-language'
import { checksText } from '../agent-text/checks.ts'
import type { FrameStat } from './types.ts'

const say = () => agentCopy(checksText)

export const ANALYSIS_LONG_SIDE = 256
export const CHANGED_LEVEL = 8
export const STILL_SHARE = 0.001
export const CORNER_SHARE = 0.2
export function cornerNames() {
  return [say().k126, say().k125, say().k124, say().k123] as const
}

export interface AnalysisSize {
  width: number
  height: number
}

export function analysisSize(width: number, height: number): AnalysisSize {
  const scale = ANALYSIS_LONG_SIDE / Math.max(width, height)
  const even = (value: number) => Math.max(2, Math.round((value * scale) / 2) * 2)
  return { width: even(width), height: even(height) }
}

export class FrameAnalyzer {
  readonly #size: AnalysisSize
  readonly #corner: number
  #anchor: Uint8Array | null = null
  #anchorT = 0
  #previous: FrameStat | null = null

  constructor(size: AnalysisSize) {
    this.#size = size
    this.#corner = Math.max(1, Math.round(Math.min(size.width, size.height) * CORNER_SHARE))
  }

  reset() {
    this.#anchor = null
    this.#previous = null
  }

  get previous() {
    return this.#previous
  }

  #cornerMean(pixels: Uint8Array, x0: number, y0: number) {
    const { width } = this.#size
    const side = this.#corner
    let sum = 0
    for (let y = y0; y < y0 + side; y++) {
      const row = y * width
      for (let x = x0; x < x0 + side; x++) sum += pixels[row + x] as number
    }
    return sum / (side * side)
  }

  push(pixels: Uint8Array, t: number): FrameStat {
    const { width, height } = this.#size
    const total = width * height
    let sum = 0
    let changed = 0
    const anchor = this.#anchor
    for (let i = 0; i < total; i++) {
      const value = pixels[i] as number
      sum += value
      if (anchor && Math.abs(value - (anchor[i] as number)) >= CHANGED_LEVEL) changed++
    }
    if (!anchor || changed / total >= STILL_SHARE) {
      this.#anchor = new Uint8Array(pixels)
      this.#anchorT = t
    }
    const side = this.#corner
    const stat: FrameStat = {
      t,
      mean: sum / total,
      corners: [
        this.#cornerMean(pixels, 0, 0),
        this.#cornerMean(pixels, width - side, 0),
        this.#cornerMean(pixels, 0, height - side),
        this.#cornerMean(pixels, width - side, height - side),
      ],
      anchor: this.#anchorT,
    }
    this.#previous = stat
    return stat
  }
}

export function grayFrames(
  video: string,
  size: AnalysisSize,
  onFrame: (pixels: Uint8Array, index: number) => void,
  signal?: AbortSignal,
): Promise<{ ok: true; frames: number } | { ok: false; error: string }> {
  return new Promise((resolve) => {
    const child = spawn(
      'ffmpeg',
      [
        '-v',
        'error',
        '-nostdin',
        '-i',
        video,
        '-map',
        '0:v:0',
        '-vf',
        `scale=${size.width}:${size.height}:flags=area:out_range=full,format=gray`,
        '-f',
        'rawvideo',
        'pipe:1',
      ],
      { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] },
    )
    const frameBytes = size.width * size.height
    let pending: Buffer = Buffer.alloc(0)
    let index = 0
    let stderr = ''
    const abort = () => child.kill('SIGKILL')
    signal?.addEventListener('abort', abort, { once: true })
    child.stdout.on('data', (chunk: Buffer) => {
      pending = pending.length ? Buffer.concat([pending, chunk]) : chunk
      while (pending.length >= frameBytes) {
        onFrame(new Uint8Array(pending.buffer, pending.byteOffset, frameBytes), index++)
        pending = pending.subarray(frameBytes)
      }
    })
    child.stderr.on('data', (chunk: Buffer) => {
      stderr = (stderr + chunk.toString()).slice(-4000)
    })
    child.on('error', (error) => resolve({ ok: false, error: say().k122(error.message) }))
    child.on('close', (code) => {
      signal?.removeEventListener('abort', abort)
      if (code === 0) resolve({ ok: true, frames: index })
      else resolve({ ok: false, error: say().k127(stderr.trim().split('\n').at(-1) ?? say().k121(code)) })
    })
  })
}

export interface DeadStretch {
  from: number
  to: number
}

export function deadStretches(stats: readonly FrameStat[], fps: number, minSeconds: number): DeadStretch[] {
  const stretches: DeadStretch[] = []
  let start: FrameStat | null = null
  let last: FrameStat | null = null
  const flush = () => {
    if (start && last) {
      const to = last.t + 1 / fps
      if (to - start.anchor >= minSeconds - 1e-6) stretches.push({ from: start.anchor, to })
    }
  }
  for (const stat of stats) {
    if (start && last && stat.anchor === start.anchor && stat.t - last.t < 1.5 / fps) {
      last = stat
      continue
    }
    flush()
    start = stat
    last = stat
  }
  flush()
  return stretches
}

export const FLASH_RETURN_SECONDS = 0.25

export interface Flash {
  t: number
  delta: number
  back: number
}

export function flashes(stats: readonly FrameStat[], fps: number, jump: number): Flash[] {
  const found: Flash[] = []
  const window = Math.max(1, Math.round(fps * FLASH_RETURN_SECONDS))
  for (let i = 1; i < stats.length; i++) {
    const before = stats[i - 1] as FrameStat
    const after = stats[i] as FrameStat
    if (after.t - before.t > 1.5 / fps) continue
    const delta = after.mean - before.mean
    if (Math.abs(delta) < jump) continue
    for (let j = i + 1; j < Math.min(stats.length, i + window + 1); j++) {
      const later = stats[j] as FrameStat
      if (later.t - after.t > (j - i + 0.5) / fps) break
      if (Math.abs(later.mean - before.mean) < jump / 2) {
        found.push({ t: after.t, delta, back: later.t - after.t })
        i = j
        break
      }
    }
  }
  return found
}
