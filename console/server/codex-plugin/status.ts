import { codexPluginDir, codexSessions, lastCodexSession } from '@dfs/contracts/codex-plugin'
import type { CodexPluginState, CodexPluginStatus } from '@dfs/contracts/desktop'
import { type Codex, ownRegistration, readRegistration } from './install.ts'
import { codexCopyDir, editsOf, newerThan } from './installed.ts'
import type { PluginPackage, Registration } from './package.ts'

type Plugin = Pick<CodexPluginStatus, 'state' | 'codex' | 'version' | 'latest' | 'edited' | 'problem'>

function stateOf(registration: Registration | null, dataDir: string, latest: string): CodexPluginState {
  if (!registration) return 'not-installed'
  if (!ownRegistration(registration, codexPluginDir(dataDir))) return 'elsewhere'
  if (!registration.enabled) return 'disabled'
  if (registration.version !== latest)
    return registration.version && newerThan(registration.version, latest) ? 'newer' : 'outdated'
  const sessions = codexSessions(dataDir)
  if (sessions.includes(latest)) return 'connected'
  return sessions.length || lastCodexSession(dataDir) !== latest ? 'reopen' : 'idle'
}

export async function pluginStatus(
  dataDir: string,
  plugin: PluginPackage,
  open: () => Promise<Codex | null>,
  copyOfVersion: (version: string) => string = codexCopyDir,
): Promise<Plugin> {
  const base = { codex: null, version: null, latest: plugin.version, edited: [], problem: null }
  let codex: Codex | null = null
  try {
    codex = await open()
    if (!codex) return { ...base, state: 'no-codex' }
    const registration = await readRegistration(codex.run)
    return {
      ...base,
      state: stateOf(registration, dataDir, plugin.version),
      codex: { from: codex.from, version: codex.version },
      version: registration?.version ?? null,
      edited: registration ? editsOf(registration, registration.version && copyOfVersion(registration.version)) : [],
    }
  } catch (error) {
    return {
      ...base,
      state: 'unavailable',
      codex: codex && { from: codex.from, version: codex.version },
      problem: (error as Error).message,
    }
  }
}
