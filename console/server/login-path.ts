import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { delimiter, join, win32 } from 'node:path'
import { AGENT_TOOLS, loginShellArgs, parseLoginPath } from '@dfs/contracts/desktop'
import { envKey, isWindows, pathOf, powerShellArgs, toolBin, windowsPowerShell } from '@dfs/contracts/process'

export const LOGIN_SHELL_TIMEOUT_MS = 5000

export const WINDOWS_PATH_TIMEOUT_MS = 10_000

export type ReadLoginPath = (shell: string) => Promise<string | null>

export type ReadWindowsPath = () => Promise<string | null>

export function readLoginPath(env: NodeJS.ProcessEnv, timeout = LOGIN_SHELL_TIMEOUT_MS): ReadLoginPath {
  return (shell) =>
    new Promise((resolve) => {
      execFile(shell, loginShellArgs(), { env, timeout, windowsHide: true }, (error, stdout) => {
        resolve(error ? null : parseLoginPath(stdout ?? ''))
      })
    })
}

export const WINDOWS_PATH_SCRIPT =
  "[Environment]::GetEnvironmentVariable('Path','Machine');[Environment]::GetEnvironmentVariable('Path','User')"

export function parseWindowsPath(output: string) {
  const path = output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .join(win32.delimiter)
  return path || null
}

export function readWindowsPath(env: NodeJS.ProcessEnv, timeout = WINDOWS_PATH_TIMEOUT_MS): ReadWindowsPath {
  return () =>
    new Promise((resolve) => {
      execFile(
        windowsPowerShell(env),
        powerShellArgs(WINDOWS_PATH_SCRIPT),
        { env, timeout, windowsHide: true, encoding: 'utf8' },
        (error, stdout) => resolve(error ? null : parseWindowsPath(stdout)),
      )
    })
}

export function mergePathWith(separator: string, ...paths: (string | null | undefined)[]) {
  const seen = new Set<string>()
  for (const path of paths) {
    for (const entry of (path ?? '').split(separator)) if (entry) seen.add(entry)
  }
  return [...seen].join(separator)
}

export function mergePath(...paths: (string | null | undefined)[]) {
  return mergePathWith(delimiter, ...paths)
}

export function includeInstalledTools(dataDir: string, env: NodeJS.ProcessEnv = process.env) {
  const current = pathOf(env)
  const bin = (id: string) => toolBin(join(dataDir, 'tools', id))
  const node = bin('node')
  const fallback = process.platform === 'darwin' ? ['/opt/homebrew/bin', '/usr/local/bin'] : []
  if (!isWindows() && env.HOME) fallback.push(join(env.HOME, '.local', 'bin'))
  const path = mergePath(
    existsSync(node) ? node : null,
    current,
    ...[...fallback, ...AGENT_TOOLS.map(bin)].filter(existsSync),
  )
  if (path !== current) env[envKey(env, 'PATH')] = path
}

export function loginPathRefresher(
  env: NodeJS.ProcessEnv,
  read: ReadLoginPath = readLoginPath(env),
  { platform = process.platform, readWindows = readWindowsPath(env) } = {},
) {
  return async () => {
    if (isWindows(platform)) {
      const fresh = await readWindows()
      if (!fresh) return false
      const current = pathOf(env, platform)
      const merged = mergePathWith(win32.delimiter, fresh, current)
      if (merged === current) return false
      env[envKey(env, 'PATH', platform)] = merged
      return true
    }
    if (!env.SHELL) return false
    const login = await read(env.SHELL)
    if (!login) return false
    const merged = mergePath(login, env.PATH)
    if (merged === env.PATH) return false
    env.PATH = merged
    return true
  }
}
