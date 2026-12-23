import { spawn } from 'node:child_process'
import { mkdir, open, rm } from 'node:fs/promises'
import path from 'node:path'
import { z } from 'zod'
import { randomId } from './hash.ts'

export const CUT_RATE = 48_000
export const CUT_SEGMENTS_LIMIT = 500
export const CUT_GAP_MAX = 2
export const CUT_FADE_SECONDS = 0.008
const CHANNELS = 2
const FRAME_BYTES = CHANNELS * 2
const CHUNK_FRAMES = 65_536
const ERROR_LIMIT = 2000

export const CutSegment = z.object({
  start: z.number().min(0),
  end: z.number().positive(),
  text: z.string().max(500).default(''),
})
export type CutSegment = z.infer<typeof CutSegment>

export const VoiceCut = z.object({
  from: z.string(),
  segments: z.array(CutSegment.extend({ at: z.number(), until: z.number() })),
})
export type VoiceCut = z.infer<typeof VoiceCut>

export type CutProblem =
  | { kind: 'order'; index: number }
  | { kind: 'past'; index: number }
  | { kind: 'overlap'; index: number; other: number }

export function cutProblem(segments: readonly CutSegment[], duration: number | null): CutProblem | null {
  for (const [index, { start, end }] of segments.entries()) {
    if (!(end > start)) return { kind: 'order', index }
    if (duration !== null && end > duration + 0.05) return { kind: 'past', index }
  }
  const sorted = segments.map((segment, index) => ({ ...segment, index })).sort((a, b) => a.start - b.start)
  for (const [at, segment] of sorted.entries()) {
    const next = sorted[at + 1]
    if (next && next.start < segment.end - 0.001) return { kind: 'overlap', index: segment.index, other: next.index }
  }
  return null
}

function frames(seconds: number) {
  return Math.round(seconds * CUT_RATE)
}

function precise(seconds: number) {
  return Math.round(seconds * 1000) / 1000
}

export function planCut(segments: readonly CutSegment[], gap: number, available = Number.POSITIVE_INFINITY) {
  let at = 0
  const parts = segments.map((segment, index) => {
    const from = Math.min(frames(segment.start), available)
    const length = Math.min(frames(segment.end), available) - from
    const part = { segment, from, length, at }
    at += length + (index < segments.length - 1 ? frames(gap) : 0)
    return part
  })
  return {
    parts,
    frames: at,
    segments: parts.map(({ segment, length, at }) => ({
      ...segment,
      at: precise(at / CUT_RATE),
      until: precise((at + length) / CUT_RATE),
    })),
  }
}

export function wavHeader(total: number) {
  const bytes = total * FRAME_BYTES
  const header = Buffer.alloc(44)
  header.write('RIFF', 0)
  header.writeUInt32LE(36 + bytes, 4)
  header.write('WAVEfmt ', 8)
  header.writeUInt32LE(16, 16)
  header.writeUInt16LE(1, 20)
  header.writeUInt16LE(CHANNELS, 22)
  header.writeUInt32LE(CUT_RATE, 24)
  header.writeUInt32LE(CUT_RATE * FRAME_BYTES, 28)
  header.writeUInt16LE(FRAME_BYTES, 32)
  header.writeUInt16LE(16, 34)
  header.write('data', 36)
  header.writeUInt32LE(bytes, 40)
  return header
}

export function fadeEdges(chunk: Buffer, at: number, length: number) {
  const fade = Math.min(frames(CUT_FADE_SECONDS), Math.floor(length / 2))
  const count = chunk.length / FRAME_BYTES
  for (let frame = 0; frame < count; frame++) {
    const edge = Math.min(at + frame, length - 1 - at - frame)
    if (edge >= fade) continue
    for (let channel = 0; channel < CHANNELS; channel++) {
      const offset = frame * FRAME_BYTES + channel * 2
      chunk.writeInt16LE(Math.round((chunk.readInt16LE(offset) * edge) / fade), offset)
    }
  }
  return chunk
}

function decode(input: string, output: string, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const args = ['-v', 'error', '-nostdin', '-y', '-i', input, '-vn', '-ac', String(CHANNELS)]
    const child = spawn('ffmpeg', [...args, '-ar', String(CUT_RATE), '-f', 's16le', output], {
      windowsHide: true,
      stdio: ['ignore', 'ignore', 'pipe'],
      signal,
    })
    let stderr = ''
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (chunk: string) => {
      stderr = (stderr + chunk).slice(-ERROR_LIMIT)
    })
    child.once('error', reject)
    child.once('close', (code) => (code === 0 ? resolve() : reject(new Error(stderr.trim() || `ffmpeg ${code}`))))
  })
}

export async function cutVoice(
  source: { file: string; id: string },
  segments: readonly CutSegment[],
  options: { gap: number; workDir: string; signal?: AbortSignal },
): Promise<{ file: string; cut: VoiceCut; seconds: number; discard: () => Promise<void> }> {
  const dir = path.join(options.workDir, randomId('cut'))
  const discard = () => rm(dir, { recursive: true, force: true })
  await mkdir(dir, { recursive: true })
  try {
    const raw = path.join(dir, 'source.pcm')
    await decode(source.file, raw, options.signal)
    const input = await open(raw, 'r')
    const file = path.join(dir, 'cut.wav')
    const output = await open(file, 'wx')
    try {
      const available = Math.floor((await input.stat()).size / FRAME_BYTES)
      const plan = planCut(segments, options.gap, available)
      await output.write(wavHeader(plan.frames), 0, 44, 0)
      for (const part of plan.parts) {
        for (let done = 0; done < part.length; ) {
          options.signal?.throwIfAborted()
          const chunk = Buffer.alloc(Math.min(CHUNK_FRAMES, part.length - done) * FRAME_BYTES)
          await input.read(chunk, 0, chunk.length, (part.from + done) * FRAME_BYTES)
          fadeEdges(chunk, done, part.length)
          await output.write(chunk, 0, chunk.length, 44 + (part.at + done) * FRAME_BYTES)
          done += chunk.length / FRAME_BYTES
        }
      }
      await output.truncate(44 + plan.frames * FRAME_BYTES)
      return {
        file,
        cut: { from: source.id, segments: plan.segments },
        seconds: plan.frames / CUT_RATE,
        discard,
      }
    } finally {
      await input.close()
      await output.close()
      await rm(raw, { force: true })
    }
  } catch (error) {
    await discard()
    throw error
  }
}
