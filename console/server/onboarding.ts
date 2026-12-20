import { bothOf, copyOf } from '@dfs/contracts'
import { execFileCommand } from '@dfs/contracts/process'
import type { OnboardingItem, OnboardingLink, OnboardingReport, ProviderStatus } from '../shared/api.ts'
import { onboardingCopy } from './copy/onboarding.ts'
import type { Database } from './db.ts'

export const ONBOARDING_SEEN_KEY = 'onboardingSeen'

const PROBE_TIMEOUT_MS = 5000

export type ProbeCommand = (command: string, args: string[]) => Promise<string | null>

export function probeCommand(env: NodeJS.ProcessEnv = process.env): ProbeCommand {
  return (command, args) =>
    new Promise((resolve) => {
      execFileCommand(command, args, { env, timeout: PROBE_TIMEOUT_MS }, (error, stdout, stderr) => {
        if (error) return resolve(null)
        resolve(`${stdout}\n${stderr}`.trim())
      })
    })
}

const VERSION = /\d+\.\d+(?:\.\d+)?/

export function versionOf(output: string | null) {
  if (output === null) return null
  return VERSION.exec(output)?.[0] ?? output.split('\n')[0]?.trim() ?? ''
}

export const ONBOARDING_LINKS = {
  git: { label: bothOf(onboardingCopy, 'gitSite'), url: 'https://git-scm.com/downloads' },
  node: { label: bothOf(onboardingCopy, 'nodeSite'), url: 'https://nodejs.org/zh-cn/download' },
  claude: { label: 'Claude Code', url: 'https://docs.claude.com/en/docs/claude-code/setup' },
  codex: { label: 'Codex', url: 'https://developers.openai.com/codex/cli' },
  antigravity: { label: 'Antigravity', url: 'https://antigravity.google/docs/cli' },
  pi: { label: 'Pi', url: 'https://pi.dev' },
  tailscale: { label: bothOf(onboardingCopy, 'tailscaleSite'), url: 'https://tailscale.com/download' },
  ffmpeg: { label: bothOf(onboardingCopy, 'ffmpegSite'), url: 'https://ffmpeg.org/download.html' },
} satisfies Record<string, OnboardingLink>

function windows(platform: NodeJS.Platform) {
  return platform === 'win32'
}

function gitItem(output: string | null, platform: NodeJS.Platform): OnboardingItem {
  const version = versionOf(output)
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

function nodeItem(output: string | null, platform: NodeJS.Platform): OnboardingItem {
  const version = versionOf(output)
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

function npmItem(output: string | null, nodeFound: boolean): OnboardingItem {
  const version = versionOf(output)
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

function ffmpegItem(output: string | null, platform: NodeJS.Platform): OnboardingItem {
  const version = versionOf(output)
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

function assistantItem(providers: ProviderStatus[], platform: NodeJS.Platform): OnboardingItem {
  const enabled = providers.filter((provider) => provider.enabled)
  const installed = enabled.filter((provider) => provider.installed)
  const choose = providers.length > 0 && enabled.length === 0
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
    missing: choose
      ? copyOf(onboardingCopy).chooseAgent
      : windows(platform)
        ? copyOf(onboardingCopy).noAgentsWindows
        : copyOf(onboardingCopy).noAgents,
    links: choose
      ? []
      : windows(platform)
        ? [ONBOARDING_LINKS.claude, ONBOARDING_LINKS.codex]
        : [ONBOARDING_LINKS.claude, ONBOARDING_LINKS.codex, ONBOARDING_LINKS.antigravity, ONBOARDING_LINKS.pi],
  }
}

function tailscaleItem(output: string | null, platform: NodeJS.Platform): OnboardingItem {
  const version = versionOf(output)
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
  providers: (refresh: boolean) => Promise<ProviderStatus[]>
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
    if (
      refresh ||
      list.every((provider) => !provider.enabled) ||
      list.some((provider) => provider.enabled && provider.installed)
    )
      return list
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
    const npmItemValue = npmItem(npx === null ? null : npm, node !== null)
    return {
      items: [
        gitItem(git, platform),
        nodeItem(node, platform),
        npmItemValue,
        ffmpegItem(ffmpeg, platform),
        assistantItem(providers, platform),
        ...(tailscaleAllowed ? [tailscaleItem(tailscale, platform)] : []),
      ],
      projectsDir: this.#options.projectsDir(),
      checkedAt: (this.#options.now ?? Date.now)(),
      seen: this.seen(),
    }
  }
}
