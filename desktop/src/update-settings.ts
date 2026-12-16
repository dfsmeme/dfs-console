import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { UPDATE_MODES, type UpdateMode } from '@dfs/contracts/desktop'
import type { PackageKind } from './update-manifest.ts'

export const UPDATE_SETTINGS_FILE = 'update-settings.json'

export const DEFAULT_MODE: UpdateMode = 'auto'

export function supportsModes(install: 'restart' | 'download', kind: PackageKind) {
  return install === 'restart' && (kind === 'appimage' || kind === 'nsis')
}

function readSettings(file: string): Record<string, unknown> {
  try {
    const value = JSON.parse(readFileSync(file, 'utf8')) as unknown
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

export function readUpdateMode(file: string): UpdateMode {
  const mode = readSettings(file).mode
  return UPDATE_MODES.includes(mode as UpdateMode) ? (mode as UpdateMode) : DEFAULT_MODE
}

function writeSettings(file: string, patch: Record<string, unknown>) {
  try {
    mkdirSync(dirname(file), { recursive: true })
    const staging = `${file}.tmp`
    writeFileSync(staging, `${JSON.stringify({ ...readSettings(file), ...patch }, null, 2)}\n`, { mode: 0o600 })
    renameSync(staging, file)
    return null
  } catch (error) {
    return error instanceof Error ? error.message : String(error)
  }
}

export function writeUpdateMode(file: string, mode: UpdateMode) {
  return writeSettings(file, { mode })
}
