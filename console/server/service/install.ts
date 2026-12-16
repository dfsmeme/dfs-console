import { execFile } from 'node:child_process'
import {
  chmodSync,
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { basename, dirname, join, relative } from 'node:path'
import { copyOf } from '@dfs/contracts'
import { loginShellArgs, parseLoginPath } from '@dfs/contracts/desktop'
import { serviceCopy } from '../copy/service.ts'
import { type InstallPlan, mergePaths, unitFile } from './unit.ts'

export const VERSION_FILE = 'version.json'

export interface PackageVersion {
  name: string
  version: string
  build: string
  edition: string
  commit: string
  builtAt: string
  node: string
  platform: string
  arch: string
}

export function readPackageVersion(packageRoot: string): PackageVersion {
  const file = join(packageRoot, VERSION_FILE)
  let value: Partial<PackageVersion>
  try {
    value = JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    throw new Error(copyOf(serviceCopy).noVersion(file))
  }
  if (typeof value.version !== 'string' || typeof value.build !== 'string' || !/^[\w.+-]+$/.test(value.build))
    throw new Error(copyOf(serviceCopy).noVersion(file))
  return value as PackageVersion
}

export function versionDirName(version: PackageVersion) {
  return `${version.version}+${version.build}`
}

export function installedPrefixOf(packageRoot: string) {
  const parent = dirname(packageRoot)
  return basename(parent) === 'versions' ? dirname(parent) : null
}

function walk(dir: string, visit: (path: string, isDir: boolean) => void) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isSymbolicLink()) continue
    if (entry.isDirectory()) {
      walk(path, visit)
      visit(path, true)
    } else visit(path, false)
  }
}

export function makeReadOnly(dir: string) {
  walk(dir, (path, isDir) => {
    const mode = statSync(path).mode & 0o777
    chmodSync(path, isDir ? 0o555 : mode & 0o555)
  })
  chmodSync(dir, 0o555)
}

export function makeWritable(dir: string) {
  chmodSync(dir, 0o755)
  walk(dir, (path, isDir) => {
    const mode = statSync(path).mode & 0o777
    chmodSync(path, isDir ? 0o755 : mode | 0o200)
  })
}

export function pointLink(link: string, target: string) {
  const temp = `${link}.${process.pid}.tmp`
  rmSync(temp, { force: true })
  symlinkSync(target, temp)
  renameSync(temp, link)
}

function linkTarget(link: string) {
  try {
    return lstatSync(link).isSymbolicLink() ? readlinkSync(link) : null
  } catch {
    return null
  }
}

export function placeVersion(
  packageRoot: string,
  prefix: string,
  log: (line: string) => void,
): { dir: string; previous: string | null } {
  const version = readPackageVersion(packageRoot)
  const name = versionDirName(version)
  const versions = join(prefix, 'versions')
  const dir = join(versions, name)
  mkdirSync(versions, { recursive: true })
  if (existsSync(dir)) {
    log(copyOf(serviceCopy).reused(dir))
  } else {
    const temp = join(versions, `.${name}.${process.pid}.partial`)
    if (existsSync(temp)) {
      makeWritable(temp)
      rmSync(temp, { recursive: true, force: true })
    }
    log(copyOf(serviceCopy).copying(packageRoot, dir))
    cpSync(packageRoot, temp, { recursive: true, verbatimSymlinks: true })
    makeReadOnly(temp)
    chmodSync(temp, 0o755)
    renameSync(temp, dir)
    chmodSync(dir, 0o555)
  }
  const current = join(prefix, 'current')
  const before = linkTarget(current)
  const target = relative(prefix, dir)
  if (before && before !== target) pointLink(join(prefix, 'previous'), before)
  pointLink(current, target)
  log(copyOf(serviceCopy).current(dir))
  return { dir, previous: before && before !== target ? before : null }
}

export interface InstallRecord {
  unit: string
  unitDir: string
  stateDir: string
  dataDir: string
  port: number
  linkDir: string | null
  channel?: string
}

export function writeInstallRecord(plan: InstallPlan) {
  const record: InstallRecord = {
    unit: plan.unit,
    unitDir: plan.unitDir,
    stateDir: plan.stateDir,
    dataDir: plan.dataDir,
    port: plan.port,
    linkDir: plan.linkDir,
    channel: plan.channel,
  }
  const file = join(plan.prefix, 'install.json')
  writeFileSync(`${file}.tmp`, `${JSON.stringify(record, null, 2)}\n`, { mode: 0o600 })
  renameSync(`${file}.tmp`, file)
}

export function readInstallRecord(prefix: string): InstallRecord | null {
  try {
    const value = JSON.parse(readFileSync(join(prefix, 'install.json'), 'utf8')) as InstallRecord
    return typeof value.unit === 'string' && typeof value.dataDir === 'string' ? value : null
  } catch {
    return null
  }
}

export function existingDirs(path: string) {
  return path
    .split(':')
    .filter((part) => {
      if (!part.startsWith('/') || part.startsWith('/tmp/')) return false
      try {
        return statSync(part).isDirectory()
      } catch {
        return false
      }
    })
    .join(':')
}

export function readLoginShellPath(env: NodeJS.ProcessEnv): Promise<string | null> {
  const shell = env.SHELL
  if (!shell) return Promise.resolve(null)
  return new Promise((resolve) => {
    execFile(shell, loginShellArgs(), { env, timeout: 5000 }, (error, stdout) => {
      resolve(error ? null : parseLoginPath(stdout ?? ''))
    })
  })
}

export async function servicePath(env: NodeJS.ProcessEnv) {
  return existingDirs(mergePaths(await readLoginShellPath(env), env.PATH, '/usr/local/bin:/usr/bin:/bin'))
}

export function writeUnit(plan: InstallPlan, path: string) {
  mkdirSync(plan.unitDir, { recursive: true })
  const file = join(plan.unitDir, `${plan.unit}.service`)
  writeFileSync(file, unitFile(plan, path), { mode: 0o644 })
  return file
}

export function linkCommand(plan: InstallPlan, log: (line: string) => void) {
  if (!plan.linkDir) return
  const link = join(plan.linkDir, 'dfs-console')
  const target = join(plan.prefix, 'current', 'bin', 'dfs-console')
  const existing = linkTarget(link)
  if (existsSync(link) && existing === null) {
    log(copyOf(serviceCopy).linkSkipped(link))
    return
  }
  if (existing !== null && existing !== target && !existing.endsWith(join('current', 'bin', 'dfs-console'))) {
    log(copyOf(serviceCopy).linkSkipped(link))
    return
  }
  mkdirSync(plan.linkDir, { recursive: true })
  pointLink(link, target)
  log(copyOf(serviceCopy).linked(link))
}
