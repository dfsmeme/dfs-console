import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { JobQueue } from './media-jobs.ts'
import {
  extractPeaks,
  PeakAccumulator,
  type PeaksResult,
  peaksToBuffer,
  type SourceFile,
  waveformCacheFile,
  waveformFor,
} from './waveform.ts'

const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0

function floats(values: number[]) {
  const buffer = Buffer.alloc(values.length * 4)
  values.forEach((value, index) => {
    buffer.writeFloatLE(value, index * 4)
  })
  return buffer
}

describe('峰值', () => {
  it('每 n 个采样取绝对值最大的一个', () => {
    const peaks = new PeakAccumulator(3)
    peaks.push(floats([0.1, -0.5, 0.2, 0.3, 0.1, -0.05, 0.9]))
    expect(Array.from(peaks.finish()).map((value) => Number(value.toFixed(3)))).toEqual([0.5, 0.3, 0.9])
  })

  it('一个采样被切在两块数据之间也能接上', () => {
    const data = floats([0.25, -0.75, 0.5, 0.125])
    const peaks = new PeakAccumulator(2)
    peaks.push(data.subarray(0, 5))
    peaks.push(data.subarray(5, 11))
    peaks.push(data.subarray(11))
    expect(Array.from(peaks.finish())).toEqual([0.75, 0.5])
  })

  it('超过 1 的削到 1', () => {
    const peaks = new PeakAccumulator(1)
    peaks.push(floats([1.7]))
    expect(Array.from(peaks.finish())).toEqual([1])
  })

  it('转成小端 float32', () => {
    const buffer = peaksToBuffer(Float32Array.from([0.5, 0.25]))
    expect([buffer.readFloatLE(0), buffer.readFloatLE(4)]).toEqual([0.5, 0.25])
  })
})

describe('波形缓存', () => {
  const base = { rel: 'intro/voice/voice.wav', size: 100, mtimeMs: 1000.4 }

  it('按路径、大小、修改时间区分', () => {
    const file = waveformCacheFile('/cache', base)
    expect(path.dirname(file)).toBe(path.join('/cache', 'waveforms'))
    expect(waveformCacheFile('/cache', { ...base })).toBe(file)
    expect(waveformCacheFile('/cache', { ...base, size: 101 })).not.toBe(file)
    expect(waveformCacheFile('/cache', { ...base, mtimeMs: 2000 })).not.toBe(file)
    expect(waveformCacheFile('/cache', { ...base, rel: 'other.wav' })).not.toBe(file)
  })

  describe('算一次，之后读缓存', () => {
    let dir: string
    beforeEach(() => {
      dir = mkdtempSync(path.join(tmpdir(), 'waveform-'))
    })
    afterEach(() => rmSync(dir, { recursive: true, force: true }))

    it('同时来的请求只算一次，第二次读缓存文件', async () => {
      let calls = 0
      const extract = async (): Promise<PeaksResult> => {
        calls += 1
        return { ok: true, peaks: Float32Array.from([0.5, 1]) }
      }
      const source: SourceFile = { ...base, file: '/nope.wav' }
      const queue = new JobQueue(1)
      const [a, b] = await Promise.all([
        waveformFor(dir, source, queue, extract),
        waveformFor(dir, source, queue, extract),
      ])
      const again = await waveformFor(dir, source, queue, extract)
      expect(calls).toBe(1)
      expect(a.ok && b.ok && again.ok).toBe(true)
      if (a.ok && again.ok) expect(again.body.equals(a.body)).toBe(true)
      expect(statSync(waveformCacheFile(dir, source)).size).toBe(8)
    })

    it('算不出来时报 404，不写缓存', async () => {
      const source: SourceFile = { ...base, file: '/nope.wav' }
      const result = await waveformFor(dir, source, new JobQueue(), async () => ({ ok: false, error: 'bad' }))
      expect(result).toEqual({ ok: false, status: 404, error: 'bad' })
      expect(() => statSync(waveformCacheFile(dir, source))).toThrow()
    })
  })
})

describe.skipIf(!hasFfmpeg)('ffmpeg 解出来的峰值', { timeout: 30_000 }, () => {
  let dir: string
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'waveform-ff-'))
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  it('前半秒 0.5 振幅的正弦，后半秒静音：每 10 毫秒一个峰值', async () => {
    const file = path.join(dir, 'tone.wav')
    execFileSync('ffmpeg', [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'aevalsrc=if(lt(t\\,0.5)\\,0.5*sin(2*PI*440*t)\\,0):s=48000:d=1',
      '-ac',
      '2',
      file,
    ])
    const result = await extractPeaks(file)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const peaks = Array.from(result.peaks)
    expect(peaks.length).toBeGreaterThanOrEqual(99)
    expect(peaks.length).toBeLessThanOrEqual(101)
    expect(Math.min(...peaks.slice(2, 48))).toBeGreaterThan(0.45)
    expect(Math.max(...peaks.slice(2, 48))).toBeLessThan(0.56)
    expect(Math.max(...peaks.slice(53))).toBeLessThan(0.02)
  })

  it('ffmpeg 的 sine 源（振幅 1/8）', async () => {
    const file = path.join(dir, 'sine.wav')
    execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=1000:duration=0.3', file])
    const result = await extractPeaks(file)
    if (!result.ok) throw new Error(result.error)
    const peaks = Array.from(result.peaks)
    expect(peaks.length).toBe(30)
    for (const peak of peaks.slice(1, -1)) expect(peak).toBeCloseTo(0.125, 1)
  })

  it('没有声音的文件报错', async () => {
    const file = path.join(dir, 'silent.json')
    writeFileSync(file, '{}')
    expect((await extractPeaks(file)).ok).toBe(false)
  })
})
