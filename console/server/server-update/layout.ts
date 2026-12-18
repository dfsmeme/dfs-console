import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { type TrustedKey, trustedKey } from '@dfs/updater/envelope'
import { DEFAULT_SERVER_EDITION, releaseOf } from '@dfs/updater/server-manifest'
import { installedPrefixOf, readInstallRecord, readPackageVersion } from '../service/install.ts'
import { commandIn, DEFAULT_UNIT } from '../service/unit.ts'
import { SWITCH_FILE } from './switch-record.ts'

export const PACKAGE_KEYS_FILE = 'server-keys.json'
export const LOCK_FILE = 'update.lock'
export const LOG_FILE = 'update.log'
export const CHECK_FILE = 'update-check.json'
export const TRIAL_CHECK_FILE = 'trial-check.json'
export const DOWNLOADS_DIR = 'updates'

export function defaultChannel(home = homedir()) {
  return join(home, '.local', 'share', 'dfs-console-channel')
}

export interface ServerLayout {
  packageRoot: string
  release: string
  edition: string
  platform: string
  arch: string
  prefix: string
  stateDir: string
  dataDir: string
  unit: string
  port: number
  channel: string
  switchFile: string
  lockFile: string
  logFile: string
  checkFile: string
  trialCheckFile: string
  downloads: string
}

export function switchFileIn(stateDir: string) {
  return join(stateDir, SWITCH_FILE)
}

export function layoutOf(prefix: string, packageRoot: string): ServerLayout | null {
  const record = readInstallRecord(prefix)
  if (!record) return null
  let release: string
  let edition: string
  let platform: string
  let arch: string
  try {
    const version = readPackageVersion(packageRoot)
    release = releaseOf(version.version, version.build)
    edition = version.edition || DEFAULT_SERVER_EDITION
    platform = version.platform || 'linux'
    arch = version.arch || 'x64'
  } catch {
    return null
  }
  const stateDir = record.stateDir
  return {
    packageRoot,
    release,
    edition,
    platform,
    arch,
    prefix,
    stateDir,
    dataDir: record.dataDir,
    unit: record.unit || DEFAULT_UNIT,
    port: record.port,
    channel: record.channel ?? defaultChannel(),
    switchFile: switchFileIn(stateDir),
    lockFile: join(stateDir, LOCK_FILE),
    logFile: join(stateDir, LOG_FILE),
    checkFile: join(stateDir, CHECK_FILE),
    trialCheckFile: join(stateDir, TRIAL_CHECK_FILE),
    downloads: join(stateDir, DOWNLOADS_DIR),
  }
}

export function packageLayout(packageRoot: string) {
  const prefix = installedPrefixOf(packageRoot)
  return prefix ? layoutOf(prefix, packageRoot) : null
}

export function packageKeys(packageRoot: string): TrustedKey[] {
  const file = join(packageRoot, PACKAGE_KEYS_FILE)
  if (!existsSync(file)) return []
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as { keys?: { publicKey?: unknown }[] }
    return (parsed.keys ?? []).flatMap((key) => {
      if (typeof key.publicKey !== 'string') return []
      try {
        return [trustedKey(key.publicKey)]
      } catch {
        return []
      }
    })
  } catch {
    return []
  }
}

export function updateCommand(layout: Pick<ServerLayout, 'packageRoot' | 'platform'>) {
  return commandIn(layout.packageRoot, layout.platform)
}
