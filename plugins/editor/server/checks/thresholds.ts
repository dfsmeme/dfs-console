import { agentCopy } from '@dfs/plugin-server/agent-language'
import { checksText } from '../agent-text/checks.ts'
import type { CheckKind } from './types.ts'

const say = () => agentCopy(checksText)

export const THRESHOLD_NAMES = [
  'corner_min',
  'brightness_min',
  'brightness_max',
  'layout_tolerance_px',
  'dead_seconds',
  'flash_jump',
  'loudness_min',
  'loudness_max',
  'true_peak_max',
  'voice_over_background_min',
  'voice_over_background_max',
  'pause_min_seconds',
  'pause_level',
  'cut_offset_max_frames',
] as const

export type ThresholdName = (typeof THRESHOLD_NAMES)[number]

export interface ThresholdSpec {
  label: string
  unit: string
  fallback: number | null
  min: number
  max: number
  description: string
}

export function thresholdSpecs(): Record<ThresholdName, ThresholdSpec> {
  return {
    corner_min: {
      label: say().k233,
      unit: '',
      fallback: 8,
      min: 0,
      max: 255,
      description: say().k232,
    },
    brightness_min: {
      label: say().k231,
      unit: '',
      fallback: 20,
      min: 0,
      max: 255,
      description: say().k230,
    },
    brightness_max: {
      label: say().k229,
      unit: '',
      fallback: 235,
      min: 0,
      max: 255,
      description: say().k228,
    },
    layout_tolerance_px: {
      label: say().k227,
      unit: 'px',
      fallback: 2,
      min: 0,
      max: 200,
      description: say().k226,
    },
    dead_seconds: {
      label: say().k225,
      unit: say().k224,
      fallback: 2,
      min: 0.2,
      max: 60,
      description: say().k223,
    },
    flash_jump: {
      label: say().k222,
      unit: '',
      fallback: 40,
      min: 1,
      max: 255,
      description: say().k221,
    },
    loudness_min: {
      label: say().k220,
      unit: 'LUFS',
      fallback: -16,
      min: -70,
      max: 0,
      description: say().k219,
    },
    loudness_max: {
      label: say().k218,
      unit: 'LUFS',
      fallback: -12,
      min: -70,
      max: 0,
      description: say().k217,
    },
    true_peak_max: {
      label: say().k216,
      unit: 'dBTP',
      fallback: -1,
      min: -30,
      max: 6,
      description: say().k215,
    },
    voice_over_background_min: {
      label: say().k214,
      unit: 'dB',
      fallback: 10,
      min: -30,
      max: 60,
      description: say().k213,
    },
    voice_over_background_max: {
      label: say().k212,
      unit: 'dB',
      fallback: null,
      min: -30,
      max: 60,
      description: say().k211,
    },
    pause_min_seconds: {
      label: say().k210,
      unit: say().k209,
      fallback: 0.2,
      min: 0.05,
      max: 5,
      description: say().k208,
    },
    pause_level: {
      label: say().k207,
      unit: 'dBFS',
      fallback: -40,
      min: -90,
      max: -10,
      description: say().k206,
    },
    cut_offset_max_frames: {
      label: say().k205,
      unit: say().k204,
      fallback: 2,
      min: 0,
      max: 60,
      description: say().k203,
    },
  }
}

export const THRESHOLDS_OF: Record<CheckKind, ThresholdName[]> = {
  brightness: ['corner_min', 'brightness_min', 'brightness_max'],
  layout: ['layout_tolerance_px'],
  motion: ['dead_seconds', 'flash_jump'],
  loudness: ['loudness_min', 'loudness_max', 'true_peak_max'],
  voice: ['voice_over_background_min', 'voice_over_background_max'],
  cuts: ['pause_min_seconds', 'pause_level', 'cut_offset_max_frames'],
}

export type ThresholdSource = 'given' | 'default'

export interface Threshold {
  value: number | null
  source: ThresholdSource
}

export type Thresholds = Record<ThresholdName, Threshold>

export function defaultThresholds(): Thresholds {
  const entries = THRESHOLD_NAMES.map((name) => [name, { value: thresholdSpecs()[name].fallback, source: 'default' }])
  return Object.fromEntries(entries) as Thresholds
}

export function parseThresholds(raw: unknown): Thresholds | string {
  const thresholds = defaultThresholds()
  if (raw === undefined || raw === null) return thresholds
  if (typeof raw !== 'object' || Array.isArray(raw)) return say().k202
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!(THRESHOLD_NAMES as readonly string[]).includes(key)) return say().k235(key, THRESHOLD_NAMES.join(say().k201))
    const spec = thresholdSpecs()[key as ThresholdName]
    const number = typeof value === 'string' && value.trim() ? Number(value) : value
    if (typeof number !== 'number' || !Number.isFinite(number)) return say().k200(key, spec.label)
    if (number < spec.min || number > spec.max) return say().k199(key, spec.label, spec.min, spec.max)
    thresholds[key as ThresholdName] = { value: number, source: 'given' }
  }
  const pairs: [ThresholdName, ThresholdName][] = [
    ['brightness_min', 'brightness_max'],
    ['loudness_min', 'loudness_max'],
    ['voice_over_background_min', 'voice_over_background_max'],
  ]
  for (const [low, high] of pairs) {
    const a = thresholds[low].value
    const b = thresholds[high].value
    if (a !== null && b !== null && a > b) return say().k198(low, high)
  }
  return thresholds
}

export function thresholdText(name: ThresholdName, threshold: Threshold) {
  const spec = thresholdSpecs()[name]
  if (threshold.value === null) return say().k197(spec.label)
  const unit = spec.unit ? ` ${spec.unit}` : ''
  return say().k234(spec.label, threshold.value, unit, threshold.source === 'given' ? say().k196 : say().k195)
}
