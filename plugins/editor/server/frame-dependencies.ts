import { createHash } from 'node:crypto'
import {
  accessSync,
  constants,
  copyFileSync,
  lstatSync,
  readFileSync,
  realpathSync,
  renameSync,
  statSync,
} from 'node:fs'
import path from 'node:path'
import { copyOf, PROJECT_FILE } from '@dfs/contracts'
import { findExecutable } from '@dfs/contracts/process'
import { FAILSAFE_SCHEMA, load } from 'js-yaml'
import satisfies from 'semver/functions/satisfies.js'
import type { FrameDependencies, HyperframesIssue, InstallStatus } from '../shared/api.ts'
import { enginesCopy } from './copy/engines.ts'
import { installCopy } from './copy/install.ts'
import { candidate, identity } from './engine-target.ts'
import { type ProjectEngineFile, stage } from './engines.ts'
import { checkFilm } from './film-check.ts'
import { Installer, installsRunning } from './install.ts'
import { LOCKFILES, type PackageJson } from './repo.ts'

const PACKAGE_SCRIPT = /^node_modules\/((?:@[\w-][\w.-]*\/)?[\w-][\w.-]*)\/[^\\]+\.m?js$/i
const VERSION = /^\d+\.\d+\.\d+(?:-[\w.-]+)?$/
const FROZEN = {
  npm: ['ci', '--ignore-scripts', '--no-audit', '--no-fund', '--workspaces=false'],
  pnpm: ['install', '--frozen-lockfile', '--ignore-scripts', '--ignore-pnpmfile', '--ignore-workspace'],
}

function matchesLockedVersion(spec: string, version: unknown) {
  return typeof version === 'string' && VERSION.test(version) && satisfies(version, spec)
}

type PnpmEntry = { specifier: string; version: string }
type PnpmImporter = {
  dependencies?: Record<string, PnpmEntry>
  devDependencies?: Record<string, PnpmEntry>
}

function matchesPnpmLock(content: string, pkg: PackageJson, names: Set<string>) {
  try {
    const lock = load(content, { schema: FAILSAFE_SCHEMA }) as PnpmImporter & {
      lockfileVersion: string
      importers?: Record<string, PnpmImporter>
      packages?: Record<string, unknown>
      snapshots?: Record<string, unknown>
    }
    const current = lock.lockfileVersion === '9.0'
    const importer = current ? lock.importers?.['.'] : lock.lockfileVersion === '6.0' ? lock : null
    if (!importer) return false
    for (const name of names) {
      const group = pkg.dependencies?.[name] ? 'dependencies' : 'devDependencies'
      const entry = importer[group]?.[name]
      if (!entry || entry.specifier !== pkg[group]?.[name] || typeof entry.version !== 'string') return false
      const version = entry.version.split('(')[0] ?? ''
      if (!matchesLockedVersion(entry.specifier, version)) return false
      const key = `${name}@${entry.version}`
      if (current ? !lock.packages?.[`${name}@${version}`] || !lock.snapshots?.[key] : !lock.packages?.[`/${key}`])
        return false
    }
    return true
  } catch {
    return false
  }
}

export function frameDependencies(
  root: string,
  dir: string,
  revision: string,
  issues: HyperframesIssue[],
): FrameDependencies | undefined {
  const folder = path.join(root, dir)
  const scripts: string[] = []
  const names = new Set<string>()
  const blocked = (
    problem: FrameDependencies['problem'],
    manager?: FrameDependencies['manager'],
  ): FrameDependencies => ({ missing: [...names], scripts, problem, manager, action: null })
  try {
    for (const { missingScript } of issues) {
      const name = missingScript && PACKAGE_SCRIPT.exec(missingScript)?.[1]
      if (!name || identity(path.join(folder, 'node_modules', name))) continue
      scripts.push(missingScript)
      names.add(name)
    }
    if (!scripts.length) return
    const manifest = path.join(folder, 'package.json')
    if (!lstatSync(manifest, { throwIfNoEntry: false })?.isFile()) return blocked('manifest')
    const text = readFileSync(manifest, 'utf8')
    const pkg = JSON.parse(text) as PackageJson
    const declared = (manifest: PackageJson, name: string) =>
      manifest?.dependencies?.[name] ?? manifest?.devDependencies?.[name]
    for (const name of names) {
      const spec = declared(pkg, name)
      if (typeof spec !== 'string' || !VERSION.test(spec.replace(/^[~^]/, ''))) return blocked('manifest')
    }
    const locks = LOCKFILES.filter(([file]) => identity(path.join(folder, file)))
    const [file, manager] = locks[0] ?? []
    if (!file || !manager || locks.length !== 1 || (pkg.packageManager && pkg.packageManager.split('@')[0] !== manager))
      return blocked('lock')
    if (manager !== 'npm' && manager !== 'pnpm') return blocked('manual', manager)
    const lock = path.join(folder, file)
    if (!lstatSync(lock).isFile()) return blocked('lock')
    const content = readFileSync(lock, 'utf8')
    if (manager === 'npm') {
      const locked = JSON.parse(content)
      if (![2, 3].includes(locked?.lockfileVersion)) return blocked('lock')
      const packages = locked.packages
      for (const name of names) {
        const spec = declared(pkg, name)
        if (!spec || declared(packages?.[''], name) !== spec) return blocked('lock')
        if (!matchesLockedVersion(spec, packages?.[`node_modules/${name}`]?.version)) return blocked('lock')
      }
    } else if (!matchesPnpmLock(content, pkg, names)) return blocked('lock')
    if (!findExecutable(manager)) return blocked('tool', manager)
    if (identity(path.join(folder, 'node_modules'))) return blocked('existing')
    const project = path.join(root, PROJECT_FILE)
    if (!revision || realpathSync(project) !== project) return blocked('unsafe')
    for (const target of [project, path.dirname(project), folder]) accessSync(target, constants.W_OK)
    const source = candidate(root, dir)
    if (source.looks !== 'hyperframes' && source.looks !== 'web') return blocked('unsafe')
    const version = createHash('sha256')
      .update(JSON.stringify([revision, source.version, scripts, file, text, content]))
      .digest('hex')
    return {
      missing: [...names],
      scripts,
      problem: null,
      action: { version, manager, file, command: [manager, ...FROZEN[manager]].join(' ') },
    }
  } catch (error) {
    return blocked(error instanceof SyntaxError ? 'metadata' : 'unsafe')
  }
}

export async function restoreFrameDependencies(
  root: string,
  engine: ProjectEngineFile,
  version: string,
  busy: () => boolean,
  onStatus: (status: InstallStatus) => void,
) {
  const copy = copyOf(installCopy)
  engine.refresh()
  const project = engine.project
  if (!project || project.engine === 'remotion') throw new Error(copy.stale)
  const folder = path.join(root, project.dir)
  const issues = await checkFilm(folder, project.engine)
  const verify = () => {
    engine.refresh()
    if (busy() || engine.changing) throw new Error(copyOf(enginesCopy).busy)
    const state = engine.state()
    if (state.project?.engine !== project.engine || state.project.dir !== project.dir) throw new Error(copy.stale)
    const plan = frameDependencies(root, project.dir, state.revision, issues)
    if (!plan?.action || plan.action.version !== version) throw new Error(copy.stale)
    return { ...plan.action, scripts: plan.scripts }
  }
  if (installsRunning()) throw new Error(copyOf(enginesCopy).busy)
  const { manager, file, scripts } = verify()
  const temp = stage(path.dirname(path.join(root, PROJECT_FILE)))
  try {
    for (const name of ['package.json', file]) copyFileSync(path.join(folder, name), path.join(temp.dir, name))
    const finish = (success: boolean) => {
      try {
        if (!success) return
        const modules = path.join(temp.dir, 'node_modules')
        if (realpathSync(modules) !== modules) throw new Error(copy.incomplete)
        for (const missing of scripts) {
          const script = path.join(temp.dir, missing)
          if (
            !statSync(script, { throwIfNoEntry: false })?.isFile() ||
            !realpathSync(script).startsWith(modules + path.sep)
          )
            throw new Error(copy.incomplete)
        }
        verify()
        renameSync(modules, path.join(folder, 'node_modules'))
      } finally {
        temp.clean()
      }
    }
    const installer = new Installer({
      cwd: temp.dir,
      manager,
      onStatus,
      restore: { version, args: FROZEN[manager], finish },
    })
    installer.start()
    return installer.status()
  } catch (error) {
    temp.clean()
    throw error
  }
}
