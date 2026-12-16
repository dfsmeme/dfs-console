import { createHash, createPublicKey, type KeyObject, sign, verify } from 'node:crypto'
import { copyOf } from '@dfs/contracts'
import type { UpdateFailureKind } from '@dfs/contracts/desktop'
import { envelopeCopy } from './copy/envelope.ts'

export const MAX_MANIFEST_BYTES = 1024 * 1024

const DAY = 24 * 60 * 60 * 1000
export const MANIFEST_VALID_MS = 60 * DAY
export const RENEW_BEFORE_MS = 14 * DAY
export const MAX_FUTURE_ISSUE_MS = DAY

const SPKI_ED25519_PREFIX = Buffer.from('302a300506032b6570032100', 'hex')

export interface TrustedKey {
  id: string
  publicKey: string
}

export interface VerifiedEnvelope {
  body: unknown
  digest: string
  keyId: string
}

export interface SeenManifest {
  sequence: number
  digest: string
}

export class ManifestError extends Error {
  readonly kind: Extract<UpdateFailureKind, 'bad-content' | 'bad-signature' | 'expired' | 'rollback'>

  constructor(kind: ManifestError['kind'], reason: string) {
    super(reason)
    this.kind = kind
  }
}

function rawKey(publicKey: string) {
  const raw = Buffer.from(publicKey, 'base64')
  if (raw.length !== 32) throw new Error(copyOf(envelopeCopy).badKey)
  return raw
}

export function keyIdOf(publicKey: string) {
  return createHash('sha256').update(rawKey(publicKey)).digest('hex').slice(0, 16)
}

export function fingerprintOf(publicKey: string) {
  const hex = createHash('sha256').update(rawKey(publicKey)).digest('hex')
  return hex.match(/.{4}/g)?.join(' ') ?? hex
}

export function trustedKey(publicKey: string): TrustedKey {
  return { id: keyIdOf(publicKey), publicKey }
}

function publicKeyObject(publicKey: string) {
  return createPublicKey({ key: Buffer.concat([SPKI_ED25519_PREFIX, rawKey(publicKey)]), format: 'der', type: 'spki' })
}

export function publicKeyOf(privateKey: KeyObject) {
  const der = createPublicKey(privateKey).export({ format: 'der', type: 'spki' })
  return Buffer.from(der.subarray(SPKI_ED25519_PREFIX.length)).toString('base64')
}

export function canonicalJson(value: unknown): string {
  if (value === null || typeof value === 'boolean') return JSON.stringify(value)
  if (typeof value === 'string') return JSON.stringify(value)
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) throw new Error(copyOf(envelopeCopy).notInteger(value))
    return String(value)
  }
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, item]) => item !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`).join(',')}}`
  }
  throw new Error(copyOf(envelopeCopy).notJsonValue(typeof value))
}

export function signingContextOf(format: string) {
  return `${format}\n`
}

function signedBytes(format: string, payload: Buffer) {
  return Buffer.concat([Buffer.from(signingContextOf(format), 'utf8'), payload])
}

export function signEnvelope(format: string, body: unknown, privateKeys: KeyObject[]) {
  const payload = Buffer.from(canonicalJson(body), 'utf8')
  const signatures = privateKeys.map((key) => ({
    keyId: keyIdOf(publicKeyOf(key)),
    signature: sign(null, signedBytes(format, payload), key).toString('base64'),
  }))
  return `${JSON.stringify({ format, payload: payload.toString('base64'), signatures }, null, 2)}\n`
}

export function objectOf(value: unknown) {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null
}

export function badContent(reason: string): never {
  throw new ManifestError('bad-content', reason)
}

export function verifyEnvelope(format: string, text: string, keys: readonly TrustedKey[]): VerifiedEnvelope {
  const copy = copyOf(envelopeCopy)
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    badContent(copy.notJson)
  }
  const envelope = objectOf(raw)
  if (!envelope || envelope.format !== format) badContent(copy.notManifest)
  if (typeof envelope.payload !== 'string' || !Array.isArray(envelope.signatures)) badContent(copy.notManifest)
  const payload = Buffer.from(envelope.payload, 'base64')
  if (!payload.length || payload.toString('base64') !== envelope.payload) badContent(copy.notManifest)
  let keyId: string | null = null
  let known = false
  for (const item of envelope.signatures) {
    const entry = objectOf(item)
    if (!entry || typeof entry.keyId !== 'string' || typeof entry.signature !== 'string') continue
    const key = keys.find((candidate) => candidate.id === entry.keyId)
    if (!key) continue
    known = true
    const signature = Buffer.from(entry.signature, 'base64')
    let ok = false
    try {
      ok =
        signature.length === 64 && verify(null, signedBytes(format, payload), publicKeyObject(key.publicKey), signature)
    } catch {
      ok = false
    }
    if (ok) {
      keyId = key.id
      break
    }
  }
  if (!keyId) throw new ManifestError('bad-signature', known ? copy.badSignature : copy.unknownKey)
  let body: unknown
  try {
    body = JSON.parse(payload.toString('utf8'))
  } catch {
    badContent(copy.notJson)
  }
  return { body, digest: createHash('sha256').update(payload).digest('hex'), keyId }
}

export function stringField(value: unknown, field: string) {
  if (typeof value !== 'string') badContent(copyOf(envelopeCopy).missing(field))
  return value
}

export function timeField(value: unknown, field: string) {
  const text = stringField(value, field)
  if (!Number.isFinite(Date.parse(text))) badContent(copyOf(envelopeCopy).badField(field))
  return text
}

export function flagField(value: unknown, field: string) {
  if (value === undefined || value === null || value === false) return false
  if (value !== true) badContent(copyOf(envelopeCopy).badField(field))
  return true
}

export function sequenceField(value: unknown) {
  if (!Number.isSafeInteger(value) || (value as number) < 1) badContent(copyOf(envelopeCopy).badField('sequence'))
  return value as number
}

export interface ManifestMigration {
  note: string
  irreversible?: true
  manual?: true
}

export function migrationField(value: unknown): ManifestMigration | null {
  if (!value) return null
  const migration = objectOf(value)
  if (!migration) badContent(copyOf(envelopeCopy).badField('migration'))
  return {
    note: stringField(migration.note, 'migration.note'),
    ...(flagField(migration.irreversible, 'migration.irreversible') ? { irreversible: true as const } : {}),
    ...(flagField(migration.manual, 'migration.manual') ? { manual: true as const } : {}),
  }
}

export function migrationOf(options: {
  migrationNote: string | null
  irreversible?: boolean
  manualMigration?: boolean
}): ManifestMigration | null {
  if (!options.migrationNote) return null
  return {
    note: options.migrationNote,
    ...(options.irreversible ? { irreversible: true as const } : {}),
    ...(options.manualMigration ? { manual: true as const } : {}),
  }
}

export function checkFreshness(
  manifest: { issuedAt: string; expiresAt: string; sequence: number },
  digest: string,
  context: { now: number; seen: SeenManifest | null },
) {
  const copy = copyOf(envelopeCopy)
  const issued = Date.parse(manifest.issuedAt)
  const expires = Date.parse(manifest.expiresAt)
  if (expires <= issued) badContent(copy.badField('expiresAt'))
  if (context.now >= expires) throw new ManifestError('expired', copy.expired(manifest.expiresAt))
  if (issued > context.now + MAX_FUTURE_ISSUE_MS) throw new ManifestError('expired', copy.notYet(manifest.issuedAt))
  const seen = context.seen
  if (seen && manifest.sequence < seen.sequence)
    throw new ManifestError('rollback', copy.olderSequence(manifest.sequence, seen.sequence))
  if (seen && manifest.sequence === seen.sequence && digest !== seen.digest)
    throw new ManifestError('rollback', copy.sameSequence(manifest.sequence))
}

export function rollback(reason: string): never {
  throw new ManifestError('rollback', reason)
}

export function expiresAtOf(issuedAt: Date) {
  return new Date(issuedAt.getTime() + MANIFEST_VALID_MS).toISOString()
}
