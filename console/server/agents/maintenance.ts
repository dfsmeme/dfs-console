import { realpathSync } from 'node:fs'
import { basename, join } from 'node:path'
import { bothOf, copyOf, type LocalizedText, localized } from '@dfs/contracts'
import { NPM_PACKAGES } from '@dfs/contracts/desktop'
import type { ProviderId, ProviderVersionAdvisory } from '../../shared/api.ts'
import { maintenanceCopy } from '../copy/agents/maintenance.ts'

type Env = Record<string, string | undefined>

export type InstallMethod =
  | 'mise'
  | 'nix'
  | 'native'
  | 'bun'
  | 'pnpm'
  | 'yarn'
  | 'volta'
  | 'npm'
  | 'homebrew'
  | 'unknown'

export const INSTALL_METHOD_NAMES: Record<InstallMethod, LocalizedText> = {
  mise: 'mise',
  nix: 'Nix',
  native: bothOf(maintenanceCopy, 'official'),
  bun: bothOf(maintenanceCopy, 'bun'),
  pnpm: bothOf(maintenanceCopy, 'pnpm'),
  yarn: bothOf(maintenanceCopy, 'yarn'),
  volta: 'Volta',
  npm: bothOf(maintenanceCopy, 'npm'),
  homebrew: 'Homebrew',
  unknown: bothOf(maintenanceCopy, 'unknown'),
}

export const UPDATE_CHANNELS = ['latest', 'stable'] as const
export type UpdateChannel = (typeof UPDATE_CHANNELS)[number]

export type LatestSource =
  | { kind: 'claude-native'; channel: UpdateChannel }
  | { kind: 'codex-native' }
  | { kind: 'npm'; packageName: string; tag: string }

export interface UpdateCommand {
  executable: string
  args: string[]
  env: Env
}

export interface UpdatePlan {
  method: InstallMethod
  command: UpdateCommand | null
  display: string | null
  automatic: boolean
  latest: LatestSource
}

export interface InstallPaths {
  resolved: string
  real: string
}

export function normalizeCommandPath(path: string) {
  return path.replaceAll('\\', '/').toLowerCase()
}

function quoteWord(word: string) {
  return /^[\w./:@=+-]+$/.test(word) ? word : `'${word.replaceAll("'", "'\\''")}'`
}

export function displayCommand(executable: string, args: readonly string[]) {
  return [executable, ...args].map(quoteWord).join(' ')
}

export function npmGlobalPrefix(realPath: string, packageName: string) {
  const slashPath = realPath.replaceAll('\\', '/')
  const normalized = slashPath.toLowerCase()
  const segment = `/lib/node_modules/${packageName.toLowerCase()}/`
  const index = normalized.lastIndexOf(segment)
  if (index < 0 || normalized.slice(0, index).includes('/node_modules/')) return null
  return index === 0 ? '/' : slashPath.slice(0, index)
}

export function desktopNpmPrefix(path: string, provider: ProviderId) {
  const file = path.replaceAll('\\', '/')
  const suffix = file.toLowerCase().endsWith('.cmd') ? `/${provider}.cmd` : `/bin/${provider}`
  const home = process.env.DFS_CONSOLE_HOME?.replaceAll('\\', '/')
  if (!home) return null
  const prefix = `${home}/tools/${provider}`
  return file === prefix + suffix ? prefix : null
}

export function homebrewOwner(realPath: string): { kind: 'formula' | 'cask'; name: string } | null {
  const match = /\/(cellar|caskroom)\/([^/]+)\/[^/]+\//i.exec(realPath.replaceAll('\\', '/'))
  if (!match) return null
  return { kind: (match[1] as string).toLowerCase() === 'caskroom' ? 'cask' : 'formula', name: match[2] as string }
}

function isMise(path: string) {
  const normalized = normalizeCommandPath(path)
  return (
    (normalized.includes('/mise/installs/') && !normalized.includes('/mise/installs/node/')) ||
    normalized.includes('/mise/shims/')
  )
}

function isClaudeNative(path: string) {
  const normalized = normalizeCommandPath(path)
  return normalized.includes('/.local/share/claude/') || normalized.includes('/claude/versions/')
}

export function codexStandaloneHome(path: string) {
  const slashPath = path.replaceAll('\\', '/')
  const match = /^(.*)\/packages\/standalone\//i.exec(slashPath)
  if (!match) return null
  const home = match[1] as string
  return home === '' ? '/' : home
}

function isPnpm(path: string) {
  const normalized = normalizeCommandPath(path)
  return (
    normalized.includes('/.local/share/pnpm/') ||
    normalized.includes('/library/pnpm/') ||
    normalized.includes('/pnpm/global/')
  )
}

function isYarn(path: string) {
  return /\/yarn\/(?:data\/)?global\/node_modules\//.test(normalizeCommandPath(path))
}

export interface ResolvePlanOptions {
  provider: ProviderId
  paths: InstallPaths
  env: Env
  pnpmVersion?: string | null
  channel?: UpdateChannel
}

function compareParts(left: string, right: string) {
  const a = left.split('.').map(Number)
  const b = right.split('.').map(Number)
  for (let index = 0; index < 3; index++) {
    const diff = (a[index] ?? 0) - (b[index] ?? 0)
    if (diff) return diff
  }
  return 0
}

export function compareVersions(left: string, right: string) {
  const a = /\d+\.\d+\.\d+/.exec(left)?.[0]
  const b = /\d+\.\d+\.\d+/.exec(right)?.[0]
  if (!a || !b) return 0
  return compareParts(a, b)
}

export function resolveUpdatePlan({
  provider,
  paths,
  env,
  pnpmVersion,
  channel = 'latest',
}: ResolvePlanOptions): UpdatePlan {
  const packageName = provider === 'antigravity' ? provider : NPM_PACKAGES[provider]
  const tag = provider === 'claude' ? channel : 'latest'
  const spec = `${packageName}@${tag}`
  const npmLatest: LatestSource = { kind: 'npm', packageName, tag }
  const candidates = [paths.resolved, paths.real]
  const run = (
    method: InstallMethod,
    executable: string,
    args: string[],
    extraEnv: Env = {},
    shown = executable,
  ): UpdatePlan => ({
    method,
    command: { executable, args, env: { ...env, ...extraEnv } },
    display: displayCommand(shown, args),
    automatic: true,
    latest: npmLatest,
  })
  const manual = (method: InstallMethod, display: string | null): UpdatePlan => ({
    method,
    command: null,
    display,
    automatic: false,
    latest: npmLatest,
  })
  if (candidates.some(isMise)) return manual('mise', `mise upgrade ${provider}`)
  if (candidates.some((path) => normalizeCommandPath(path).startsWith('/nix/store/'))) return manual('nix', null)
  const npmPrefix = npmGlobalPrefix(paths.real, packageName) ?? desktopNpmPrefix(paths.resolved, provider)
  if (provider === 'claude' && candidates.some(isClaudeNative) && !npmPrefix) {
    return { ...run('native', paths.resolved, ['update']), latest: { kind: 'claude-native', channel } }
  }
  if (provider === 'codex' && !npmPrefix) {
    const home = codexStandaloneHome(paths.real) ?? codexStandaloneHome(paths.resolved)
    if (home)
      return { ...run('native', paths.resolved, ['update'], { CODEX_HOME: home }), latest: { kind: 'codex-native' } }
  }
  if (candidates.some((path) => normalizeCommandPath(path).includes('/.bun/bin/'))) {
    return run('bun', 'bun', ['i', '-g', spec])
  }
  if (candidates.some(isPnpm)) {
    const allowBuild = pnpmVersion && compareParts(pnpmVersion, '10.4.0') >= 0 ? [`--allow-build=${packageName}`] : []
    return run('pnpm', 'pnpm', ['add', '-g', ...allowBuild, spec])
  }
  if (candidates.some(isYarn)) return run('yarn', 'yarn', ['global', 'add', spec])
  if (/^volta-shim(?:\.exe)?$/.test(basename(normalizeCommandPath(paths.real)))) {
    return run('volta', 'volta', ['install', spec])
  }
  if (npmPrefix) {
    return run('npm', 'npm', ['install', '-g', '--prefix', npmPrefix, `--allow-scripts=${packageName}`, spec])
  }
  const brew = homebrewOwner(paths.real)
  if (brew) {
    const prefix = paths.real.replaceAll('\\', '/').split(/\/(?:Cellar|Caskroom)\//i)[0] as string
    const args = brew.kind === 'cask' ? ['upgrade', '--cask', brew.name] : ['upgrade', brew.name]
    return run('homebrew', join(prefix, 'bin', 'brew'), args, {}, 'brew')
  }
  return manual('unknown', null)
}

export function installPaths(executable: string): InstallPaths {
  let real = executable
  try {
    real = realpathSync(executable)
  } catch {}
  return { resolved: executable, real }
}

export type FetchText = (url: string, timeoutMs: number) => Promise<string | null>

export const fetchText: FetchText = async (url, timeoutMs) => {
  try {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: { accept: 'application/json, text/plain' },
    })
    if (!response.ok) return null
    return await response.text()
  } catch {
    return null
  }
}

const LATEST_TIMEOUT_MS = 4_000
const LATEST_TTL_MS = 60 * 60 * 1000

export function latestUrl(source: LatestSource) {
  switch (source.kind) {
    case 'claude-native':
      return `https://downloads.claude.ai/claude-code-releases/${source.channel}`
    case 'codex-native':
      return 'https://releases.openai.com/codex/channels/latest'
    case 'npm':
      return `https://registry.npmjs.org/${source.packageName.replace('/', '%2F')}/${source.tag}`
  }
}

export function parseLatest(source: LatestSource, body: string): string | null {
  const text = body.trim()
  if (source.kind === 'claude-native') return /^\d+\.\d+\.\d+$/.test(text) ? text : null
  try {
    const parsed = JSON.parse(text) as { tag_name?: unknown; version?: unknown }
    const raw = source.kind === 'codex-native' ? parsed.tag_name : parsed.version
    return typeof raw === 'string' ? (/\d+\.\d+\.\d+(?:-[\w.]+)?/.exec(raw)?.[0] ?? null) : null
  } catch {
    return null
  }
}

export class LatestVersions {
  readonly #fetch: FetchText
  readonly #now: () => number
  readonly #cache = new Map<string, { at: number; value: Promise<string | null> }>()

  constructor({ fetch = fetchText, now = Date.now }: { fetch?: FetchText; now?: () => number } = {}) {
    this.#fetch = fetch
    this.#now = now
  }

  get(source: LatestSource, options: { fresh?: boolean } = {}) {
    const url = latestUrl(source)
    const cached = this.#cache.get(url)
    if (!options.fresh && cached && this.#now() - cached.at < LATEST_TTL_MS) return cached.value
    const value = this.#fetch(url, LATEST_TIMEOUT_MS).then((body) => (body ? parseLatest(source, body) : null))
    this.#cache.set(url, { at: this.#now(), value })
    return value
  }
}

export function versionAdvisory(
  plan: UpdatePlan,
  current: string | null,
  latest: string | null,
): ProviderVersionAdvisory {
  const behind = Boolean(current && latest && compareVersions(current, latest) < 0)
  return {
    status: !current || !latest ? 'unknown' : behind ? 'behind' : 'current',
    latestVersion: latest,
    method: localized(INSTALL_METHOD_NAMES[plan.method]),
    command: plan.display,
    canUpdate: plan.automatic,
    message: behind
      ? plan.automatic
        ? copyOf(maintenanceCopy).updateNow(latest)
        : plan.display
          ? copyOf(maintenanceCopy).updateWith(latest, localized(INSTALL_METHOD_NAMES[plan.method]))
          : copyOf(maintenanceCopy).updateManually(latest)
      : null,
  }
}
