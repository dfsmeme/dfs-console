import type { Engine } from '@dfs/contracts'
import { copyOf, listSeparator } from '@dfs/contracts'
import { renderSettingsCopy } from './copy/render-settings.ts'
import {
  ENGINE_DEFAULTS,
  LOUDNESS_MAX,
  LOUDNESS_MIN,
  RENDER_FPS,
  RENDER_QUALITIES,
  RENDER_RESOLUTIONS,
  type RenderQuality,
  type RenderSettings,
} from './renders.ts'

export interface Size {
  width: number
  height: number
}

export interface ResolutionChoice extends Size {
  value: number
  preset: string | null
}

type Orientation = 'landscape' | 'portrait' | 'square'

const PRESET_SUFFIX: Record<number, string> = { 1080: '', 1440: '-1440p', 2160: '-4k' }
const PRESET_LONG: Record<Orientation, number> = { landscape: 16 / 9, portrait: 16 / 9, square: 1 }

function orientationOf({ width, height }: Size): Orientation {
  if (width > height) return 'landscape'
  if (width < height) return 'portrait'
  return 'square'
}

export function scaledSize(size: Size, shortSide: number): Size {
  const short = Math.min(size.width, size.height)
  const factor = shortSide / short
  return { width: size.width * factor, height: size.height * factor }
}

function hyperframesPreset(size: Size, shortSide: number): ResolutionChoice | null {
  const suffix = PRESET_SUFFIX[shortSide]
  if (suffix === undefined) return null
  const orientation = orientationOf(size)
  const long = Math.round(shortSide * PRESET_LONG[orientation])
  const target = orientation === 'landscape' ? { width: long, height: shortSide } : { width: shortSide, height: long }
  const drift = Math.abs(target.width * size.height - target.height * size.width)
  const fits = drift === 0 || (target.width < size.width && drift < Math.min(size.width, size.height))
  if (!fits) return null
  const ratio = target.width / size.width
  if (ratio >= 1 && !Number.isInteger(ratio)) return null
  return { value: shortSide, ...target, preset: `${orientation}${suffix}` }
}

function remotionScale(size: Size, shortSide: number): ResolutionChoice | null {
  const target = scaledSize(size, shortSide)
  const even = (value: number) => Number.isInteger(value) && value % 2 === 0
  return even(target.width) && even(target.height) ? { value: shortSide, ...target, preset: null } : null
}

export function resolutionChoices(engine: Engine, size: Size | null): ResolutionChoice[] {
  if (!size || size.width <= 0 || size.height <= 0) return []
  const native = Math.min(size.width, size.height)
  return RENDER_RESOLUTIONS.filter((value) => value !== native)
    .map((value) => (engine === 'hyperframes' ? hyperframesPreset(size, value) : remotionScale(size, value)))
    .filter((choice): choice is ResolutionChoice => choice !== null)
}

export function resolutionLabel(value: number) {
  return value === 2160 ? '4K' : `${value}p`
}

export function applicableSettings(engine: Engine, settings: RenderSettings): RenderSettings {
  return engine === 'remotion' ? { ...settings, fps: null } : settings
}

function isQuality(value: unknown): value is RenderQuality {
  return RENDER_QUALITIES.includes(value as RenderQuality)
}

export function parseRenderSettings(raw: unknown, base: RenderSettings = ENGINE_DEFAULTS): RenderSettings | string {
  if (raw === undefined || raw === null) return base
  if (typeof raw !== 'object' || Array.isArray(raw)) return copyOf(renderSettingsCopy).needObject
  const fields = raw as Record<string, unknown>
  const picked = { ...base }
  if ('resolution' in fields) {
    const value = fields.resolution
    if (value !== null && !RENDER_RESOLUTIONS.includes(value as never))
      return copyOf(renderSettingsCopy).badResolution(RENDER_RESOLUTIONS.join(listSeparator()))
    picked.resolution = value as number | null
  }
  if ('fps' in fields) {
    const value = fields.fps
    if (value !== null && !RENDER_FPS.includes(value as never))
      return copyOf(renderSettingsCopy).badFps(RENDER_FPS.join(listSeparator()))
    picked.fps = value as number | null
  }
  if ('quality' in fields) {
    const value = fields.quality
    if (value !== null && !isQuality(value))
      return copyOf(renderSettingsCopy).badQuality(RENDER_QUALITIES.join(listSeparator()))
    picked.quality = value as RenderQuality | null
  }
  if ('loudness' in fields) {
    const value = fields.loudness
    if (
      value !== null &&
      (typeof value !== 'number' || !Number.isFinite(value) || value < LOUDNESS_MIN || value > LOUDNESS_MAX)
    )
      return copyOf(renderSettingsCopy).badLoudness(LOUDNESS_MIN, LOUDNESS_MAX)
    picked.loudness = value === null ? null : Math.round((value as number) * 10) / 10
  }
  return picked
}
