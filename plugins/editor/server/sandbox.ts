import { randomBytes } from 'node:crypto'

export const SANDBOX_PATH = 'sandbox'
export const STANDALONE_GRANT = '-'
export const PASS_TTL_MS = 10 * 60 * 1000
export const PASS_LIMIT = 200

const GRANT = /^[A-Za-z0-9_-]{16,128}$/

export function grantOf(hosted: boolean, header: string | string[] | undefined): string | null {
  if (!hosted) return STANDALONE_GRANT
  return typeof header === 'string' && GRANT.test(header) ? header : null
}

interface Pass {
  grant: string
  expiresAt: number
}

export class SandboxPasses {
  readonly #passes = new Map<string, Pass>()
  readonly #now: () => number

  constructor(now: () => number = Date.now) {
    this.#now = now
  }

  issue(given: unknown, grant: string): { pass: string; renewed: boolean } {
    if (typeof given === 'string' && this.valid(given, grant)) {
      this.#keep(given, grant)
      return { pass: given, renewed: true }
    }
    const pass = randomBytes(24).toString('base64url')
    this.#keep(pass, grant)
    return { pass, renewed: false }
  }

  valid(pass: string, grant: string) {
    const known = this.#passes.get(pass)
    return known !== undefined && known.grant === grant && known.expiresAt > this.#now()
  }

  #keep(pass: string, grant: string) {
    this.#passes.delete(pass)
    this.#passes.set(pass, { grant, expiresAt: this.#now() + PASS_TTL_MS })
    for (const old of this.#passes.keys()) {
      if (this.#passes.size <= PASS_LIMIT) break
      this.#passes.delete(old)
    }
  }
}
