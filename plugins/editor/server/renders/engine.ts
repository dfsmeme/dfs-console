import { accessSync, constants, existsSync, readFileSync, realpathSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { copyOf, ENGINE_NAMES, type EngineProject, engineDirLabel, HYPERFRAMES_ENTRY } from '@dfs/contracts'
import type { RenderComposition, RenderTargetInfo } from '../../shared/renders.ts'
import { RENDER_OUT_DIR } from '../../shared/renders.ts'
import { renderEngineCopy } from '../copy/renders/engine.ts'
import { describeRepo, detectPackageManager, type RepoLayout } from '../repo.ts'

const PINNED = /(?<![\w@/.-])hyperframes@(\d+\.\d+\.\d+[\w.+-]*)/g
const EXACT = /^[\^~]?(\d+\.\d+\.\d+[\w.+-]*)$/

export type HyperframesCommand =
  | { ok: true; command: string[]; label: string; downloads: boolean }
  | { ok: false; message: string }

export type RemotionReady = { ok: true; layout: RepoLayout; version: string } | { ok: false; message: string }

function readJson(file: string): Record<string, unknown> | null {
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>
  } catch {
    return null
  }
}

function compareVersions(a: string, b: string) {
  const parts = (value: string) => value.split(/[.+-]/).map((part) => Number.parseInt(part, 10) || 0)
  const [left, right] = [parts(a), parts(b)]
  for (let index = 0; index < Math.max(left.length, right.length); index++) {
    const diff = (left[index] ?? 0) - (right[index] ?? 0)
    if (diff) return diff
  }
  return 0
}

export function declaredCliVersion(pkg: Record<string, unknown> | null): string | null {
  if (!pkg) return null
  for (const field of ['dependencies', 'devDependencies']) {
    const range = ((pkg[field] ?? {}) as Record<string, unknown>).hyperframes
    const exact = typeof range === 'string' ? EXACT.exec(range) : null
    if (exact?.[1]) return exact[1]
  }
  const found: string[] = []
  for (const script of Object.values((pkg.scripts ?? {}) as Record<string, unknown>)) {
    if (typeof script !== 'string') continue
    for (const match of script.matchAll(PINNED)) if (match[1]) found.push(match[1])
  }
  return found.sort(compareVersions).at(-1) ?? null
}

export function findOnPath(name: string, env: NodeJS.ProcessEnv = process.env) {
  for (const dir of (env.PATH ?? '').split(path.delimiter)) {
    if (!dir) continue
    const file = path.join(dir, name)
    try {
      accessSync(file, constants.X_OK)
      return file
    } catch {}
  }
  return null
}

export function hyperframesCommand(engineDir: string, env: NodeJS.ProcessEnv = process.env): HyperframesCommand {
  const local = path.join(engineDir, 'node_modules', '.bin', 'hyperframes')
  if (existsSync(local)) {
    const version = readJson(path.join(engineDir, 'node_modules', 'hyperframes', 'package.json'))?.version
    return {
      ok: true,
      command: [local],
      label: copyOf(renderEngineCopy).projectHf(typeof version === 'string' ? ` ${version}` : ''),
      downloads: false,
    }
  }
  const version = declaredCliVersion(readJson(path.join(engineDir, 'package.json')))
  if (version) {
    const npx = findOnPath('npx', env)
    if (!npx)
      return {
        ok: false,
        message: copyOf(renderEngineCopy).noNpx(version),
      }
    return {
      ok: true,
      command: [npx, '--yes', `hyperframes@${version}`],
      label: copyOf(renderEngineCopy).npxVersion(version),
      downloads: true,
    }
  }
  const global = findOnPath('hyperframes', env)
  if (global) return { ok: true, command: [global], label: copyOf(renderEngineCopy).globalHf(global), downloads: false }
  return {
    ok: false,
    message: copyOf(renderEngineCopy).noHf,
  }
}

export function remotionReady(repoDir: string, project: EngineProject): RemotionReady {
  const described = describeRepo(repoDir, project.dir)
  if (!described.ok) return { ok: false, message: described.problem.message }
  const { layout } = described
  const anchors = [
    path.join(layout.remotionDir, 'node_modules', '@remotion', 'cli', 'package.json'),
    path.join(layout.remotionDir, 'package.json'),
  ]
  for (const anchor of anchors) {
    try {
      const load = createRequire(realpathSync(anchor))
      load.resolve('@remotion/bundler')
      const pkg = load.resolve('@remotion/renderer/package.json')
      const version = readJson(pkg)?.version
      return { ok: true, layout, version: typeof version === 'string' ? version : '?' }
    } catch {}
  }
  const manager = detectPackageManager(layout)
  return {
    ok: false,
    message: copyOf(renderEngineCopy).notInstalled(engineDirLabel(project.dir), manager),
  }
}

function attribute(html: string, name: string) {
  const match = new RegExp(`\\s${name}\\s*=\\s*["']([^"']+)["']`).exec(html)
  return match ? Number(match[1]) : null
}

export function hyperframesRoot(engineDir: string): RenderComposition | null {
  let html: string
  try {
    html = readFileSync(path.join(engineDir, HYPERFRAMES_ENTRY), 'utf8')
  } catch {
    return null
  }
  const width = attribute(html, 'data-width')
  const height = attribute(html, 'data-height')
  if (!width || !height) return null
  const fps = attribute(html, 'data-fps') || 30
  const duration = attribute(html, 'data-duration') ?? 0
  return { id: HYPERFRAMES_ENTRY, width, height, fps, durationInFrames: Math.round(duration * fps) }
}

const DOWNLOAD_NOTES = {
  remotion: (): string => copyOf(renderEngineCopy).remotionDownload,
  hyperframes: (): string => copyOf(renderEngineCopy).npxDownload,
  hyperframesLocal: (): string => copyOf(renderEngineCopy).hfDownload,
}

export function targetInfo(
  repoDir: string,
  project: EngineProject,
  env: NodeJS.ProcessEnv = process.env,
): RenderTargetInfo {
  const engineDir = path.join(repoDir, project.dir)
  const outDir = path.posix.join(project.dir, RENDER_OUT_DIR)
  if (project.engine === 'remotion') {
    const ready = remotionReady(repoDir, project)
    return {
      ...project,
      outDir,
      canChangeFps: false,
      runner: ready.ok ? copyOf(renderEngineCopy).projectRemotion(ready.version) : null,
      network: DOWNLOAD_NOTES.remotion(),
      problem: ready.ok ? null : ready.message,
    }
  }
  const command = hyperframesCommand(engineDir, env)
  return {
    ...project,
    outDir,
    canChangeFps: true,
    runner: command.ok ? command.label : null,
    network: command.ok && command.downloads ? DOWNLOAD_NOTES.hyperframes() : DOWNLOAD_NOTES.hyperframesLocal(),
    problem: command.ok ? null : command.message,
  }
}

export function targetLabel(project: Pick<EngineProject, 'engine' | 'dir'>) {
  return copyOf(renderEngineCopy).dirEngine(engineDirLabel(project.dir), ENGINE_NAMES[project.engine])
}
