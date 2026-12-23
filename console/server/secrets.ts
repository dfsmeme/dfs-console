import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { chmodSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { isWindows, powerShellArgs, windowsPowerShell } from '@dfs/contracts/process'
import type { ProviderEnvironmentVariable } from '../shared/api.ts'
import { sha256 } from './hash.ts'

const SECRET_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,200}$/

export const DPAPI_PREFIX = 'dpapi:'

const DPAPI_ENTROPY = 'dfs-console-secret'

export type DpapiAction = 'protect' | 'unprotect'

export type RunDpapi = (action: DpapiAction, base64: string) => string

export function dpapiScript(action: DpapiAction) {
  return [
    'Add-Type -AssemblyName System.Security',
    '$data=[Convert]::FromBase64String([Console]::In.ReadToEnd().Trim())',
    `$entropy=[Text.Encoding]::UTF8.GetBytes('${DPAPI_ENTROPY}')`,
    `$out=[Security.Cryptography.ProtectedData]::${action === 'protect' ? 'Protect' : 'Unprotect'}($data,$entropy,[Security.Cryptography.DataProtectionScope]::CurrentUser)`,
    '[Console]::Out.Write([Convert]::ToBase64String($out))',
  ].join(';')
}

export function runDpapi(env: NodeJS.ProcessEnv = process.env): RunDpapi {
  return (action, base64) =>
    execFileSync(windowsPowerShell(env), powerShellArgs(dpapiScript(action)), {
      input: base64,
      encoding: 'utf8',
      timeout: 30_000,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    }).trim()
}

export interface SecretProtector {
  seal(value: string): string
  open(stored: string): string
}

export const plainSecrets: SecretProtector = {
  seal: (value) => value,
  open: (stored) => stored,
}

export function dpapiSecrets(run: RunDpapi = runDpapi()): SecretProtector {
  return {
    seal: (value) => `${DPAPI_PREFIX}${run('protect', Buffer.from(value, 'utf8').toString('base64'))}`,
    open: (stored) => {
      if (!stored.startsWith(DPAPI_PREFIX)) return stored
      return Buffer.from(run('unprotect', stored.slice(DPAPI_PREFIX.length).trim()), 'base64').toString('utf8')
    },
  }
}

export function defaultProtector(platform: NodeJS.Platform = process.platform) {
  return isWindows(platform) ? dpapiSecrets() : plainSecrets
}

export class SecretStore {
  readonly dir: string
  readonly #protector: SecretProtector
  readonly #opened = new Map<string, { stored: string; value: string }>()

  constructor(dir: string, protector: SecretProtector = defaultProtector()) {
    this.dir = dir
    this.#protector = protector
  }

  #path(name: string) {
    if (!SECRET_NAME.test(name) || name.includes('..')) throw new Error('Invalid secret name')
    return join(this.dir, name)
  }

  get(name: string): string | null {
    const path = this.#path(name)
    let stored: string
    try {
      stored = readFileSync(path, 'utf8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        this.#opened.delete(name)
        return null
      }
      throw error
    }
    const opened = this.#opened.get(name)
    if (opened?.stored === stored) return opened.value
    const value = this.#protector.open(stored)
    this.#opened.set(name, { stored, value })
    return value
  }

  has(name: string) {
    try {
      readFileSync(this.#path(name))
      return true
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false
      throw error
    }
  }

  #revision(name: string) {
    const file = statSync(this.#path(name), { bigint: true, throwIfNoEntry: false })
    return file ? `${file.ino}-${file.mtimeNs}` : ''
  }

  revisions(variables: ProviderEnvironmentVariable[], nameOf: (variable: string) => string) {
    return variables.map(({ name, sensitive, value }) =>
      sha256(JSON.stringify([name, sensitive, sensitive ? this.#revision(nameOf(name)) : (value ?? '')])).slice(0, 16),
    )
  }

  set(name: string, value: string) {
    const path = this.#path(name)
    const stored = this.#protector.seal(value)
    mkdirSync(this.dir, { recursive: true, mode: 0o700 })
    chmodSync(this.dir, 0o700)
    const temporary = join(this.dir, `.${name}.${randomBytes(6).toString('hex')}.tmp`)
    try {
      writeFileSync(temporary, stored, { mode: 0o600, flag: 'wx' })
      renameSync(temporary, path)
    } catch (error) {
      rmSync(temporary, { force: true })
      throw error
    }
    this.#opened.set(name, { stored, value })
  }

  remove(name: string) {
    rmSync(this.#path(name), { force: true })
    this.#opened.delete(name)
  }
}
