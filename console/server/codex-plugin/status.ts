import { codexPluginDir, codexSessions, lastCodexSession } from '@dfs/contracts/codex-plugin'
import type { CodexPluginState, CodexPluginStatus } from '@dfs/contracts/desktop'
import { type Codex, ownRegistration, type PluginPackage, type Registration, readRegistration } from './install.ts'

type Plugin = Pick<CodexPluginStatus, 'state' | 'codex' | 'version' | 'latest' | 'problem'>

function stateOf(registration: Registration | null, dataDir: string, latest: string): CodexPluginState {
  if (!registration) return 'not-installed'
  if (!ownRegistration(registration, codexPluginDir(dataDir))) return 'elsewhere'
  if (!registration.enabled) return 'disabled'
  if (registration.version !== latest) return 'outdated'
  const sessions = codexSessions(dataDir)
  if (sessions.includes(latest)) return 'connected'
  return sessions.length || lastCodexSession(dataDir) !== latest ? 'reopen' : 'idle'
}

export async function pluginStatus(
  dataDir: string,
  plugin: PluginPackage,
  open: () => Promise<Codex | null>,
): Promise<Plugin> {
  const base = { codex: null, version: null, latest: plugin.version, problem: null }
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
