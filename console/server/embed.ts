import { copyOf } from '@dfs/contracts'
import { EMBED_COOKIE, readCookie, SESSION_MAX_AGE_SECONDS } from './cookies.ts'
import { devicesCopy } from './copy/devices.ts'
import { type Database, transaction } from './db.ts'
import { createDevice, findDeviceBySession, revokeDevice } from './devices.ts'
import { sha256 } from './hash.ts'
import { generatePairingCode, normalizePairingCode } from './pairing-codes.ts'
import { linkWith } from './pairing-links.ts'

export const EMBED_PATH = '/embed'
export const EMBED_CODE_TTL_MS = 2 * 60 * 1000
export const EMBED_DEVICES_LIMIT = 4
export const EMBED_ANCESTORS = "frame-ancestors 'self' https://*.web-sandbox.oaiusercontent.com"

const EMBED_DEVICES_KEY = 'embedDevices'

export class EmbedCodes {
  readonly #codes = new Map<string, number>()

  issue(now = Date.now()) {
    for (const [hash, expiresAt] of this.#codes) if (expiresAt <= now) this.#codes.delete(hash)
    const code = generatePairingCode()
    this.#codes.set(sha256(code), now + EMBED_CODE_TTL_MS)
    return code
  }

  consume(code: string, now = Date.now()) {
    const hash = sha256(normalizePairingCode(code))
    const expiresAt = this.#codes.get(hash)
    this.#codes.delete(hash)
    return expiresAt !== undefined && expiresAt > now
  }
}

function embedDevices(db: Database): string[] {
  const row = db.prepare('SELECT value FROM preferences WHERE key = ?').get(EMBED_DEVICES_KEY) as
    | { value: string }
    | undefined
  try {
    const ids = JSON.parse(row?.value ?? '[]')
    return Array.isArray(ids) ? ids.filter((id) => typeof id === 'string') : []
  } catch {
    return []
  }
}

export function pairEmbedded(db: Database, cookies: string | undefined, userAgent: string, now = Date.now()) {
  const token = readCookie(cookies, EMBED_COOKIE)
  const known = findDeviceBySession(db, token, now - SESSION_MAX_AGE_SECONDS * 1000)
  if (known && token) return { device: known, token, revoked: [] }
  return transaction(db, () => {
    const created = createDevice(db, userAgent, now, copyOf(devicesCopy).codex)
    const ids = [created.device.id, ...embedDevices(db)]
    const revoked = ids.slice(EMBED_DEVICES_LIMIT)
    for (const id of revoked) revokeDevice(db, id, now)
    db.prepare(
      'INSERT INTO preferences (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    ).run(EMBED_DEVICES_KEY, JSON.stringify(ids.slice(0, EMBED_DEVICES_LIMIT)))
    return { ...created, revoked }
  })
}

export function embedUrl(origin: string, code: string, path = '/') {
  return linkWith(new URL(EMBED_PATH, origin), code, path)
}
