import { execFile } from 'node:child_process'
import { bothOf, copyOf } from '@dfs/contracts'
import type { OnboardingItem, OnboardingLink, OnboardingReport, ProviderStatus } from '../shared/api.ts'
import { onboardingCopy } from './copy/onboarding.ts'
import type { Database } from './db.ts'

export const ONBOARDING_SEEN_KEY = 'onboardingSeen'

const PROBE_TIMEOUT_MS = 5000

export type ProbeCommand = (command: string, args: string[]) => Promise<string | null>

export function probeCommand(env: NodeJS.ProcessEnv = process.env): ProbeCommand {
  return (command, args) =>
    new Promise((resolve) => {
      execFile(command, args, { env, timeout: PROBE_TIMEOUT_MS, windowsHide: true }, (error, stdout, stderr) => {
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
} satisfies Record<string, OnboardingLink>

function gitItem(output: string | null): OnboardingItem {
  const version = versionOf(output)
  return {
    id: 'git',
    name: 'git',
    optional: false,
    ok: version !== null,
    found: version === null ? null : `git ${version}`,
    missing: copyOf(onboardingCopy).noGit,
    links: [ONBOARDING_LINKS.git],
  }
}

export const NODE_MINIMUM = [22, 19] as const

export function nodeTooOld(version: string) {
  const [major = 0, minor = 0] = version.split('.').map(Number)
  return major < NODE_MINIMUM[0] || (major === NODE_MINIMUM[0] && minor < NODE_MINIMUM[1])
}

function nodeItem(output: string | null): OnboardingItem {
  const version = versionOf(output)
  const old = version !== null && nodeTooOld(version)
  const minimum = NODE_MINIMUM.join('.')
  return {
    id: 'node',
    name: 'Node.js',
    optional: false,
    ok: version !== null && !old,
    found: version === null ? null : `Node.js ${version}`,
    missing: old ? copyOf(onboardingCopy).oldNode(version, minimum) : copyOf(onboardingCopy).noNode,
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

function assistantItem(providers: ProviderStatus[]): OnboardingItem {
  const installed = providers.filter((provider) => provider.installed)
  return {
    id: 'assistant',
    name: copyOf(onboardingCopy).agents,
    optional: false,
    ok: installed.length > 0,
    found: installed.length
      ? installed
          .map((provider) => [provider.name, provider.version].filter(Boolean).join(' '))
          .join(copyOf(onboardingCopy).separator)
      : null,
    missing: copyOf(onboardingCopy).noAgents,
    links: [ONBOARDING_LINKS.claude, ONBOARDING_LINKS.codex, ONBOARDING_LINKS.antigravity, ONBOARDING_LINKS.pi],
  }
}

function tailscaleItem(output: string | null): OnboardingItem {
  const version = versionOf(output)
  return {
    id: 'tailscale',
    name: 'Tailscale',
    optional: true,
    ok: version !== null,
    found: version === null ? null : `Tailscale ${version}`,
    missing: copyOf(onboardingCopy).noTailscale,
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
    if (refresh || list.some((provider) => provider.installed)) return list
    return this.#options.providers(true).catch(() => list)
  }

  async report(): Promise<OnboardingReport> {
    const { probe } = this.#options
    const pathChanged = (await this.#options.refreshPath?.()) ?? false
    const [git, node, npm, npx, tailscale, providers] = await Promise.all([
      probe('git', ['--version']),
      probe('node', ['--version']),
      probe('npm', ['--version']),
      probe('npx', ['--version']),
      probe('tailscale', ['version']),
      this.#providers(pathChanged),
    ])
    const npmItemValue = npmItem(npx === null ? null : npm, node !== null)
    return {
      items: [gitItem(git), nodeItem(node), npmItemValue, assistantItem(providers), tailscaleItem(tailscale)],
      projectsDir: this.#options.projectsDir(),
      checkedAt: (this.#options.now ?? Date.now)(),
      seen: this.seen(),
    }
  }
}
