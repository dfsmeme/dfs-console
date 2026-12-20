import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { PLUGIN_CACHE_DIR_ENV, PLUGIN_DATA_DIR_ENV } from '@dfs/contracts'
import type { ProjectResponse } from '../shared/api.ts'
import {
  type DescribeResult,
  detectPackageManager,
  installedVersion,
  missingDependencies,
  type RepoLayout,
} from './repo.ts'

export const STATIC_PATH = 'static'
export const ORIGINAL_STATIC_PATH = 'static-orig'
export const REPO_FILES_PATH = 'repo-files'

export function projectId(repoDir: string) {
  return createHash('sha256').update(repoDir).digest('hex').slice(0, 16)
}

function consoleHome(env: NodeJS.ProcessEnv) {
  return env.DFS_CONSOLE_HOME || path.join(homedir(), '.dfs-console')
}

export function cacheDirFor(repoDir: string, env: NodeJS.ProcessEnv = process.env) {
  const base = env[PLUGIN_CACHE_DIR_ENV] || path.join(consoleHome(env), 'cache', 'editor')
  return path.join(base, projectId(repoDir))
}

export function viteCacheDirFor(cacheDir: string) {
  return path.join(cacheDir, 'vite')
}

export function dataDirFor(repoDir: string, env: NodeJS.ProcessEnv = process.env) {
  const base = env[PLUGIN_DATA_DIR_ENV] || path.join(consoleHome(env), 'data', 'editor')
  return path.join(base, projectId(repoDir))
}

export function packageHashOf(remotionDir: string) {
  try {
    return createHash('sha256')
      .update(readFileSync(path.join(remotionDir, 'package.json')))
      .digest('hex')
      .slice(0, 16)
  } catch {
    return 'missing'
  }
}

export function fsPath(file: string) {
  return `@fs/${file.split(path.sep).join('/').replace(/^\/+/, '')}`
}

export function publicFileNames({ repoDir, publicDir }: RepoLayout) {
  const files: string[] = []
  const visit = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith('.') || entry.name === 'node_modules') continue
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) visit(full)
      else if (entry.isFile()) files.push(path.relative(publicDir, full).split(path.sep).join('/'))
    }
  }
  try {
    const rel = path.relative(repoDir, publicDir)
    if (rel && !rel.startsWith('..') && !path.isAbsolute(rel) && realpathSync(publicDir) === publicDir) visit(publicDir)
  } catch {}
  return files.sort()
}

export function projectResponse(
  described: DescribeResult,
  editorRemotion: string,
  includePublicFiles = false,
): ProjectResponse {
  if (!described.ok) return described
  const { layout } = described
  const installed = installedVersion(layout.remotionDir, 'remotion')
  const declared = layout.packageJson.dependencies?.remotion ?? layout.packageJson.devDependencies?.remotion ?? null
  const missing = missingDependencies(layout.remotionDir, layout.packageJson)
  return {
    ok: true,
    project: {
      id: projectId(layout.key),
      name: path.basename(layout.repoDir),
      repoDir: layout.repoDir,
      remotionDir: layout.remotionDir,
      entry: layout.entry,
      entryPath: fsPath(layout.entryFile),
      staticPath: STATIC_PATH,
      originalStaticPath: ORIGINAL_STATIC_PATH,
      repoFilesPath: REPO_FILES_PATH,
      ...(includePublicFiles && !missing.length ? { publicFiles: publicFileNames(layout) } : {}),
      publicDir: path.relative(layout.repoDir, layout.publicDir).split(path.sep).join('/'),
      packageManager: detectPackageManager(layout),
      packageHash: packageHashOf(layout.remotionDir),
      remotion: {
        project: installed ?? declared,
        editor: editorRemotion,
        mismatch: installed !== null && installed !== editorRemotion,
      },
      dependencies: { installed: missing.length === 0, missing },
    },
  }
}
