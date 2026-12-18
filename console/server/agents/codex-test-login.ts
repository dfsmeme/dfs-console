import { accessSync, constants, lstatSync, realpathSync } from 'node:fs'
import { userInfo } from 'node:os'
import { join } from 'node:path'
import { copyOf, hostPlatform, isInsideHostPath } from '@dfs/contracts'
import { codexCopy } from '../copy/agents/codex.ts'
import type { CodexConfig } from './session-config.ts'

function overlaps(a: string, b: string) {
  return isInsideHostPath(a, b, hostPlatform()) || isInsideHostPath(b, a, hostPlatform())
}

function reservedLocation(path: string) {
  return lstatSync(path, { throwIfNoEntry: false }) ? realpathSync(path) : path
}

export class CodexTestLogin {
  readonly home: string
  readonly #dataDir: string
  readonly #userHome: string

  constructor(home: string, dataDir: string, userHome = userInfo().homedir) {
    this.home = home
    this.#dataDir = dataDir
    this.#userHome = userHome
  }

  problem(): string | null {
    const { testLocation, testUnavailable } = copyOf(codexCopy)
    try {
      const home = this.home
      const user = realpathSync(this.#userHome)
      if (home !== join(user, '.cache', 'dfs-test', 'codex-home')) return testLocation
      const data = realpathSync(this.#dataDir)
      const reserved = [reservedLocation(join(user, '.dfs-console')), reservedLocation(join(user, '.codex'))]
      if (overlaps(data, home) || reserved.some((path) => overlaps(data, path) || overlaps(path, home)))
        return testLocation
      const dir = lstatSync(home)
      if (
        !dir.isDirectory() ||
        dir.uid !== process.getuid?.() ||
        (dir.mode & 0o7777) !== 0o700 ||
        realpathSync(home) !== home
      )
        return testLocation
      accessSync(home, constants.R_OK | constants.W_OK | constants.X_OK)
      const path = join(home, 'auth.json')
      const file = lstatSync(path)
      if (!file.isFile() || file.nlink !== 1 || file.uid !== dir.uid || (file.mode & 0o7777) !== 0o600)
        return testUnavailable
      accessSync(path, constants.R_OK | constants.W_OK)
      for (const name of ['auth.lock', 'auth.json.lock']) {
        const lock = join(home, name)
        const stat = lstatSync(lock, { throwIfNoEntry: false })
        if (!stat) continue
        if (!stat.isFile() || stat.nlink !== 1 || stat.uid !== dir.uid) return testUnavailable
        accessSync(lock, constants.R_OK | constants.W_OK)
      }
      return null
    } catch {
      return testUnavailable
    }
  }

  check() {
    const problem = this.problem()
    if (problem) throw new Error(problem)
  }

  config(config: CodexConfig): CodexConfig {
    const env = { ...config.env }
    for (const key of [
      'ACCESS_TOKEN',
      'OPENAI_API_KEY',
      'CODEX_API_KEY',
      'CODEX_ACCESS_TOKEN',
      'CODEX_REFRESH_TOKEN_URL_OVERRIDE',
      'CODEX_REVOKE_TOKEN_URL_OVERRIDE',
      'OPENAI_BASE_URL',
      'RUST_LOG',
    ])
      delete env[key]
    env.CODEX_HOME = this.home
    return { ...config, env, configDir: this.home, launchArgs: ['-c', 'cli_auth_credentials_store="file"'] }
  }
}
