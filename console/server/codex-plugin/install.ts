import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { copyOf } from '@dfs/contracts'
import { canonicalDir } from '@dfs/contracts/local-console'
import { execFileCommand } from '@dfs/contracts/process'
import { codexPluginCopy } from '../copy/codex-plugin.ts'
import { type CodexProgram, codexPrograms } from './find-codex.ts'
import {
  backUp,
  codexCopyDir,
  editsOf,
  leftoverIn,
  newerThan,
  recordInstalled,
  removeParts,
  swapParts,
} from './installed.ts'
import { MARKETPLACE, PLUGIN, type PluginPackage, type Registration } from './package.ts'

const SELECTOR = `${PLUGIN}@${MARKETPLACE}`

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

function writeFiles(dir: string, files: Record<string, string>) {
  for (const [name, text] of Object.entries(files)) {
    const file = join(dir, name)
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
    writeFileSync(file, text, { mode: 0o600 })
  }
}

export interface InstallOptions {
  replace?: boolean
  copyOfVersion?: (version: string) => string
}

export type Installed = { done: true; backup: string | null } | { done: false }

export async function installPlugin(
  dir: string,
  plugin: PluginPackage,
  run: RunCodex,
  { replace = false, copyOfVersion = codexCopyDir }: InstallOptions = {},
): Promise<Installed> {
  const before = await readRegistration(run).catch(() => null)
  const present = before ?? leftoverIn(dir)
  const copy = present?.version ? copyOfVersion(present.version) : null
  const edited = present !== null && editsOf(present, copy).length > 0
  const newer = before?.version ? newerThan(before.version, plugin.version) : false
  if (before && (edited || newer) && !replace) return { done: false }
  const backup = present && edited ? backUp(dir, present, copy) : null
  const parts = swapParts(dir, before?.version ?? null, (next) => writeFiles(next, plugin.files))
  const add = ['plugin', 'marketplace', 'add', dir]
  try {
    await run(add).catch(async () => {
      await unregister(run)
      await run(add)
    })
    await run(['plugin', 'add', SELECTOR])
    const after = await readRegistration(run)
    if (after?.version !== plugin.version) throw new Error(copyOf(codexPluginCopy).notUpdated)
  } catch (error) {
    parts.restore()
    if (before) await putBack(before, run).catch(() => {})
    else await unregister(run).catch(() => {})
    throw error
  }
  recordInstalled(dir, plugin.version, plugin.files)
  parts.keep()
  return { done: true, backup }
}

async function putBack(before: Registration, run: RunCodex) {
  const now = await readRegistration(run).catch(() => null)
  if (!before.dir || (now?.version === before.version && now.dir === before.dir)) return
  await unregister(run).catch(() => {})
  await run(['plugin', 'marketplace', 'add', before.dir])
  await run(['plugin', 'add', SELECTOR])
}

export async function removePlugin(
  dir: string | null,
  run: RunCodex,
  copyOfVersion: (version: string) => string = codexCopyDir,
) {
  const present = dir ? ((await readRegistration(run).catch(() => null)) ?? leftoverIn(dir)) : null
  const copy = present?.version ? copyOfVersion(present.version) : null
  const backup = dir && present && editsOf(present, copy).length ? backUp(dir, present, copy) : null
  await unregister(run)
  if (dir) removeParts(dir)
  return backup
}
