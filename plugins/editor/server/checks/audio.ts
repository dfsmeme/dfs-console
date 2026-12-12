import { spawn } from 'node:child_process'
import path from 'node:path'
import { agentCopy } from '@dfs/plugin-server/agent-language'
import { checksText } from '../agent-text/checks.ts'
import type { AudioClip, LoudnessBlock, VolumePoint } from './types.ts'

const say = () => agentCopy(checksText)

export const BLOCK_SECONDS = 0.4
const ABSOLUTE_GATE = -70
const RELATIVE_GATE = 10
const VOLUME_POINTS_LIMIT = 40
const VOICE_HINT =
  /(^|[^a-z])(vo|vox)([^a-z]|$)|voice|narrat|speech|dialog|\u53e3\u64ad|\u914d\u97f3|\u65c1\u767d|\u4eba\u58f0|\u89e3\u8bf4|\u5f55\u97f3/i

export interface RunResult {
  ok: boolean
  stderr: string
}

export function runFfmpeg(args: string[], signal?: AbortSignal): Promise<RunResult> {
  return new Promise((resolve) => {
    const child = spawn('ffmpeg', ['-hide_banner', '-nostdin', ...args], {
      windowsHide: true,
      stdio: ['ignore', 'ignore', 'pipe'],
    })
    let stderr = ''
    const abort = () => child.kill('SIGKILL')
    signal?.addEventListener('abort', abort, { once: true })
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString()
      if (stderr.length > 8 * 1024 * 1024) stderr = stderr.slice(-4 * 1024 * 1024)
    })
    child.on('error', (error) => resolve({ ok: false, stderr: error.message }))
    child.on('close', (code) => {
      signal?.removeEventListener('abort', abort)
      resolve({ ok: code === 0, stderr })
    })
  })
}

const NUMBER = '(-?[\\d.]+|-inf|nan)'
const BLOCK_LINE = new RegExp(`t:\\s*([\\d.]+)\\s.*?M:\\s*${NUMBER}.*?FTPK:((?:\\s*(?:-?[\\d.]+|-inf|nan))+)\\s*dBFS`)

function numberOf(text: string) {
  const value = Number(text)
  return Number.isFinite(value) ? value : Number.NEGATIVE_INFINITY
}

export function parseBlocks(stderr: string, offset: number): LoudnessBlock[] {
  const blocks: LoudnessBlock[] = []
  for (const line of stderr.split('\n')) {
    if (!line.includes('Parsed_ebur128')) continue
    const match = BLOCK_LINE.exec(line)
    if (!match) continue
    const peaks = (match[3] ?? '').trim().split(/\s+/).map(numberOf)
    blocks.push({ t: offset + Number(match[1]), m: numberOf(match[2] ?? ''), peak: Math.max(...peaks) })
  }
  return blocks
}

export function hasAudio(file: string, signal?: AbortSignal): Promise<boolean> {
  return new Promise((resolve) => {
    const child = spawn(
      'ffprobe',
      ['-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=index', '-of', 'csv=p=0', file],
      { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] },
    )
    let out = ''
    const abort = () => child.kill('SIGKILL')
    signal?.addEventListener('abort', abort, { once: true })
    child.stdout.on('data', (chunk: Buffer) => {
      out += chunk.toString()
    })
    child.on('error', () => resolve(false))
    child.on('close', (code) => {
      signal?.removeEventListener('abort', abort)
      resolve(code === 0 && out.trim().length > 0)
    })
  })
}

export function loudnessArguments(files: readonly string[]) {
  const inputs = files.flatMap((file) => ['-i', file])
  const meter = 'ebur128=peak=true:framelog=verbose'
  const filter =
    files.length > 1
      ? `${files.map((_, index) => `[${index}:a:0]aformat=sample_rates=48000:channel_layouts=stereo[c${index}]`).join(';')};${files.map((_, index) => `[c${index}]`).join('')}concat=n=${files.length}:v=0:a=1,${meter}[out]`
      : `[0:a:0]${meter}[out]`
  return ['-v', 'verbose', '-nostats', ...inputs, '-filter_complex', filter, '-map', '[out]', '-f', 'null', '-']
}

export async function loudnessBlocks(
  files: readonly string[],
  offset: number,
  signal?: AbortSignal,
): Promise<{ ok: true; blocks: LoudnessBlock[] } | { ok: false; error: string }> {
  if (!files.length) return { ok: true, blocks: [] }
  const ran = await runFfmpeg(loudnessArguments(files), signal)
  if (!ran.ok) return { ok: false, error: say().k74(ran.stderr.trim().split('\n').at(-1) ?? '') }
  return { ok: true, blocks: parseBlocks(ran.stderr, offset) }
}

export function integratedLoudness(blocks: readonly LoudnessBlock[]): number | null {
  const power = (m: number) => 10 ** ((m + 0.691) / 10)
  const loud = blocks.filter((block) => block.m > ABSOLUTE_GATE)
  if (!loud.length) return null
  const mean = loud.reduce((sum, block) => sum + power(block.m), 0) / loud.length
  const relative = -0.691 + 10 * Math.log10(mean) - RELATIVE_GATE
  const kept = loud.filter((block) => block.m > relative)
  if (!kept.length) return null
  const keptMean = kept.reduce((sum, block) => sum + power(block.m), 0) / kept.length
  return -0.691 + 10 * Math.log10(keptMean)
}

export function truePeak(blocks: readonly LoudnessBlock[]): { value: number; at: number } | null {
  let best: LoudnessBlock | null = null
  for (const block of blocks) if (!best || block.peak > best.peak) best = block
  if (!best || !Number.isFinite(best.peak)) return null
  return { value: best.peak, at: Math.max(0, best.t - 0.1) }
}

export function loudestMoment(blocks: readonly LoudnessBlock[]): { value: number; at: number } | null {
  let best: LoudnessBlock | null = null
  for (const block of blocks) if (!best || block.m > best.m) best = block
  if (!best || !Number.isFinite(best.m)) return null
  return { value: best.m, at: Math.max(0, best.t - BLOCK_SECONDS) }
}

export type VoicePick =
  | { ok: true; voice: AudioClip[]; background: AudioClip[]; how: 'given' | 'name' }
  | { ok: false; reason: string; background: AudioClip[] }

function clipNames(clip: AudioClip) {
  const names = [clip.label, clip.key]
  if (clip.file) names.push(clip.file, path.basename(clip.file), path.basename(clip.file, path.extname(clip.file)))
  return names.map((name) => name.toLowerCase())
}

export function matchesClip(clip: AudioClip, wanted: string) {
  const want = wanted.trim().toLowerCase().replace(/^#/, '')
  if (!want) return false
  return clipNames(clip).some(
    (name) => name === want || name.replace(/^#/, '') === want || name.endsWith(`/${want}`) || name === `#${want}`,
  )
}

export function pickVoice(clips: readonly AudioClip[], given: readonly string[] | null): VoicePick {
  if (given?.length) {
    const voice = clips.filter((clip) => given.some((wanted) => matchesClip(clip, wanted)))
    if (!voice.length)
      return {
        ok: false,
        reason: say().k75(given.join(say().k73), listClips(clips)),
        background: [...clips],
      }
    return { ok: true, voice, background: clips.filter((clip) => !voice.includes(clip)), how: 'given' }
  }
  const voice = clips.filter((clip) => clipNames(clip).some((name) => VOICE_HINT.test(name)))
  if (voice.length) return { ok: true, voice, background: clips.filter((clip) => !voice.includes(clip)), how: 'name' }
  return {
    ok: false,
    reason: clips.length ? say().k72(listClips(clips)) : say().k71,
    background: [...clips],
  }
}

export function listClips(clips: readonly AudioClip[]) {
  const names = [...new Set(clips.map((clip) => clip.label))]
  return names.length ? names.join(say().k70) : say().k69
}

function simplify(points: readonly VolumePoint[]): VolumePoint[] {
  const kept: VolumePoint[] = []
  for (const point of points) {
    const last = kept.at(-1)
    const before = kept.at(-2)
    if (last && before) {
      const slope = (last.v - before.v) / (last.t - before.t || 1)
      const predicted = last.v + slope * (point.t - last.t)
      if (Math.abs(predicted - point.v) < 0.005) {
        kept[kept.length - 1] = point
        continue
      }
    }
    kept.push(point)
  }
  if (kept.length <= VOLUME_POINTS_LIMIT) return kept
  const step = (kept.length - 1) / (VOLUME_POINTS_LIMIT - 1)
  return Array.from({ length: VOLUME_POINTS_LIMIT }, (_, index) => kept[Math.round(index * step)] as VolumePoint)
}

function fixed(value: number) {
  return Number(value.toFixed(4)).toString()
}

export function volumeExpression(points: readonly VolumePoint[], origin: number): string {
  const relative = simplify(points).map((point) => ({ t: point.t - origin, v: point.v }))
  if (relative.length === 1) return fixed(relative[0]?.v ?? 1)
  let expression = fixed(relative.at(-1)?.v ?? 1)
  for (let index = relative.length - 2; index >= 0; index--) {
    const a = relative[index] as VolumePoint
    const b = relative[index + 1] as VolumePoint
    const span = b.t - a.t || 1e-6
    expression = `if(lt(t,${fixed(b.t)}),lerp(${fixed(a.v)},${fixed(b.v)},(t-${fixed(a.t)})/${fixed(span)}),${expression})`
  }
  const first = relative[0] as VolumePoint
  return `if(lt(t,${fixed(first.t)}),${fixed(first.v)},${expression})`
}

function tempoFilters(rate: number) {
  const filters: string[] = []
  let left = rate
  while (left > 2) {
    filters.push('atempo=2')
    left /= 2
  }
  while (left < 0.5) {
    filters.push('atempo=0.5')
    left /= 0.5
  }
  if (Math.abs(left - 1) > 1e-3) filters.push(`atempo=${fixed(left)}`)
  return filters
}

export function stemArguments(clips: readonly AudioClip[], from: number, to: number, output: string): string[] | null {
  const inputs: string[] = []
  const chains: string[] = []
  for (const clip of clips) {
    if (!clip.file) continue
    const start = Math.max(clip.start, from)
    const end = Math.min(clip.end, to)
    if (end - start < 0.01) continue
    const index = chains.length
    const offset = clip.mediaStart + (start - clip.start) * clip.rate
    inputs.push('-ss', fixed(Math.max(0, offset)), '-t', fixed((end - start) * clip.rate), '-i', clip.file)
    const volume =
      typeof clip.volume === 'number'
        ? `volume=${fixed(clip.volume)}`
        : `volume='${volumeExpression(clip.volume, start)}':eval=frame`
    const delay = Math.round((start - from) * 1000)
    chains.push(
      [
        `[${index}:a:0]aformat=sample_rates=48000:channel_layouts=stereo`,
        ...tempoFilters(clip.rate),
        volume,
        `adelay=${delay}:all=1[a${index}]`,
      ].join(','),
    )
  }
  if (!chains.length) return null
  const labels = chains.map((_, index) => `[a${index}]`).join('')
  const mix =
    chains.length > 1 ? `${labels}amix=inputs=${chains.length}:normalize=0:dropout_transition=0,` : `${labels}`
  const length = fixed(to - from)
  const tail = `${mix}${chains.length > 1 ? '' : 'anull,'}apad=whole_dur=${length},atrim=0:${length}[out]`
  return [
    '-v',
    'error',
    ...inputs,
    '-filter_complex',
    [...chains, tail].join(';'),
    '-map',
    '[out]',
    '-ar',
    '48000',
    '-ac',
    '2',
    '-c:a',
    'pcm_s16le',
    '-y',
    output,
  ]
}

export async function buildStem(
  clips: readonly AudioClip[],
  from: number,
  to: number,
  output: string,
  signal?: AbortSignal,
): Promise<{ ok: true; file: string | null } | { ok: false; error: string }> {
  const args = stemArguments(clips, from, to, output)
  if (!args) return { ok: true, file: null }
  const ran = await runFfmpeg(args, signal)
  if (!ran.ok) return { ok: false, error: say().k68(ran.stderr.trim().split('\n').at(-1) ?? '') }
  return { ok: true, file: output }
}

export interface Pause {
  from: number
  to: number
}

export function parseSilences(stderr: string, offset: number, length: number): Pause[] {
  const pauses: Pause[] = []
  let start: number | null = null
  for (const match of stderr.matchAll(/silence_(start|end):\s*(-?[\d.]+)/g)) {
    const value = Number(match[2])
    if (match[1] === 'start') start = Math.max(0, value)
    else if (start !== null) {
      pauses.push({ from: offset + start, to: offset + value })
      start = null
    }
  }
  if (start !== null) pauses.push({ from: offset + start, to: offset + length })
  return pauses
}

export async function findPauses(
  file: string,
  offset: number,
  length: number,
  level: number,
  minSeconds: number,
  signal?: AbortSignal,
): Promise<{ ok: true; pauses: Pause[] } | { ok: false; error: string }> {
  const ran = await runFfmpeg(
    ['-v', 'info', '-nostats', '-i', file, '-af', `silencedetect=n=${level}dB:d=${minSeconds}`, '-f', 'null', '-'],
    signal,
  )
  if (!ran.ok) return { ok: false, error: say().k67(ran.stderr.trim().split('\n').at(-1) ?? '') }
  return { ok: true, pauses: parseSilences(ran.stderr, offset, length) }
}

export interface CutAlignment {
  cut: number
  pause: Pause | null
  frames: number
  side: 'inside' | 'before' | 'after' | 'none'
}

export function alignCut(cut: number, pauses: readonly Pause[], fps: number): CutAlignment {
  let best: CutAlignment = { cut, pause: null, frames: Number.POSITIVE_INFINITY, side: 'none' }
  for (const pause of pauses) {
    if (cut >= pause.from - 1e-6 && cut <= pause.to + 1e-6) return { cut, pause, frames: 0, side: 'inside' }
    const before = pause.from - cut
    const after = cut - pause.to
    const distance = before > 0 ? before : after
    const frames = Math.round(distance * fps)
    if (frames < best.frames) best = { cut, pause, frames, side: before > 0 ? 'before' : 'after' }
  }
  return best
}
