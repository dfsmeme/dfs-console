import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { copyOf } from '@dfs/contracts'
import { execFileCommand, findExecutable } from '@dfs/contracts/process'
import { codexPluginCopy } from '../copy/codex-plugin.ts'

export const MARKETPLACE = 'dfs-console-local'
export const PLUGIN = 'dfs-console'
const SELECTOR = `${PLUGIN}@${MARKETPLACE}`

export interface PluginCommand {
  command: string
  args: string[]
  env?: Record<string, string>
  env_vars?: string[]
}

export function pluginFiles(server: PluginCommand, version: string): Record<string, unknown> {
  const copy = copyOf(codexPluginCopy)
  const root = `plugins/${PLUGIN}`
  return {
    '.agents/plugins/marketplace.json': {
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
    },
    [`${root}/.codex-plugin/plugin.json`]: {
      name: PLUGIN,
      version,
      description: copy.description,
      mcpServers: './.mcp.json',
      interface: { displayName: copy.title, shortDescription: copy.short, category: 'Productivity' },
    },
    [`${root}/.mcp.json`]: { mcpServers: { [PLUGIN]: server } },
  }
}

function writePlugin(dir: string, files: Record<string, unknown>) {
  for (const [name, value] of Object.entries(files)) {
    const file = join(dir, name)
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
    writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 })
  }
}

export type RunCodex = (args: string[]) => Promise<void>

export function codexRunner(file = findExecutable('codex')): RunCodex {
  if (!file) throw new Error(copyOf(codexPluginCopy).noCodex)
  return (args) =>
    new Promise((resolve, reject) => {
      const child = execFileCommand(file, args, { timeout: 60_000 }, (error, stdout, stderr) => {
        if (!error) return resolve()
        const command = `codex ${args.join(' ')}`
        reject(new Error(copyOf(codexPluginCopy).codexFailed(command, stderr.trim() || stdout.trim() || error.message)))
      })
      child.stdin?.end()
    })
}

export async function installPlugin(dir: string, server: PluginCommand, version: string, codex: RunCodex) {
  writePlugin(dir, pluginFiles(server, version))
  await codex(['plugin', 'marketplace', 'add', dir])
  await codex(['plugin', 'remove', SELECTOR]).catch(() => {})
  await codex(['plugin', 'add', SELECTOR])
}

export async function removePlugin(codex: RunCodex) {
  await codex(['plugin', 'remove', SELECTOR])
  await codex(['plugin', 'marketplace', 'remove', MARKETPLACE])
}
