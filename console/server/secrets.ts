import { randomBytes } from 'node:crypto'
import { chmodSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const SECRET_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,200}$/

export class SecretStore {
  readonly dir: string

  constructor(dir: string) {
    this.dir = dir
  }

  #path(name: string) {
    if (!SECRET_NAME.test(name) || name.includes('..')) throw new Error('Invalid secret name')
    return join(this.dir, name)
  }

  get(name: string): string | null {
    try {
      return readFileSync(this.#path(name), 'utf8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
      throw error
    }
  }

  has(name: string) {
    return this.get(name) !== null
  }

  set(name: string, value: string) {
    const path = this.#path(name)
    mkdirSync(this.dir, { recursive: true, mode: 0o700 })
    chmodSync(this.dir, 0o700)
    const temporary = join(this.dir, `.${name}.${randomBytes(6).toString('hex')}.tmp`)
    try {
      writeFileSync(temporary, value, { mode: 0o600, flag: 'wx' })
      renameSync(temporary, path)
    } catch (error) {
      rmSync(temporary, { force: true })
      throw error
    }
  }

  remove(name: string) {
    rmSync(this.#path(name), { force: true })
  }
}
