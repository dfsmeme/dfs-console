import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'
import { type TrustedKey, trustedKey } from '@dfs/updater/envelope'
import { releaseOf } from '@dfs/updater/server-manifest'
import { installedPrefixOf, readInstallRecord, readPackageVersion } from '../service/install.ts'
import { DEFAULT_UNIT } from '../service/unit.ts'

export const PACKAGE_KEYS_FILE = 'server-keys.json'
export const SWITCH_FILE = 'update-switch.json'
export const LOCK_FILE = 'update.lock'
export const LOG_FILE = 'update.log'
export const CHECK_FILE = 'update-check.json'
export const DOWNLOADS_DIR = 'updates'

export function defaultChannel(home = homedir()) {
  return join(home, '.local', 'share', 'dfs-console-channel')
}

export interface ServerLayout {
  packageRoot: string
  release: string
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
  downloads: string
}

export function layoutOf(prefix: string, packageRoot: string): ServerLayout | null {
  const record = readInstallRecord(prefix)
  if (!record) return null
  let release: string
  try {
    const version = readPackageVersion(packageRoot)
    release = releaseOf(version.version, version.build)
  } catch {
    return null
  }
  const stateDir = record.stateDir
  return {
    packageRoot,
    release,
    prefix,
    stateDir,
    dataDir: record.dataDir,
    unit: record.unit || DEFAULT_UNIT,
    port: record.port,
    channel: record.channel ?? defaultChannel(),
    switchFile: join(stateDir, SWITCH_FILE),
    lockFile: join(stateDir, LOCK_FILE),
    logFile: join(stateDir, LOG_FILE),
    checkFile: join(stateDir, CHECK_FILE),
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

export function versionDir(layout: Pick<ServerLayout, 'prefix'>, name: string) {
  return join(layout.prefix, 'versions', name)
}

export function packageRootName(packageRoot: string) {
  return basename(packageRoot.replace(/\/+$/, ''))
}
