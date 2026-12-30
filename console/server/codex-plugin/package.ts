import { ambientLanguage, copyOf } from '@dfs/contracts'
import { codexPluginCopy } from '../copy/codex-plugin.ts'
import { sha256 } from '../hash.ts'
import { pluginSkills } from './skills.ts'

export const MARKETPLACE = 'dfs-console-local'
export const PLUGIN = 'dfs-console'
export const PLUGIN_ROOT = `plugins/${PLUGIN}`
export const PACKAGE_PARTS = ['.agents', 'plugins'] as const
export const MARKETPLACE_FILE = '.agents/plugins/marketplace.json'
export const PLUGIN_VERSION_ENV = 'DFS_CODEX_PLUGIN_VERSION'
const SKILL_FILE = /^skills\/[a-z0-9-]+\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_.-]+$/

export interface PluginCommand {
  command: string
  args: string[]
  env?: Record<string, string>
  env_vars?: string[]
}

export interface PluginPackage {
  version: string
  files: Record<string, string>
}

export interface Registration {
  dir: string | null
  enabled: boolean
  version: string | null
}

const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`

export function packageVersion(release: string, files: Record<string, string>) {
  return `${release}+${sha256(JSON.stringify(files)).slice(0, 12)}`
}

export function pluginPackage(
  server: PluginCommand,
  release: string,
  skills: Record<string, string> = pluginSkills(ambientLanguage()),
): PluginPackage {
  const copy = copyOf(codexPluginCopy)
  const root = PLUGIN_ROOT
  const paths = Object.keys(skills)
  for (const path of paths) if (!SKILL_FILE.test(path) || path.includes('..')) throw new Error(path)
  const build = (version: string): Record<string, string> => ({
    [MARKETPLACE_FILE]: json({
      name: MARKETPLACE,
      interface: { displayName: copy.title },
      plugins: [
        {
          name: PLUGIN,
          source: { source: 'local', path: `./${root}` },
          policy: { installation: 'AVAILABLE', authentication: 'ON_INSTALL' },
          category: 'Productivity',
        },
      ],
    }),
    [`${root}/.codex-plugin/plugin.json`]: json({
      name: PLUGIN,
      version,
      description: copy.description,
      ...(paths.length ? { skills: './skills/' } : {}),
      mcpServers: './.mcp.json',
      interface: { displayName: copy.title, shortDescription: copy.short, category: 'Productivity' },
    }),
    [`${root}/.mcp.json`]: json({
      mcpServers: { [PLUGIN]: { ...server, env: { ...server.env, [PLUGIN_VERSION_ENV]: version } } },
    }),
    ...Object.fromEntries(paths.map((path) => [`${root}/${path}`, skills[path] ?? ''])),
  })
  const version = packageVersion(release, build(release))
  return { version, files: build(version) }
}
