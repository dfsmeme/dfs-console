import { realpathSync, statSync } from 'node:fs'
import { isAbsolute } from 'node:path'
import { envValue, isWindows } from '@dfs/contracts/process'
import type { SessionConfig } from './session-config.ts'

function identity(file: string | null | undefined, directory = false) {
  if (!file || !isAbsolute(file)) return null
  try {
    const path = realpathSync.native(file)
    const stat = statSync(path, { bigint: true })
    if (!stat.ino || (directory ? !stat.isDirectory() : !stat.isFile())) return null
    const parts = [path, stat.dev, stat.ino]
    if (!directory) parts.push(stat.size, stat.ctimeNs, stat.mtimeNs)
    return parts.join(':')
  } catch {
    return null
  }
}

export function agyRuntime(config: SessionConfig) {
  const program = identity(config.executable)
  const home = identity(envValue(config.env, isWindows() ? 'USERPROFILE' : 'HOME'), true)
  const key = JSON.stringify([config.fingerprint, program, home])
  return { config, key, storage: home }
}

export type AgyRuntime = ReturnType<typeof agyRuntime>
