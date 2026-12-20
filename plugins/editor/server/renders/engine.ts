import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import {
  copyOf,
  ENGINE_NAMES,
  type EngineProject,
  engineDirLabel,
  engineProjectSlug,
  HYPERFRAMES_ENTRY,
  listSeparator,
} from '@dfs/contracts'
import { findExecutable } from '@dfs/contracts/process'
import { resolutionChoices, resolutionLabel } from '../../shared/render-settings.ts'
import type { RenderComposition, RenderSettings, RenderTargetInfo, StartRenderRequest } from '../../shared/renders.ts'
import { RENDER_OUT_DIR } from '../../shared/renders.ts'
import { renderEngineCopy } from '../copy/renders/engine.ts'
import { renderManagerCopy } from '../copy/renders/manager.ts'
import { projectRemotion } from '../remotion-bundle.ts'
import { describeRepo, detectPackageManager, type RepoLayout } from '../repo.ts'
import { hyperframesArgs } from './engine-args.ts'
import type { EngineJob } from './job.ts'

const PINNED = /(?<![\w@/.-])hyperframes@(\d+\.\d+\.\d+[\w.+-]*)/g
const EXACT = /^[\^~]?(\d+\.\d+\.\d+[\w.+-]*)$/

export type HyperframesCommand =
  | { ok: true; command: string[]; label: string; downloads: boolean }
  | { ok: false; message: string }

export type InstalledHyperframes =
  | { ok: true; bin: string; packageDir: string; version: string | null; label: string }
  | { ok: false; message: string }

export interface RemoteToolchain {
  ok: true
  command: string[]
  label: string
  env: Record<string, string>
  notes: string
}

export type BrowserFinder = (env: NodeJS.ProcessEnv, platform: NodeJS.Platform, pinned: string | null) => string | null

export type RemoteToolchainResult = RemoteToolchain | { ok: false; message: string }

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
  return findExecutable(name, { env })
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

function packageVersion(dir: string) {
  const version = readJson(path.join(dir, 'package.json'))?.version
  return typeof version === 'string' ? version : null
}

function packageBin(dir: string) {
  const bin = readJson(path.join(dir, 'package.json'))?.bin
  const file = typeof bin === 'string' ? bin : (bin as Record<string, unknown> | undefined)?.hyperframes
  return typeof file === 'string' && existsSync(path.join(dir, file)) ? path.join(dir, file) : null
}

function homeOf(env: NodeJS.ProcessEnv) {
  return env.HOME || env.USERPROFILE || homedir()
}

function npxCacheDir(env: NodeJS.ProcessEnv, platform: NodeJS.Platform) {
  if (env.npm_config_cache) return path.join(env.npm_config_cache, '_npx')
  if (platform === 'win32' && env.LOCALAPPDATA) return path.join(env.LOCALAPPDATA, 'npm-cache', '_npx')
  return path.join(homeOf(env), '.npm', '_npx')
}

function listDir(dir: string) {
  try {
    return readdirSync(dir)
  } catch {
    return []
  }
}

function cachedHyperframes(version: string, env: NodeJS.ProcessEnv, platform: NodeJS.Platform) {
  const root = npxCacheDir(env, platform)
  for (const entry of listDir(root)) {
    const dir = path.join(root, entry, 'node_modules', 'hyperframes')
    if (packageVersion(dir) !== version) continue
    const bin = packageBin(dir)
    if (bin) return { dir, bin }
  }
  return null
}

function globalPackage(executable: string) {
  const starts = [path.join(path.dirname(executable), 'node_modules', 'hyperframes')]
  try {
    let dir = path.dirname(realpathSync(executable))
    for (let depth = 0; depth < 6; depth++) {
      starts.push(dir)
      dir = path.dirname(dir)
    }
  } catch {}
  for (const dir of starts) {
    if (readJson(path.join(dir, 'package.json'))?.name === 'hyperframes') return dir
  }
  return null
}

export function installedHyperframes(
  engineDir: string,
  machine: string,
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): InstalledHyperframes {
  const say = copyOf(renderEngineCopy)
  const localDir = path.join(engineDir, 'node_modules', 'hyperframes')
  if (existsSync(path.join(engineDir, 'node_modules', '.bin', 'hyperframes'))) {
    const bin = packageBin(localDir)
    const version = packageVersion(localDir)
    if (bin) return { ok: true, bin, packageDir: localDir, version, label: say.projectHf(version ? ` ${version}` : '') }
  }
  const pinned = declaredCliVersion(readJson(path.join(engineDir, 'package.json')))
  if (pinned) {
    const cached = cachedHyperframes(pinned, env, platform)
    if (cached)
      return { ok: true, bin: cached.bin, packageDir: cached.dir, version: pinned, label: say.cachedHf(pinned) }
  }
  const global = findOnPath('hyperframes', env)
  const globalDir = global ? globalPackage(global) : null
  const globalBin = globalDir ? packageBin(globalDir) : null
  if (global && globalDir && globalBin) {
    const version = packageVersion(globalDir)
    if (!pinned || version === pinned)
      return { ok: true, bin: globalBin, packageDir: globalDir, version, label: say.globalHf(global) }
    return { ok: false, message: say.remoteHfVersion(machine, pinned, version ?? '?') }
  }
  return { ok: false, message: say.remoteNoHf(machine, pinned ?? '') }
}

export function pinnedChromeOf(packageDir: string) {
  const dist = path.join(packageDir, 'dist')
  for (const name of listDir(dist)) {
    if (!name.endsWith('.js')) continue
    let text: string
    try {
      text = readFileSync(path.join(dist, name), 'utf8')
    } catch {
      continue
    }
    const found = /\bCHROME_VERSION\s*=\s*"(\d+(?:\.\d+){1,3})"/.exec(text)
    if (found?.[1]) return found[1]
  }
  return null
}

function configuredTool(env: NodeJS.ProcessEnv, name: string, variable: string) {
  const value = env[variable]
  if (value) return existsSync(value) ? value : null
  return findOnPath(name, env)
}

export function remoteToolchain(
  engineDir: string,
  machine: string,
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
  findBrowser: BrowserFinder = findRenderBrowser,
): RemoteToolchainResult {
  const say = copyOf(renderEngineCopy)
  const installed = installedHyperframes(engineDir, machine, env, platform)
  if (!installed.ok) return installed
  const node = findOnPath('node', env)
  if (!node) return { ok: false, message: say.remoteNoNode(machine) }
  const chrome = pinnedChromeOf(installed.packageDir)
  const browser = findBrowser(env, platform, chrome)
  if (!browser) return { ok: false, message: say.remoteNoBrowser(machine, chrome ?? '') }
  const ffmpeg = configuredTool(env, 'ffmpeg', 'HYPERFRAMES_FFMPEG_PATH')
  const ffprobe = configuredTool(env, 'ffprobe', 'HYPERFRAMES_FFPROBE_PATH')
  if (!ffmpeg || !ffprobe) return { ok: false, message: say.remoteNoFfmpeg(machine) }
  return {
    ok: true,
    command: [node, installed.bin],
    label: installed.label,
    env: {
      HYPERFRAMES_BROWSER_PATH: browser,
      HYPERFRAMES_FFMPEG_PATH: ffmpeg,
      HYPERFRAMES_FFPROBE_PATH: ffprobe,
      HYPERFRAMES_NO_UPDATE_CHECK: '1',
      HYPERFRAMES_NO_TELEMETRY: '1',
      DO_NOT_TRACK: '1',
      npm_config_offline: 'true',
    },
    notes: say.remoteNotes({
      hyperframes: installed.version ?? '?',
      hyperframesPath: installed.bin,
      node,
      chrome: chrome ?? '',
      chromePath: browser,
      ffmpeg,
    }),
  }
}

const BROWSER_ENV = ['HYPERFRAMES_BROWSER_PATH', 'PRODUCER_HEADLESS_SHELL_PATH']

function systemChromes(env: NodeJS.ProcessEnv, platform: NodeJS.Platform) {
  if (platform === 'darwin') return ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome']
  if (platform === 'win32')
    return [
      path.win32.join(
        env.ProgramW6432 ?? env.PROGRAMFILES ?? 'C:\\Program Files',
        'Google',
        'Chrome',
        'Application',
        'chrome.exe',
      ),
      path.win32.join(
        env['PROGRAMFILES(X86)'] ?? 'C:\\Program Files (x86)',
        'Google',
        'Chrome',
        'Application',
        'chrome.exe',
      ),
      ...(env.LOCALAPPDATA ? [path.win32.join(env.LOCALAPPDATA, 'Google', 'Chrome', 'Application', 'chrome.exe')] : []),
    ]
  if (platform !== 'linux') return []
  return ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser']
}

export function findRenderBrowser(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
  pinned: string | null = null,
): string | null {
  for (const name of BROWSER_ENV) {
    const value = env[name]
    if (value && existsSync(value)) return value
  }
  const home = homeOf(env)
  const shell = platform === 'win32' ? 'chrome-headless-shell.exe' : 'chrome-headless-shell'
  const caches = [
    path.join(
      env.HYPERFRAMES_CACHE_DIR ? path.resolve(env.HYPERFRAMES_CACHE_DIR) : path.join(home, '.cache', 'hyperframes'),
      'chrome',
      'chrome-headless-shell',
    ),
    path.join(home, '.cache', 'puppeteer', 'chrome-headless-shell'),
  ]
  for (const cache of caches)
    for (const version of listDir(cache)
      .filter((name) => !pinned || name === pinned || name.endsWith(`-${pinned}`))
      .sort(compareVersions)
      .reverse())
      for (const build of listDir(path.join(cache, version))) {
        const file = path.join(cache, version, build, shell)
        if (existsSync(file)) return file
      }
  for (const file of systemChromes(env, platform)) if (existsSync(file)) return file
  return findOnPath('google-chrome', env) ?? findOnPath('chromium', env)
}

export function remotionReady(repoDir: string, project: EngineProject): RemotionReady {
  const described = describeRepo(repoDir, project.dir)
  if (!described.ok) return { ok: false, message: described.problem.message }
  const { layout } = described
  const version = projectRemotion(layout.remotionDir, (load) => {
    const pkg = readJson(load.resolve('@remotion/renderer/package.json'))
    if (!pkg || !existsSync(load.resolve('@remotion/bundler')) || !existsSync(load.resolve('@remotion/renderer')))
      return null
    return typeof pkg.version === 'string' ? pkg.version : '?'
  })
  if (version !== null) return { ok: true, layout, version }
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

export function resolveTarget(repoDir: string, project: EngineProject, env: NodeJS.ProcessEnv = process.env) {
  const outDir = path.posix.join(project.dir, RENDER_OUT_DIR)
  const copy = copyOf(renderEngineCopy)
  if (project.engine === 'remotion') {
    const ready = remotionReady(repoDir, project)
    const info: RenderTargetInfo = {
      ...project,
      outDir,
      canChangeFps: false,
      runner: ready.ok ? copy.projectRemotion(ready.version) : null,
      network: copy.remotionDownload,
      problem: ready.ok ? null : ready.message,
    }
    return { info, remotion: ready }
  }
  const command = hyperframesCommand(path.join(repoDir, project.dir), env)
  const info: RenderTargetInfo = {
    ...project,
    outDir,
    canChangeFps: true,
    runner: command.ok ? command.label : null,
    network: command.ok && command.downloads ? copy.npxDownload : copy.hfDownload,
    problem: command.ok ? null : command.message,
  }
  return { info, hyperframes: command }
}

export function targetLabel(project: Pick<EngineProject, 'engine' | 'dir'>) {
  return copyOf(renderEngineCopy).dirEngine(engineDirLabel(project.dir), ENGINE_NAMES[project.engine])
}

function hyperframesPreset(engineDir: string, settings: RenderSettings): { preset: string | null } | string {
  if (settings.resolution === null) return { preset: null }
  const size = hyperframesRoot(engineDir)
  if (!size) return copyOf(renderManagerCopy).hfSizeFailed(HYPERFRAMES_ENTRY)
  if (Math.min(size.width, size.height) === settings.resolution) return { preset: null }
  const choices = resolutionChoices('hyperframes', size)
  const choice = choices.find((entry) => entry.value === settings.resolution)
  if (choice) return { preset: choice.preset }
  const offered = choices.map((entry) => resolutionLabel(entry.value))
  return copyOf(renderManagerCopy).sizeUnsupported(
    size.width,
    size.height,
    resolutionLabel(settings.resolution),
    offered.join(listSeparator()),
  )
}

export function prepareRender(
  target: ReturnType<typeof resolveTarget>,
  request: StartRenderRequest,
  engineDir: string,
  cacheDir: string,
  remote: { machine: string; env: NodeJS.ProcessEnv; findBrowser?: BrowserFinder } | null,
) {
  const settings = target.info.canChangeFps ? request.settings : { ...request.settings, fps: null }
  if (target.remotion) {
    const ready = target.remotion
    if (!ready.ok) return ready.message
    const composition = request.composition.trim()
    if (!composition || composition.length > 200 || /[\0\r\n/]/.test(composition))
      return copyOf(renderManagerCopy).pickComposition
    const { entryFile, publicDir } = ready.layout
    const webpackCacheDir = path.join(cacheDir, 'render-webpack', engineProjectSlug(target.info.dir))
    return {
      composition,
      settings,
      publicDir,
      remoteCommand: null,
      runner: (): EngineJob => ({
        engine: 'remotion',
        remotion: { entryFile, publicDir, webpackCacheDir },
      }),
    }
  }
  const remoteCommand =
    remote && remoteToolchain(engineDir, remote.machine, remote.env, process.platform, remote.findBrowser)
  if (remoteCommand && !remoteCommand.ok) return remoteCommand.message
  const command = remoteCommand ?? target.hyperframes
  if (!command.ok) return command.message
  const preset = hyperframesPreset(engineDir, settings)
  if (typeof preset === 'string') return preset
  return {
    composition: HYPERFRAMES_ENTRY,
    settings,
    remoteCommand,
    runner: (source: string, output: string): EngineJob => ({
      engine: 'hyperframes',
      hyperframes: { command: command.command, args: hyperframesArgs(source, output, settings, preset.preset) },
    }),
  }
}
