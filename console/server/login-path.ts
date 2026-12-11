import { execFile } from 'node:child_process'
import { delimiter } from 'node:path'
import { loginShellArgs, parseLoginPath } from '@dfs/contracts/desktop'

export const LOGIN_SHELL_TIMEOUT_MS = 5000

export type ReadLoginPath = (shell: string) => Promise<string | null>

export function readLoginPath(env: NodeJS.ProcessEnv, timeout = LOGIN_SHELL_TIMEOUT_MS): ReadLoginPath {
  return (shell) =>
    new Promise((resolve) => {
      execFile(shell, loginShellArgs(), { env, timeout, windowsHide: true }, (error, stdout) => {
        resolve(error ? null : parseLoginPath(stdout ?? ''))
      })
    })
}

export function mergePath(...paths: (string | null | undefined)[]) {
  const seen = new Set<string>()
  for (const path of paths) {
    for (const entry of (path ?? '').split(delimiter)) if (entry) seen.add(entry)
  }
  return [...seen].join(delimiter)
}

export function loginPathRefresher(env: NodeJS.ProcessEnv, read: ReadLoginPath = readLoginPath(env)) {
  return async () => {
    if (!env.SHELL || process.platform === 'win32') return false
    const login = await read(env.SHELL)
    if (!login) return false
    const merged = mergePath(login, env.PATH)
    if (merged === env.PATH) return false
    env.PATH = merged
    return true
  }
}
