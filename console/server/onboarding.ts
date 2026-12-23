import { existsSync } from 'node:fs'
import { basename } from 'node:path'
import { bothOf, copyOf } from '@dfs/contracts'
import { AGENT_TOOLS, type ToolChecks, type ToolState } from '@dfs/contracts/desktop'
import { execFileCommand, findExecutable } from '@dfs/contracts/process'
import type { OnboardingItem, OnboardingLink, OnboardingReport, ProviderId, ProviderStatus } from '../shared/api.ts'
import { onboardingCopy } from './copy/onboarding.ts'
import type { Database } from './db.ts'

export const ONBOARDING_SEEN_KEY = 'onboardingSeen'

const PROBE_TIMEOUT_MS = 5000

type ProbeResult = string | null | { issue: 'permission' | 'broken' }
export type ProbeCommand = (command: string, args: string[]) => Promise<ProbeResult>

export function probeCommand(env: NodeJS.ProcessEnv = process.env): ProbeCommand {
  return (command, args) =>
    new Promise((resolve) => {
      const executable = findExecutable(command, { env })
      if (!executable)
        return resolve(findExecutable(command, { env, isExecutable: existsSync }) ? { issue: 'permission' } : null)
      if (
        process.platform === 'darwin' &&
        executable === '/usr/bin/git' &&
        !existsSync('/Library/Developer/CommandLineTools/usr/bin/git') &&
        !existsSync('/Applications/Xcode.app')
      )
        return resolve(null)
      execFileCommand(
        executable,
        args,
        { env: args[0] === 'version' ? { ...env, TAILSCALE_BE_CLI: '1' } : env, timeout: PROBE_TIMEOUT_MS },
        (error, stdout, stderr) => {
          if (error)
            return resolve({ issue: error.code === 'EACCES' || error.code === 'EPERM' ? 'permission' : 'broken' })
          resolve(`${stdout}\n${stderr}`.trim())
        },
      )
    })
}

const VERSION = /\d+\.\d+(?:\.\d+)?/

export function versionOf(output: string | null) {
  if (output === null) return null
  return VERSION.exec(output)?.[0] ?? null
}

export const ONBOARDING_LINKS = {
  git: { label: bothOf(onboardingCopy, 'gitSite'), url: 'https://git-scm.com/downloads' },
  node: { label: bothOf(onboardingCopy, 'nodeSite'), url: 'https://nodejs.org/zh-cn/download' },
  claude: { label: 'Claude Code', url: 'https://code.claude.com/docs/en/setup' },
  codex: { label: 'Codex', url: 'https://developers.openai.com/codex/cli' },
  antigravity: { label: 'Antigravity', url: 'https://antigravity.google/docs/cli' },
  pi: { label: 'Pi', url: 'https://pi.dev' },
  tailscale: { label: bothOf(onboardingCopy, 'tailscaleSite'), url: 'https://tailscale.com/download' },
  ffmpeg: { label: bothOf(onboardingCopy, 'ffmpegSite'), url: 'https://ffmpeg.org/download.html' },
  browser: { label: bothOf(onboardingCopy, 'browserSite'), url: 'https://www.google.com/chrome/' },
} satisfies Record<string, OnboardingLink>

function windows(platform: NodeJS.Platform) {
  return platform === 'win32'
}

function gitItem(version: string | null, platform: NodeJS.Platform): OnboardingItem {
  return {
    id: 'git',
    name: 'git',
    optional: false,
    ok: version !== null,
    found: version === null ? null : `git ${version}`,
    missing: windows(platform) ? copyOf(onboardingCopy).noGitWindows : copyOf(onboardingCopy).noGit,
    links: [ONBOARDING_LINKS.git],
  }
}

export const NODE_MINIMUM = [22, 19] as const

export function nodeTooOld(version: string) {
  const [major = 0, minor = 0] = version.split('.').map(Number)
  return major < NODE_MINIMUM[0] || (major === NODE_MINIMUM[0] && minor < NODE_MINIMUM[1])
}

function nodeItem(version: string | null, platform: NodeJS.Platform): OnboardingItem {
  const old = version !== null && nodeTooOld(version)
  const minimum = NODE_MINIMUM.join('.')
  return {
    id: 'node',
    name: 'Node.js',
    optional: false,
    ok: version !== null && !old,
    found: version === null ? null : `Node.js ${version}`,
    missing: windows(platform)
      ? old
        ? copyOf(onboardingCopy).oldNodeWindows(version, minimum)
        : copyOf(onboardingCopy).noNodeWindows
      : old
        ? copyOf(onboardingCopy).oldNode(version, minimum)
        : copyOf(onboardingCopy).noNode,
    links: [ONBOARDING_LINKS.node],
  }
}

function npmItem(version: string | null, nodeFound: boolean): OnboardingItem {
  return {
    id: 'npm',
    name: copyOf(onboardingCopy).npm,
    optional: false,
    ok: version !== null,
    found: version === null ? null : `npm ${version}`,
    missing: nodeFound ? copyOf(onboardingCopy).nodeNoNpm : copyOf(onboardingCopy).noNpm,
    links: [ONBOARDING_LINKS.node],
  }
}

export const FFMPEG_INSTALL: Partial<Record<NodeJS.Platform, string>> = {
  win32: 'winget install Gyan.FFmpeg',
  darwin: 'brew install ffmpeg',
  linux: 'sudo apt install ffmpeg',
}

function ffmpegItem(version: string | null, platform: NodeJS.Platform): OnboardingItem {
  return {
    id: 'ffmpeg',
    name: 'ffmpeg',
    optional: false,
    ok: version !== null,
    found: version === null ? null : `ffmpeg ${version}`,
    missing: copyOf(onboardingCopy).noFfmpeg(FFMPEG_INSTALL[platform] ?? FFMPEG_INSTALL.linux),
    links: [ONBOARDING_LINKS.ffmpeg],
  }
}

function browserItem(path: string | null): OnboardingItem {
  return {
    id: 'browser',
    name: copyOf(onboardingCopy).browser,
    optional: false,
    ok: path !== null,
    found: path && basename(path),
    missing: copyOf(onboardingCopy).noBrowser,
    links: [ONBOARDING_LINKS.browser],
  }
}

function assistantItem(providers: ProviderStatus[], tools: ToolChecks): OnboardingItem {
  const enabled = providers.filter((provider) => provider.enabled)
  const installed = enabled.filter(
    (provider) => provider.installed && (!tools[provider.id] || tools[provider.id] === 'ready'),
  )
  const choose = enabled.length === 0
  return {
    id: 'assistant',
    name: copyOf(onboardingCopy).agents,
    optional: choose,
    ok: installed.length > 0,
    found: installed.length
      ? installed
          .map((provider) => [provider.name, provider.version].filter(Boolean).join(' '))
          .join(copyOf(onboardingCopy).separator)
      : null,
    missing: choose ? copyOf(onboardingCopy).chooseAgent : copyOf(onboardingCopy).noAgents,
    links: choose ? [] : AGENT_TOOLS.map((id) => ONBOARDING_LINKS[id]),
  }
}

function tailscaleItem(version: string | null, platform: NodeJS.Platform): OnboardingItem {
  return {
    id: 'tailscale',
    name: 'Tailscale',
    optional: true,
    ok: version !== null,
    found: version === null ? null : `Tailscale ${version}`,
    missing: windows(platform) ? copyOf(onboardingCopy).noTailscaleWindows : copyOf(onboardingCopy).noTailscale,
    links: [ONBOARDING_LINKS.tailscale],
  }
}

export interface OnboardingOptions {
  db: Database
  probe: ProbeCommand
  browser: () => string | null
  providers: (refresh: boolean) => Promise<ProviderStatus[]>
  agentTool?: (provider: ProviderId) => ToolState
  refreshPath?: () => Promise<boolean>
  projectsDir: () => { path: string; problem: string | null }
  now?: () => number
  platform?: NodeJS.Platform
  tailscaleAllowed: boolean
  tailscale?: () => string
}

export class Onboarding {
  readonly #options: OnboardingOptions

  constructor(options: OnboardingOptions) {
    this.#options = options
  }

  seen() {
    const row = this.#options.db.prepare('SELECT value FROM preferences WHERE key = ?').get(ONBOARDING_SEEN_KEY)
    return row !== undefined
  }

  markSeen() {
    this.#options.db
      .prepare('INSERT INTO preferences (key, value) VALUES (?, ?) ON CONFLICT(key) DO NOTHING')
      .run(ONBOARDING_SEEN_KEY, String((this.#options.now ?? Date.now)()))
  }

  async #providers(refresh: boolean) {
    const list = await this.#options.providers(refresh).catch(() => [])
    if (refresh || list.every((provider) => !provider.enabled || provider.installed)) return list
    return this.#options.providers(true).catch(() => list)
  }

  async report(): Promise<OnboardingReport> {
    const { probe, tailscaleAllowed } = this.#options
    const platform = this.#options.platform ?? process.platform
    const pathChanged = (await this.#options.refreshPath?.()) ?? false
    const [git, node, npm, npx, ffmpeg, tailscale, providers] = await Promise.all([
      probe('git', ['--version']),
      probe('node', ['--version']),
      probe('npm', ['--version']),
      probe('npx', ['--version']),
      probe('ffmpeg', ['-version']),
      tailscaleAllowed ? probe(this.#options.tailscale?.() ?? 'tailscale', ['version']) : null,
      this.#providers(pathChanged),
    ])
    const tools: ToolChecks = {}
    const check = (id: keyof ToolChecks, value: ProbeResult) => {
      const version = typeof value === 'string' ? versionOf(value) : null
      tools[id] = version ? 'ready' : value === null ? 'missing' : typeof value === 'object' ? value.issue : 'broken'
      return version
    }
    const nodeVersion = check('node', node)
    if (nodeVersion && nodeTooOld(nodeVersion)) tools.node = 'old'
    const npmVersion = check('npm', npm)
    const npxVersion = check('npx', npx)
    for (const id of AGENT_TOOLS) {
      const state = this.#options.agentTool?.(id)
      const provider = providers.find((item) => item.id === id && item.enabled)
      if (!state) continue
      if (!provider || state === 'missing' || state === 'permission') tools[id] = state
      else if (provider.installed && provider.version) tools[id] = 'ready'
      else tools[id] = state === 'custom' ? 'custom' : 'broken'
    }
    return {
      tools,
      items: [
        gitItem(check('git', git), platform),
        nodeItem(nodeVersion, platform),
        npmItem(npxVersion ? npmVersion : null, nodeVersion !== null),
        ffmpegItem(check('ffmpeg', ffmpeg), platform),
        browserItem(this.#options.browser()),
        assistantItem(providers, tools),
        ...(tailscaleAllowed ? [tailscaleItem(check('tailscale', tailscale), platform)] : []),
      ],
      projectsDir: this.#options.projectsDir(),
      checkedAt: (this.#options.now ?? Date.now)(),
      seen: this.seen(),
    }
  }
}
