import { SESSION_MAX_AGE_SECONDS } from './cookies.ts'
import type { Database } from './db.ts'
import { isDeviceLive } from './devices.ts'
import { randomToken, sha256 } from './hash.ts'

export const SANDBOX_GRANT_TTL_MS = 10 * 60 * 1000

export interface SandboxOwner {
  projectId: string | null
  pluginId: string
}

interface Grant extends SandboxOwner {
  deviceId: string
  token: string
  expiresAt: number
}

function ownerKey(deviceId: string, { projectId, pluginId }: SandboxOwner) {
  return JSON.stringify([deviceId, projectId, pluginId])
}

export class SandboxGrants {
  readonly #db: Database
  readonly #now: () => number
  readonly #byOwner = new Map<string, Grant>()
  readonly #byToken = new Map<string, Grant>()

  constructor(db: Database, now: () => number = Date.now) {
    this.#db = db
    this.#now = now
  }

  issue(deviceId: string, owner: SandboxOwner) {
    const now = this.#now()
    this.#prune(now)
    const key = ownerKey(deviceId, owner)
    const current = this.#byOwner.get(key)
    if (current) {
      current.expiresAt = now + SANDBOX_GRANT_TTL_MS
      return current.token
    }
    const { projectId, pluginId } = owner
    const token = randomToken(32)
    const grant: Grant = { deviceId, projectId, pluginId, token, expiresAt: now + SANDBOX_GRANT_TTL_MS }
    this.#byOwner.set(key, grant)
    this.#byToken.set(sha256(token), grant)
    return token
  }

  deviceOf(token: string, { projectId, pluginId }: SandboxOwner): string | null {
    const grant = token ? this.#byToken.get(sha256(token)) : undefined
    if (!grant || grant.projectId !== projectId || grant.pluginId !== pluginId) return null
    const now = this.#now()
    if (grant.expiresAt <= now) return null
    const usedSince = now - SESSION_MAX_AGE_SECONDS * 1000
    return isDeviceLive(this.#db, grant.deviceId, usedSince) ? grant.deviceId : null
  }

  get size() {
    return this.#byToken.size
  }

  #prune(now: number) {
    for (const [key, grant] of this.#byOwner) {
      if (grant.expiresAt > now) continue
      this.#byOwner.delete(key)
      this.#byToken.delete(sha256(grant.token))
    }
  }
}
