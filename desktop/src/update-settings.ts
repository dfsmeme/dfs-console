import { UPDATE_MODES, type UpdateMode } from '@dfs/contracts/desktop'
import { readUpdateObject, writeUpdateFile } from '@dfs/updater/store'

export const UPDATE_SETTINGS_FILE = 'update-settings.json'

export const DEFAULT_MODE: UpdateMode = 'auto'

export function readUpdateMode(file: string): UpdateMode {
  const mode = readUpdateObject(file).mode
  return UPDATE_MODES.includes(mode as UpdateMode) ? (mode as UpdateMode) : DEFAULT_MODE
}

export function writeUpdateMode(file: string, mode: UpdateMode) {
  return writeUpdateFile(file, { ...readUpdateObject(file), mode })
}
