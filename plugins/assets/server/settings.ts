import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  copyOf,
  type PluginSettingValues,
  parsePluginManifest,
  resolvePluginSettings,
  type SettingDeclaration,
} from '@dfs/contracts'
import type { AssetsSettings } from '../shared/api.ts'
import { settingsCopy } from './copy/settings.ts'

export const MANIFEST_FILE = fileURLToPath(new URL('../manifest.json', import.meta.url))

export function loadSettingDeclarations(file = MANIFEST_FILE): SettingDeclaration[] {
  let raw: unknown
  try {
    raw = JSON.parse(readFileSync(file, 'utf8'))
  } catch (error) {
    throw new Error(copyOf(settingsCopy).manifestReadFailed(file, (error as Error).message))
  }
  const parsed = parsePluginManifest(raw)
  if (!parsed.ok) throw new Error(copyOf(settingsCopy).manifestBad(file, parsed.problem))
  if (parsed.settingsProblem) throw new Error(copyOf(settingsCopy).manifestSettingsBad(file, parsed.settingsProblem))
  return parsed.manifest.settings
}

export function assetsSettingsOf(values: PluginSettingValues): AssetsSettings {
  return {
    previewWidth: Number(values.previewWidth),
    previewBitrate: Number(values.previewBitrate),
  }
}

type Listener = (next: AssetsSettings, previous: AssetsSettings) => void

export class AssetsSettingsStore {
  readonly #declarations: readonly SettingDeclaration[]
  readonly #listeners = new Set<Listener>()
  #current: AssetsSettings

  constructor(declarations: readonly SettingDeclaration[], raw: unknown) {
    this.#declarations = declarations
    this.#current = assetsSettingsOf(resolvePluginSettings(declarations, raw))
  }

  get current() {
    return this.#current
  }

  replace(raw: unknown) {
    const previous = this.#current
    const next = assetsSettingsOf(resolvePluginSettings(this.#declarations, raw))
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
