import type { RenderQuality, RenderSettings } from '../../shared/renders.ts'
import type { ProgressUpdate } from './job.ts'

export const QUALITY_ENCODING: Record<RenderQuality, { crf: number; x264Preset: string }> = {
  draft: { crf: 28, x264Preset: 'ultrafast' },
  standard: { crf: 18, x264Preset: 'medium' },
  high: { crf: 15, x264Preset: 'fast' },
}

export const LOUDNESS_TRUE_PEAK = -1.5
export const LOUDNESS_RANGE = 11
export const LOUDNESS_AUDIO_BITRATE = '320k'
export const HF_PROGRESS_PREFIX = '@hf-progress '
export const HF_PROGRESS_BAR = /^\s*[█░]{5,}\s+\d+%/
export const HYPERFRAMES_ENV = {
  HYPERFRAMES_NO_TELEMETRY: '1',
  DO_NOT_TRACK: '1',
  HYPERFRAMES_NO_UPDATE_CHECK: '1',
  HYPERFRAMES_NO_AUTO_INSTALL: '1',
  HYPERFRAMES_RENDER_DETACHED: '1',
}

export function hyperframesArgs(engineDir: string, output: string, settings: RenderSettings, preset: string | null) {
  const args = ['render', engineDir, '--output', output, '--format', 'mp4']
  if (settings.fps !== null) args.push('--fps', String(settings.fps))
  if (settings.quality !== null) args.push('--quality', settings.quality)
  if (preset) args.push('--resolution', preset)
  return args
}

export function remotionScale(width: number, height: number, resolution: number | null) {
  if (resolution === null) return { scale: 1, width, height }
  const scale = resolution / Math.min(width, height)
  return { scale, width: width * scale, height: height * scale }
}

export function remotionEncoding(settings: RenderSettings) {
  return settings.quality === null ? {} : QUALITY_ENCODING[settings.quality]
}

const PREPARE_CODES = new Set(['compile', 'extract_video', 'start_browsers', 'pipeline'])

export function hyperframesUpdate(line: string, capturing: boolean): ProgressUpdate | null {
  if (!line.startsWith(HF_PROGRESS_PREFIX)) return null
  let raw: unknown
  try {
    raw = JSON.parse(line.slice(HF_PROGRESS_PREFIX.length))
  } catch {
    return null
  }
  if (typeof raw !== 'object' || raw === null) return null
  const { code, done, total } = raw as { code?: unknown; done?: unknown; total?: unknown }
  const count = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null)
  if (code === 'capture' || code === 'encode') {
    const frames = count(done)
    const all = count(total)
    if (code === 'encode' && capturing) return { stage: 'video' }
    return { stage: 'video', frames, total: all }
  }
  if (code === 'assemble') return { stage: 'audio' }
  if (code === 'process_audio') return { stage: capturing ? 'audio' : 'prepare' }
  if (typeof code === 'string' && (PREPARE_CODES.has(code) || !capturing)) return { stage: 'prepare' }
  return null
}

export function loudnormFilter(target: number, measured?: LoudnormMeasure) {
  const base = `loudnorm=I=${target}:TP=${LOUDNESS_TRUE_PEAK}:LRA=${LOUDNESS_RANGE}`
  if (!measured) return `${base}:print_format=json`
  return [
    base,
    `measured_I=${measured.input_i}`,
    `measured_TP=${measured.input_tp}`,
    `measured_LRA=${measured.input_lra}`,
    `measured_thresh=${measured.input_thresh}`,
    `offset=${measured.target_offset}`,
    'linear=true',
    'print_format=summary',
  ].join(':')
}

export interface LoudnormMeasure {
  input_i: string
  input_tp: string
  input_lra: string
  input_thresh: string
  target_offset: string
}

export function parseLoudnorm(stderr: string): LoudnormMeasure | null {
  const end = stderr.lastIndexOf('}')
  const start = stderr.lastIndexOf('{', end)
  if (start < 0 || end < start) return null
  try {
    const parsed = JSON.parse(stderr.slice(start, end + 1)) as Partial<LoudnormMeasure>
    const keys: (keyof LoudnormMeasure)[] = ['input_i', 'input_tp', 'input_lra', 'input_thresh', 'target_offset']
    if (!keys.every((key) => typeof parsed[key] === 'string')) return null
    return parsed as LoudnormMeasure
  } catch {
    return null
  }
}

export function measuredSilence(measured: LoudnormMeasure) {
  return !Number.isFinite(Number(measured.input_i))
}

export function loudnessPasses(input: string, output: string, target: number, measured?: LoudnormMeasure) {
  if (!measured)
    return ['-hide_banner', '-nostats', '-i', input, '-map', '0:a:0', '-af', loudnormFilter(target), '-f', 'null', '-']
  return [
    '-hide_banner',
    '-nostats',
    '-y',
    '-i',
    input,
    '-map',
    '0:v?',
    '-map',
    '0:a:0',
    '-c:v',
    'copy',
    '-af',
    loudnormFilter(target, measured),
    '-c:a',
    'aac',
    '-b:a',
    LOUDNESS_AUDIO_BITRATE,
    '-ar',
    '48000',
    '-movflags',
    '+faststart',
    output,
  ]
}
