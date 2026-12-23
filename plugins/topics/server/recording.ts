import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)

export const STILL_LIMIT_SECONDS = 1.5
export const LAST_FRAME_SECONDS = 1.5
export const RECORDING_FPS = 30
export const RECORDING_CRF = 24
export const KEYFRAME_SECONDS = 1
export const FRAMES_LIMIT = 20_000
const RECENT_PICTURES = 4
export const SMALL_CHANGE = 0.01
export const SMALL_CHANGE_BYTES = 400
const MIN_FRAME_SECONDS = 1 / 60

export interface Frame {
  file: string
  at: number
}

export function timeline(frames: readonly Frame[]) {
  let total = 0
  return frames.map((frame, index) => {
    const next = frames[index + 1]
    const seconds = next
      ? Math.max(MIN_FRAME_SECONDS, Math.min(STILL_LIMIT_SECONDS, next.at - frame.at))
      : LAST_FRAME_SECONDS
    const start = total
    total += seconds
    return { ...frame, start, seconds }
  })
}

export function recordedAt(frames: readonly Frame[], at: number) {
  const placed = timeline(frames)
  const frame = placed.findLast((each) => each.at <= at)
  return frame ? frame.start + Math.min(frame.seconds, Math.max(0, at - frame.at)) : 0
}

export function colorFilter(width: number, height: number) {
  return [
    `scale=${width}:${height}:force_original_aspect_ratio=decrease:flags=lanczos+accurate_rnd+full_chroma_int:in_range=full:in_color_matrix=bt601:out_range=limited:out_color_matrix=bt709`,
    'format=yuv420p',
    `pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:white`,
    `fps=${RECORDING_FPS}`,
    'setparams=range=limited:color_primaries=bt709:color_trc=bt709:colorspace=bt709',
  ].join(',')
}

export class Recorder {
  readonly #dir: string
  readonly frames: Frame[] = []
  readonly #recent: string[] = []
  #writing: Promise<unknown> = Promise.resolve()
  #resting = false
  #waiting: string | null = null
  #settledSize = 0

  constructor(dir: string) {
    this.#dir = dir
  }

  rest() {
    this.#resting = true
  }

  wake(at: number) {
    this.#resting = false
    const waiting = this.#waiting
    this.#waiting = null
    if (waiting !== null) this.add(waiting, at)
  }

  add(data: string, at: number) {
    if (this.#resting) {
      this.#waiting = data
      return false
    }
    const picture = createHash('sha1').update(data).digest('base64')
    const [third, second, last] = [this.#recent.at(-3), this.#recent.at(-2), this.#recent.at(-1)]
    const size = data.length * 0.75
    const changed = Math.abs(size - this.#settledSize) > Math.max(this.#settledSize * SMALL_CHANGE, SMALL_CHANGE_BYTES)
    if (changed) this.#settledSize = size
    if (picture === last || (picture === second && last === third)) return false
    this.#recent.push(picture)
    if (this.#recent.length > RECENT_PICTURES) this.#recent.shift()
    if (this.frames.length >= FRAMES_LIMIT) return changed
    const file = path.join(this.#dir, `${String(this.frames.length).padStart(6, '0')}.jpg`)
    this.frames.push({ file, at: Math.max(at, this.frames.at(-1)?.at ?? 0) })
    this.#writing = this.#writing.then(() => writeFile(file, Buffer.from(data, 'base64')))
    this.#writing.catch(() => {})
    return changed
  }

  get seconds() {
    return timeline(this.frames).reduce((total, frame) => total + frame.seconds, 0)
  }

  async written() {
    await this.#writing.catch(() => {})
  }

  async save(output: string, width: number, height: number) {
    await this.#writing
    const list = path.join(this.#dir, 'frames.txt')
    const placed = timeline(this.frames)
    const last = placed.at(-1)
    if (!last) throw new Error('No frames')
    const line = (file: string) => `file '${path.basename(file)}'`
    await writeFile(
      list,
      [
        'ffconcat version 1.0',
        ...placed.flatMap((frame) => [line(frame.file), `duration ${frame.seconds}`]),
        line(last.file),
      ].join('\n'),
    )
    await mkdir(path.dirname(output), { recursive: true })
    await run(
      'ffmpeg',
      [
        ...['-hide_banner', '-loglevel', 'error', '-nostdin', '-y', '-f', 'concat', '-safe', '1', '-i', list],
        ...['-vf', colorFilter(width, height), '-t', String(this.seconds), '-fps_mode', 'cfr'],
        ...['-c:v', 'libx264', '-preset', 'medium', '-crf', String(RECORDING_CRF)],
        ...['-g', String(RECORDING_FPS * KEYFRAME_SECONDS)],
        ...['-movflags', '+faststart', output],
      ],
      { timeout: 10 * 60_000, maxBuffer: 4 * 1024 * 1024 },
    )
  }
}
