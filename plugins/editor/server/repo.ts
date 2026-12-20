import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs'
import path from 'node:path'
import { copyOf, listSeparator } from '@dfs/contracts'
import type { PackageManager, RepoProblem } from '../shared/api.ts'
import { repoCopy } from './copy/repo.ts'

export const ENTRY_CANDIDATES = [
  'src/index.ts',
  'src/index.tsx',
  'src/index.js',
  'src/index.mjs',
  'remotion/index.tsx',
  'remotion/index.ts',
  'remotion/index.js',
  'remotion/index.mjs',
  'src/remotion/index.tsx',
  'src/remotion/index.ts',
  'src/remotion/index.js',
  'src/remotion/index.mjs',
]

export const CONFIG_FILES = ['remotion.config.ts', 'remotion.config.js', 'remotion.config.mjs']

export const LOCKFILES: [string, PackageManager][] = [
  ['pnpm-lock.yaml', 'pnpm'],
  ['yarn.lock', 'yarn'],
  ['bun.lock', 'bun'],
  ['bun.lockb', 'bun'],
  ['package-lock.json', 'npm'],
]

export interface PackageJson {
  name?: string
  packageManager?: string
  dependencies?: Record<string, string>
  devDependencies?: Record<string, string>
}

export interface RepoLayout {
  key: string
  repoDir: string
  remotionDir: string
  entry: string
  entryFile: string
  publicDir: string
  packageJson: PackageJson
}

export type DescribeResult = { ok: true; layout: RepoLayout } | { ok: false; problem: RepoProblem }

function readJson<T>(file: string): T | null {
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as T
  } catch {
    return null
  }
}

function isDirectory(dir: string) {
  try {
    return statSync(dir).isDirectory()
  } catch {
    return false
  }
}

function dependsOnRemotion(pkg: PackageJson | null): pkg is PackageJson {
  return Boolean(pkg && (pkg.dependencies?.remotion || pkg.devDependencies?.remotion))
}

export function stripComments(source: string) {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:\\])\/\/.*$/gm, '$1')
}

export function readConfigValue(source: string | null, setter: string): string | null {
  if (!source) return null
  const pattern = new RegExp(`\\.${setter}\\(\\s*(['"\`])([^'"\`]+)\\1`)
  return pattern.exec(stripComments(source))?.[2] ?? null
}

function readRemotionConfig(remotionDir: string) {
  for (const name of CONFIG_FILES) {
    const file = path.join(remotionDir, name)
    if (existsSync(file)) return readFileSync(file, 'utf8')
  }
  return null
}

function problem(code: RepoProblem['code'], repoDir: string, message: string): DescribeResult {
  return { ok: false, problem: { code, repoDir, message } }
}

export function engineKey(repoDir: string, dir: string) {
  return dir === '.' ? repoDir : `${repoDir}${path.sep}${dir}`
}

export function describeRepo(input: string, dir: string): DescribeResult {
  const resolved = path.resolve(input)
  if (!existsSync(resolved)) return problem('missing-dir', resolved, copyOf(repoCopy).noDir(resolved))
  if (!isDirectory(resolved)) return problem('not-a-directory', resolved, copyOf(repoCopy).notDir(resolved))
  const repoDir = realpathSync(resolved)
  const remotionDir = path.join(repoDir, dir)
  const pkg = readJson<PackageJson>(path.join(remotionDir, 'package.json'))
  if (!dependsOnRemotion(pkg)) {
    return problem('not-remotion', repoDir, copyOf(repoCopy).notRemotion(remotionDir))
  }
  const config = readRemotionConfig(remotionDir)
  const configuredEntry = readConfigValue(config, 'setEntryPoint')
  const entry = configuredEntry ?? ENTRY_CANDIDATES.find((candidate) => existsSync(path.join(remotionDir, candidate)))
  if (!entry) {
    return problem('no-entry', repoDir, copyOf(repoCopy).noEntry(remotionDir, ENTRY_CANDIDATES.join(listSeparator())))
  }
  const entryFile = path.resolve(remotionDir, entry)
  if (!existsSync(entryFile)) {
    return problem('no-entry', repoDir, copyOf(repoCopy).entryMissing(entry))
  }
  const publicDir = path.resolve(remotionDir, readConfigValue(config, 'setPublicDir') ?? 'public')
  return {
    ok: true,
    layout: {
      key: engineKey(repoDir, dir),
      repoDir,
      remotionDir,
      entry: path.relative(remotionDir, entryFile).split(path.sep).join('/'),
      entryFile,
      publicDir,
      packageJson: pkg,
    },
  }
}

export function installedVersion(fromDir: string, name: string): string | null {
  for (let dir = fromDir; ; dir = path.dirname(dir)) {
    const pkg = readJson<{ version?: string }>(path.join(dir, 'node_modules', name, 'package.json'))
    if (pkg) return pkg.version ?? '?'
    if (path.dirname(dir) === dir) return null
  }
}

export function missingDependencies(remotionDir: string, pkg: PackageJson): string[] {
  const names = new Set(Object.keys(pkg.dependencies ?? {}))
  names.add('remotion')
  return [...names].filter((name) => installedVersion(remotionDir, name) === null).sort()
}

function lockfileManager(dir: string): PackageManager | null {
  for (const [file, manager] of LOCKFILES) {
    if (existsSync(path.join(dir, file))) return manager
  }
  return null
}

function declaredManager(pkg: PackageJson): PackageManager | null {
  const name = pkg.packageManager?.split('@')[0]
  return name === 'pnpm' || name === 'yarn' || name === 'bun' || name === 'npm' ? name : null
}

export function detectPackageManager(layout: Pick<RepoLayout, 'remotionDir' | 'repoDir' | 'packageJson'>) {
  return (
    lockfileManager(layout.remotionDir) ??
    declaredManager(layout.packageJson) ??
    lockfileManager(layout.repoDir) ??
    'npm'
  )
}
