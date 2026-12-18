import { lstatSync, realpathSync, statSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import { copyOf } from '@dfs/contracts'
import { canonicalDir } from '@dfs/contracts/local-console'
import { RELEASE_BUILD } from '../../shared/edition.ts'
import { serverUpdateCopy } from '../copy/server-update.ts'
import { serviceCopy } from '../copy/service.ts'
import { installedPrefixOf, readInstallRecord } from '../service/install.ts'
import { INSTALL_FILE, SERVER_ENTRY, SERVICE_PREFIX_ENV, SERVICE_STATE_ENV } from '../service/unit.ts'
import { packageLayout, type ServerLayout } from './layout.ts'
import { isOpen, needsHandoff, readSwitch, SWITCH_FILE } from './switch-record.ts'
import { packageIssue, pointsTo } from './switch-target.ts'
import { canStartForUpdate } from './update-lock.ts'

function currentPackage(layout: ServerLayout) {
  const versions = join(layout.prefix, 'versions')
  const target = join(versions, layout.release)
  return (
    lstatSync(versions).isDirectory() &&
    pointsTo(layout, 'current', layout.release) &&
    realpathSync(layout.packageRoot) === realpathSync(target) &&
    packageIssue(target, layout.release, layout) === null
  )
}

interface Launch {
  entry: string | undefined
  module: string
  env: NodeJS.ProcessEnv
  platform?: string
}

function originalPrefix(entry: string | undefined) {
  if (!entry) return null
  const root = resolve(dirname(entry), '../../..')
  if (
    !['dist-personal', 'dist-release'].some(
      (dist) => resolve(entry) === join(root, 'app', 'console', dist, 'server.js'),
    )
  )
    return null
  return basename(root) === 'current' ? dirname(root) : installedPrefixOf(root)
}

function sameEntry(launch: Launch, layout: ServerLayout, original: string | null) {
  if (!launch.entry || !original || realpathSync(original) !== realpathSync(layout.prefix)) return false
  const root = resolve(dirname(launch.entry), '../../..')
  if (
    (basename(root) !== 'current' && basename(root) !== layout.release) ||
    resolve(launch.entry) !== join(root, SERVER_ENTRY)
  )
    return false
  const expected = join(realpathSync(layout.prefix), 'versions', layout.release, SERVER_ENTRY)
  return (
    layout.arch === process.arch &&
    layout.platform === (launch.platform ?? process.platform) &&
    layout.edition === (RELEASE_BUILD ? 'release' : 'personal') &&
    realpathSync(launch.entry) === expected &&
    realpathSync(launch.module) === expected &&
    lstatSync(expected).isFile()
  )
}

function conflictingState(prefix: string, stateDir: string) {
  const other = join(prefix, 'state')
  if (canonicalDir(other) === canonicalDir(stateDir)) return false
  const file = join(other, SWITCH_FILE)
  const stat = lstatSync(file, { throwIfNoEntry: false })
  if (!stat) return false
  if (!stat.isFile()) return true
  const record = readSwitch(file)
  return isOpen(record) || needsHandoff(file, record)
}

export function checkLaunchState(prefix: string, stateDir: string, env: NodeJS.ProcessEnv) {
  const declared = env[SERVICE_PREFIX_ENV]
  const state = env[SERVICE_STATE_ENV]
  const bound = declared !== undefined || state !== undefined
  if (
    !isAbsolute(stateDir) ||
    !statSync(stateDir, { throwIfNoEntry: false })?.isDirectory() ||
    (bound &&
      (!declared ||
        !state ||
        !isAbsolute(declared) ||
        !isAbsolute(state) ||
        realpathSync(declared) !== realpathSync(prefix) ||
        realpathSync(state) !== realpathSync(stateDir))) ||
    conflictingState(prefix, stateDir)
  )
    throw new Error(copyOf(serviceCopy).invalidServiceLayout(prefix))
}

export function serviceStartup(
  packageRoot: string,
  resident: boolean,
  config: { dataDir: string; port: number },
  launch?: Launch,
) {
  const unmanaged = { layout: null, record: null }
  if (!resident) return unmanaged
  const declared = launch?.env[SERVICE_PREFIX_ENV]
  const bound = declared !== undefined || launch?.env[SERVICE_STATE_ENV] !== undefined
  const original = originalPrefix(launch?.entry)
  const resolved = installedPrefixOf(packageRoot)
  const prefix = declared ?? original ?? resolved
  if (bound && (!declared || !isAbsolute(declared)))
    throw new Error(copyOf(serviceCopy).invalidServiceLayout(original ?? packageRoot))
  if (!prefix) return unmanaged
  if (resolved && canonicalDir(resolved) !== canonicalDir(prefix))
    throw new Error(copyOf(serviceCopy).invalidServiceLayout(prefix))
  const file = join(prefix, INSTALL_FILE)
  const installed = lstatSync(file, { throwIfNoEntry: false })
  if (
    !bound &&
    !installed &&
    !['current', 'previous', join('state', SWITCH_FILE)].some((name) =>
      lstatSync(join(prefix, name), { throwIfNoEntry: false }),
    )
  )
    return unmanaged
  const install = installed?.isFile() ? readInstallRecord(prefix) : null
  const invalid = new Error(copyOf(serviceCopy).invalidServiceLayout(prefix))
  if (!resolved || !install || typeof install.stateDir !== 'string' || !isAbsolute(install.stateDir)) throw invalid
  const stateDir = install.stateDir
  checkLaunchState(prefix, stateDir, launch?.env ?? {})
  const switchFile = join(stateDir, SWITCH_FILE)
  const handoff = new Error(copyOf(serverUpdateCopy).handoff(switchFile))
  const entry = lstatSync(switchFile, { throwIfNoEntry: false })
  if (entry && !entry.isFile()) throw handoff
  const record = readSwitch(switchFile)
  const layout = packageLayout(packageRoot)
  const uncertain = isOpen(record) || needsHandoff(switchFile, record)
  if (
    !layout ||
    layout.switchFile !== switchFile ||
    !isAbsolute(layout.dataDir) ||
    canonicalDir(layout.dataDir) !== canonicalDir(config.dataDir) ||
    layout.port !== config.port ||
    !currentPackage(layout) ||
    (launch && !sameEntry(launch, layout, original))
  )
    throw uncertain ? handoff : invalid
  if (!canStartForUpdate(layout, record)) throw handoff
  if (record && isOpen(record) && !['switched', 'verified'].includes(record.step) && record.from !== layout.release)
    throw handoff
  return { layout, record }
}
