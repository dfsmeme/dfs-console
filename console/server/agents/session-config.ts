import { createHash } from 'node:crypto'
import { homedir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { findExecutable as findCommandFile, isWindows } from '@dfs/contracts/process'
import type { ProviderId } from '../../shared/api.ts'
import { type ClaudeAuthMode, DEFAULT_CLAUDE_AUTH_MODE } from '../../shared/claude-auth.ts'
import { agentEnvironment, findExecutable } from './env.ts'

type Env = Record<string, string | undefined>

export interface SessionConfig {
  command: string
  executable: string | null
  configDir: string | null
  launchArgs: string[]
  env: Env
  fingerprint: string
}

export interface ClaudeAuth {
  mode: ClaudeAuthMode
  missing: string[]
}

export const DEFAULT_CLAUDE_AUTH: ClaudeAuth = {
  mode: DEFAULT_CLAUDE_AUTH_MODE,
  missing: DEFAULT_CLAUDE_AUTH_MODE === 'login' ? [] : ['API key'],
}

export interface ClaudeConfig extends SessionConfig {
  autoCompactWindow: number | null
  auth: ClaudeAuth
}

export type CodexConfig = SessionConfig

export const CONFIG_DIR_VARIABLES: Partial<Record<ProviderId, string>> = {
  claude: 'CLAUDE_CONFIG_DIR',
  codex: 'CODEX_HOME',
}

export const PROVIDER_COMMANDS: Record<ProviderId, string> = {
  claude: 'claude',
  codex: 'codex',
  antigravity: 'agy',
  pi: 'pi',
}

export function expandHomePath(path: string, home = homedir()) {
  if (path === '~') return home
  if (path.startsWith('~/') || (isWindows() && path.startsWith('~\\'))) return join(home, path.slice(2))
  return path
}

export function resolveCommand(command: string, env: Env, home = homedir()) {
  const hasDir = isWindows() ? /[\\/]/.test(command) : command.includes('/')
  if (!hasDir && !command.startsWith('~')) return findExecutable(command, env)
  const path = expandHomePath(command, home)
  if (!isAbsolute(path)) return null
  return findCommandFile(path, { env })
}

export interface SessionConfigInput {
  provider: ProviderId
  command: string
  configDir: string | null
  launchArgs: string[]
  variables: { name: string; value: string }[]
  base: Env
  generation: number
  home?: string
}

export function buildSessionConfig(input: SessionConfigInput): SessionConfig {
  const env = agentEnvironment(input.base)
  for (const variable of input.variables) env[variable.name] = variable.value
  const configVariable = CONFIG_DIR_VARIABLES[input.provider]
  if (input.configDir && configVariable) env[configVariable] = input.configDir
  const executable = resolveCommand(input.command, env, input.home)
  const fingerprint = createHash('sha256')
    .update(
      JSON.stringify({
        command: input.command,
        executable,
        configDir: input.configDir,
        launchArgs: input.launchArgs,
        env: Object.entries(env).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
        generation: input.generation,
      }),
    )
    .digest('hex')
  return {
    command: input.command,
    executable,
    configDir: input.configDir,
    launchArgs: input.launchArgs,
    env,
    fingerprint,
  }
}

export function defaultSessionConfig(provider: ProviderId, base: Env): SessionConfig {
  return buildSessionConfig({
    provider,
    command: PROVIDER_COMMANDS[provider],
    configDir: null,
    launchArgs: [],
    variables: [],
    base,
    generation: 0,
  })
}
