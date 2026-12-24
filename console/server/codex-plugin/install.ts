import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { ambientLanguage, copyOf } from '@dfs/contracts'
import { canonicalDir } from '@dfs/contracts/local-console'
import { execFileCommand } from '@dfs/contracts/process'
import { codexPluginCopy } from '../copy/codex-plugin.ts'
import { sha256 } from '../hash.ts'
import { type CodexProgram, codexPrograms } from './find-codex.ts'
import { pluginSkills } from './skills.ts'

export const MARKETPLACE = 'dfs-console-local'
export const PLUGIN = 'dfs-console'
export const PLUGIN_VERSION_ENV = 'DFS_CODEX_PLUGIN_VERSION'
const SELECTOR = `${PLUGIN}@${MARKETPLACE}`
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

const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`

export function pluginPackage(
  server: PluginCommand,
  release: string,
  skills: Record<string, string> = pluginSkills(ambientLanguage()),
): PluginPackage {
  const copy = copyOf(codexPluginCopy)
  const root = `plugins/${PLUGIN}`
  const paths = Object.keys(skills)
  for (const path of paths) if (!SKILL_FILE.test(path) || path.includes('..')) throw new Error(path)
  const build = (version: string): Record<string, string> => ({
    '.agents/plugins/marketplace.json': json({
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
  const version = `${release}+${sha256(JSON.stringify(build(release))).slice(0, 12)}`
  return { version, files: build(version) }
}

function removeFiles(dir: string) {
  for (const name of ['.agents', 'plugins']) rmSync(join(dir, name), { recursive: true, force: true })
}

function writeFiles(dir: string, files: Record<string, string>) {
  removeFiles(dir)
  for (const [name, text] of Object.entries(files)) {
    const file = join(dir, name)
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
    writeFileSync(file, text, { mode: 0o600 })
  }
}

export type RunCodex = (args: string[]) => Promise<string>

function runner(file: string): RunCodex {
  return (args) =>
    new Promise((resolve, reject) => {
      const child = execFileCommand(file, args, { timeout: 60_000, windowsHide: true }, (error, stdout, stderr) => {
        if (!error) return resolve(stdout)
        const detail = stderr
          .split('\n')
          .filter((line) => line.trim() && !line.startsWith('WARNING:'))
          .join('\n')
        reject(
          new Error(
            copyOf(codexPluginCopy).codexFailed(
              `codex ${args.join(' ')}`,
              detail.trim() || stdout.trim() || error.message,
            ),
          ),
        )
      })
      child.stdin?.end()
    })
}

export interface Codex extends CodexProgram {
  version: string | null
  run: RunCodex
}

export async function openCodex(
  dataDir: string | null,
  programs: CodexProgram[] = codexPrograms(dataDir),
  runOf: (file: string) => RunCodex = runner,
): Promise<Codex | null> {
  let failure: Error | null = null
  for (const program of programs) {
    const run = runOf(program.file)
    try {
      const output = await run(['--version'])
      await run(['plugin', 'marketplace', '--help'])
      return { ...program, run, version: /\d+\.\d+\.\d+\S*/.exec(output)?.[0] ?? null }
    } catch (error) {
      failure ??= error as Error
    }
  }
  if (failure) throw failure
  return null
}

interface ListedPlugin {
  pluginId?: unknown
  version?: unknown
  installed?: unknown
  enabled?: unknown
  marketplaceSource?: { source?: unknown }
}

export interface Registration {
  dir: string | null
  enabled: boolean
  version: string | null
}

const text = (value: unknown) => (typeof value === 'string' ? value : null)

export async function readRegistration(run: RunCodex): Promise<Registration | null> {
  const { installed } = JSON.parse(await run(['plugin', 'list', '--marketplace', MARKETPLACE, '--json'])) as {
    installed: ListedPlugin[]
  }
  const plugin = installed.find((entry) => entry.pluginId === SELECTOR && entry.installed !== false)
  if (!plugin) return null
  return {
    dir: text(plugin.marketplaceSource?.source),
    enabled: plugin.enabled !== false,
    version: text(plugin.version),
  }
}

export function ownRegistration(registration: Registration, dir: string) {
  return registration.dir !== null && canonicalDir(registration.dir) === canonicalDir(dir)
}

async function unregister(run: RunCodex) {
  await run(['plugin', 'remove', SELECTOR])
  await run(['plugin', 'marketplace', 'remove', MARKETPLACE]).catch((error: Error) => {
    if (!/not configured/i.test(error.message)) throw error
  })
}

export async function installPlugin(dir: string, plugin: PluginPackage, run: RunCodex) {
  const before = await readRegistration(run).catch(() => null)
  writeFiles(dir, plugin.files)
  const add = ['plugin', 'marketplace', 'add', dir]
  await run(add).catch(async () => {
    await unregister(run)
    await run(add)
  })
  try {
    await run(['plugin', 'add', SELECTOR])
  } catch (error) {
    if (!before) await removePlugin(dir, run).catch(() => {})
    throw error
  }
}

export async function removePlugin(dir: string | null, run: RunCodex) {
  await unregister(run)
  if (dir) removeFiles(dir)
}
