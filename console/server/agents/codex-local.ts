import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { copyFile, link, lstat, mkdir, open, readdir, realpath, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { copyOf } from '@dfs/contracts'
import type { ProviderStatus } from '../../shared/api.ts'
import { codexCopy } from '../copy/agents/codex.ts'
import type { Database } from '../db.ts'
import { sameTarget, sharedCodexHome } from './codex-home.ts'
import type { CodexConfig } from './session-config.ts'

const KEY = 'codex-local-account'
const EXTERNAL_AUTH = new Set([
  'ACCESS_TOKEN',
  'OPENAI_API_KEY',
  'CODEX_API_KEY',
  'CODEX_ACCESS_TOKEN',
  'OPENAI_BASE_URL',
  'CODEX_REFRESH_TOKEN_URL_OVERRIDE',
  'CODEX_REVOKE_TOKEN_URL_OVERRIDE',
  'CODEX_INTERNAL_ORIGINATOR_OVERRIDE',
])

async function sessionFiles(dir: string) {
  try {
    return await readdir(dir)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw error
  }
}

export class CodexLocalLogin {
  readonly #db: Database
  readonly #dataDir: string
  #account: string | null

  constructor(db: Database, dataDir: string) {
    this.#db = db
    this.#dataDir = dataDir
    const row = db.prepare('SELECT value FROM preferences WHERE key = ?').get(KEY)
    this.#account = row ? String(row.value) : null
  }

  get selected() {
    return this.#account !== null
  }

  select(selected: boolean) {
    if (selected === this.selected) return
    if (selected) this.#remember('')
    else {
      this.#db.prepare('DELETE FROM preferences WHERE key = ?').run(KEY)
      this.#account = null
    }
  }

  #remember(key: string) {
    this.#db.prepare('INSERT OR REPLACE INTO preferences(key,value) VALUES (?,?)').run(KEY, key)
    this.#account = key
  }

  problem(response: { account?: unknown; userId?: unknown }) {
    const account = response.account as { type?: string; email?: string; workspaceName?: string } | null
    if (account?.type !== 'chatgpt' || !(response.userId || account.email)) return copyOf(codexCopy).localLogin
    const owner = createHash('sha256')
      .update(JSON.stringify([response.userId || account.email, account.workspaceName]))
      .digest('hex')
    if (this.#account === '') this.#remember(owner)
    return this.#account === owner ? null : copyOf(codexCopy).localChanged
  }

  async importSession(config: CodexConfig, id: string, toLocal: boolean) {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)) return false
    const shared = sharedCodexHome(config.configDir, config.env)
    const privateHome = join(this.#dataDir, 'codex-home')
    if ((await lstat(privateHome)).isSymbolicLink()) return false
    const from = await realpath(toLocal ? privateHome : shared)
    const to = await realpath(toLocal ? shared : privateHome)
    const time = Number.parseInt(id.slice(0, 13).replace('-', ''), 16)
    const suffix = `-${id}.jsonl`
    let match: { parts: string[]; name: string } | undefined
    for (const offset of [0, -1, 1]) {
      const date = new Date(time + offset * 86400000)
      const parts = ['sessions', ...date.toISOString().slice(0, 10).split('-')]
      if ((await sessionFiles(join(to, ...parts))).some((name) => name.endsWith(suffix))) return false
      for (const name of await sessionFiles(join(from, ...parts))) {
        if (!name.endsWith(suffix) || !/^rollout-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-[0-9a-f-]{36}\.jsonl$/.test(name))
          continue
        if (match) return false
        match = { parts, name }
      }
    }
    if (!match) return false
    const { parts, name } = match
    const source = join(from, ...parts, name)
    const stat = await lstat(source)
    if (!stat.isFile() || stat.nlink !== 1 || !sameTarget(await realpath(source), source)) return false
    const file = await open(source, 'r')
    try {
      const first = await file.readLines()[Symbol.asyncIterator]().next()
      if (first.done) return false
      const meta = JSON.parse(first.value)
      if (meta?.type !== 'session_meta' || (meta.payload?.session_id ?? meta.payload?.id) !== id) return false
    } catch (error) {
      if (error instanceof SyntaxError) return false
      throw error
    } finally {
      await file.close()
    }
    let dest = to
    for (const part of parts) {
      dest = join(dest, part)
      await mkdir(dest, { recursive: true, mode: 0o700 })
      if (!sameTarget(await realpath(dest), dest)) return false
    }
    if ((await readdir(dest)).some((file) => file.endsWith(suffix))) return false
    const temp = join(dest, `${randomUUID()}.tmp`)
    try {
      await copyFile(source, temp)
      await link(temp, join(dest, name))
    } finally {
      await unlink(temp).catch(() => {})
    }
    return true
  }

  runtime(config: CodexConfig) {
    const env = { ...config.env }
    for (const name of Object.keys(env)) if (EXTERNAL_AUTH.has(name.toUpperCase())) delete env[name]
    env.CODEX_HOME = sharedCodexHome(config.configDir, env)
    env.CODEX_SQLITE_HOME = join(this.#dataDir, 'codex-local-state')
    mkdirSync(env.CODEX_SQLITE_HOME, { recursive: true, mode: 0o700 })
    return {
      ...config,
      env,
      modelProvider: 'openai',
      launchArgs: [
        ...config.launchArgs,
        '-c',
        'model_provider="openai"',
        '-c',
        `sqlite_home=${JSON.stringify(env.CODEX_SQLITE_HOME)}`,
      ],
    }
  }
}

export function visibleProviders(providers: ProviderStatus[], onHost: boolean | undefined): ProviderStatus[] {
  if (onHost) return providers
  return providers.map(({ codexLocal: _local, ...status }) => status)
}
