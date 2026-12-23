import { randomBytes } from 'node:crypto'
import type { PairResponse } from '../shared/api.ts'
import type { Database } from './db.ts'
import { sha256 } from './hash.ts'

export const PAIRING_CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'
export const PAIRING_CODE_LENGTH = 12
export const PAIRING_CODE_TTL_MS = 10 * 60 * 1000

export type ConsumeFailure = Extract<PairResponse, { ok: false }>['reason']
export type ConsumeResult = { ok: true } | { ok: false; reason: ConsumeFailure }

export function generatePairingCode() {
  let code = ''
  for (const byte of randomBytes(PAIRING_CODE_LENGTH))
    code += PAIRING_CODE_ALPHABET[byte % PAIRING_CODE_ALPHABET.length]
  return code
}

export function normalizePairingCode(code: string) {
  return code.toUpperCase().replace(/[^0-9A-Z]/g, '')
}

export function formatPairingCode(code: string) {
  return (
    normalizePairingCode(code)
      .match(/.{1,4}/g)
      ?.join('-') ?? ''
  )
}

export function issuePairingCode(db: Database, now = Date.now()) {
  const code = generatePairingCode()
  db.prepare('INSERT INTO pairing_codes (code_hash, created_at, expires_at) VALUES (?, ?, ?)').run(
    sha256(code),
    now,
    now + PAIRING_CODE_TTL_MS,
  )
  db.prepare('DELETE FROM pairing_codes WHERE expires_at < ?').run(now - PAIRING_CODE_TTL_MS)
  return { code, expiresAt: now + PAIRING_CODE_TTL_MS }
}

export function consumePairingCode(db: Database, code: string, now = Date.now()): ConsumeResult {
  const hash = sha256(normalizePairingCode(code))
  const consumed = db
    .prepare(
      'UPDATE pairing_codes SET used_at = ? WHERE code_hash = ? AND used_at IS NULL AND expires_at > ? RETURNING code_hash',
    )
    .get(now, hash, now)
  if (consumed) return { ok: true }
  const row = db.prepare('SELECT used_at, expires_at FROM pairing_codes WHERE code_hash = ?').get(hash) as
    | { used_at: number | null; expires_at: number }
    | undefined
  if (!row) return { ok: false, reason: 'unknown' }
  if (row.used_at !== null) return { ok: false, reason: 'used' }
  return { ok: false, reason: 'expired' }
}
