import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { PEAKS_PER_SECOND } from '../shared/api.ts'
import { derivedKey, type JobQueue, runFfmpeg } from './media-jobs.ts'

export const WAVEFORM_SAMPLE_RATE = 16000
const BYTES_PER_SAMPLE = 4

export class PeakAccumulator {
  private peaks: number[] = []
  private current = 0
  private count = 0
  private carry: Buffer = Buffer.alloc(0)
  private readonly samplesPerPeak: number

  constructor(samplesPerPeak: number) {
    this.samplesPerPeak = samplesPerPeak
  }

  push(chunk: Buffer) {
    const data = this.carry.length ? Buffer.concat([this.carry, chunk]) : chunk
    const usable = data.length - (data.length % BYTES_PER_SAMPLE)
    for (let offset = 0; offset < usable; offset += BYTES_PER_SAMPLE) {
      const value = Math.abs(data.readFloatLE(offset))
      if (value > this.current) this.current = value
      this.count += 1
      if (this.count === this.samplesPerPeak) this.flush()
    }
    this.carry = data.subarray(usable)
  }

  finish() {
    if (this.count > 0) this.flush()
    return Float32Array.from(this.peaks)
  }

  private flush() {
    this.peaks.push(Math.min(1, this.current))
    this.current = 0
    this.count = 0
  }
}

export function waveformArgs(src: string) {
  return [
    '-v',
    'error',
    '-nostdin',
    '-i',
    src,
    '-map',
    '0:a:0',
    '-ac',
    '1',
    '-ar',
    String(WAVEFORM_SAMPLE_RATE),
    '-f',
    'f32le',
    '-',
  ]
}

export type PeaksResult = { ok: true; peaks: Float32Array } | { ok: false; error: string }

export type WaveformExtractor = (src: string) => Promise<PeaksResult>

export const extractPeaks: WaveformExtractor = async (src) => {
  const accumulator = new PeakAccumulator(WAVEFORM_SAMPLE_RATE / PEAKS_PER_SECOND)
  const result = await runFfmpeg(waveformArgs(src), (chunk) => accumulator.push(chunk))
  return result.ok ? { ok: true, peaks: accumulator.finish() } : result
}

export interface SourceFile {
  rel: string
  file: string
  size: number
  mtimeMs: number
}

export function waveformCacheFile(cacheDir: string, source: Pick<SourceFile, 'rel' | 'size' | 'mtimeMs'>) {
  const key = derivedKey(['waveform', PEAKS_PER_SECOND, source.rel, source.size, Math.floor(source.mtimeMs)])
  return path.join(cacheDir, 'waveforms', `${key}.f32`)
}

export function peaksToBuffer(peaks: Float32Array) {
  const buffer = Buffer.alloc(peaks.length * BYTES_PER_SAMPLE)
  peaks.forEach((value, index) => {
    buffer.writeFloatLE(value, index * BYTES_PER_SAMPLE)
  })
  return buffer
}

export type DerivedResult = { ok: true; body: Buffer; etag: string } | { ok: false; status: 404 | 500; error: string }

export async function waveformFor(
  cacheDir: string,
  source: SourceFile,
  queue: JobQueue,
  extract: WaveformExtractor = extractPeaks,
): Promise<DerivedResult> {
  const out = waveformCacheFile(cacheDir, source)
  const etag = `"${path.basename(out, '.f32')}"`
  const cached = await readFile(out).catch(() => null)
  if (cached) return { ok: true, body: cached, etag }
  return queue.run(out, async (): Promise<DerivedResult> => {
    const again = await readFile(out).catch(() => null)
    if (again) return { ok: true, body: again, etag }
    const result = await extract(source.file)
    if (!result.ok) return { ok: false, status: 404, error: result.error }
    const body = peaksToBuffer(result.peaks)
    await mkdir(path.dirname(out), { recursive: true })
    const part = `${out}.part`
    await writeFile(part, body)
    await rename(part, out).catch(() => rm(part, { force: true }))
    return { ok: true, body, etag }
  })
}
