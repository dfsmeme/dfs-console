import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  copyOf,
  type PluginSettingValues,
  parsePluginManifest,
  resolvePluginSettings,
  type SettingDeclaration,
} from '@dfs/contracts'
import { type EditorSettings, PREVIEW_SOURCES, type PreviewSource } from '../shared/api.ts'
import type { CompressionConfig } from './compression/kinds.ts'
import { settingsCopy } from './copy/settings.ts'

export const MANIFEST_FILE = fileURLToPath(new URL('../manifest.json', import.meta.url))

export function loadSettingDeclarations(file = MANIFEST_FILE): SettingDeclaration[] {
  let raw: unknown
  try {
    raw = JSON.parse(readFileSync(file, 'utf8'))
  } catch (error) {
    throw new Error(copyOf(settingsCopy).cantRead(file, (error as Error).message))
  }
  const parsed = parsePluginManifest(raw)
  if (!parsed.ok) throw new Error(copyOf(settingsCopy).badManifest(file, parsed.problem))
  if (parsed.settingsProblem) throw new Error(copyOf(settingsCopy).badSettings(file, parsed.settingsProblem))
  return parsed.manifest.settings
}

function isPreviewSource(value: unknown): value is PreviewSource {
  return (PREVIEW_SOURCES as readonly unknown[]).includes(value)
}

export function editorSettingsOf(values: PluginSettingValues): EditorSettings {
  return {
    compress: values.compress === true,
    videoWidth: Number(values.videoWidth),
    videoBitrate: Number(values.videoBitrate),
    audioBitrate: Number(values.audioBitrate),
    imageMaxSide: Number(values.imageMaxSide),
    compressConcurrency: Number(values.compressConcurrency),
    localCacheMaxMB: Number(values.localCacheMaxMB),
    localCacheMaxDays: Number(values.localCacheMaxDays),
    timelineThumbnails: values.timelineThumbnails === true,
    timelineWaveforms: values.timelineWaveforms === true,
    frameMaxSide: Number(values.frameMaxSide),
    previewSource: isPreviewSource(values.previewSource) ? values.previewSource : 'compressed',
  }
}

export function compressionConfigOf(settings: EditorSettings): CompressionConfig {
  return {
    enabled: settings.compress,
    videoWidth: settings.videoWidth,
    videoBitrate: settings.videoBitrate,
    audioBitrate: settings.audioBitrate,
    imageMaxSide: settings.imageMaxSide,
    concurrency: settings.compressConcurrency,
  }
}

type Listener = (next: EditorSettings, previous: EditorSettings) => void

export class EditorSettingsStore {
  readonly #declarations: readonly SettingDeclaration[]
  readonly #listeners = new Set<Listener>()
  #current: EditorSettings

  constructor(declarations: readonly SettingDeclaration[], raw: unknown) {
    this.#declarations = declarations
    this.#current = editorSettingsOf(resolvePluginSettings(declarations, raw))
  }

  get current() {
    return this.#current
  }

  replace(raw: unknown) {
    const previous = this.#current
    const next = editorSettingsOf(resolvePluginSettings(this.#declarations, raw))
    this.#current = next
    if (JSON.stringify(next) === JSON.stringify(previous)) return next
    for (const listener of this.#listeners) {
      try {
        listener(next, previous)
      } catch (error) {
        console.error(copyOf(settingsCopy).applyFailed, error)
      }
    }
    return next
  }

  onChange(listener: Listener) {
    this.#listeners.add(listener)
    return () => {
      this.#listeners.delete(listener)
    }
  }
}
