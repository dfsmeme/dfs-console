import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { bothOf, type LocalizedText } from '@dfs/contracts'
import { modeCopy } from './copy/mode.ts'

export type DesktopMode = 'host' | 'client'

export const MODE_FILE = 'mode.json'
const CONSOLE_DB_FILE = 'console.db'

export const MODE_NAMES: Record<DesktopMode, LocalizedText> = {
  host: bothOf(modeCopy, 'host'),
  client: bothOf(modeCopy, 'client'),
}

export function readMode(userDataDir: string, dataDir: string): DesktopMode | null {
  try {
    const value = JSON.parse(readFileSync(join(userDataDir, MODE_FILE), 'utf8')) as { mode?: unknown }
    if (value.mode === 'host' || value.mode === 'client') return value.mode
  } catch {}
  return existsSync(join(dataDir, CONSOLE_DB_FILE)) ? 'host' : null
}

export function writeMode(userDataDir: string, mode: DesktopMode) {
  mkdirSync(userDataDir, { recursive: true })
  const file = join(userDataDir, MODE_FILE)
  writeFileSync(`${file}.tmp`, `${JSON.stringify({ mode }, null, 2)}\n`)
  renameSync(`${file}.tmp`, file)
}
