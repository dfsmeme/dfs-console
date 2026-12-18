import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify } from 'node:crypto'
import { PAIRING_CODE_ALPHABET } from '../pairing-codes.ts'
import type { SecretStore } from '../secrets.ts'

const SECRET = 'remote-identity'
const SPKI_ED25519_PREFIX = Buffer.from('302a300506032b6570032100', 'hex')

export interface Identity {
  publicKey: string
  fingerprint: string
  sign(message: string): string
}

export function publicKeyObject(publicKey: string) {
  const raw = Buffer.from(publicKey, 'base64')
  if (raw.length !== 32 || raw.toString('base64') !== publicKey) throw new Error('bad public key')
  return createPublicKey({ key: Buffer.concat([SPKI_ED25519_PREFIX, raw]), format: 'der', type: 'spki' })
}

export function fingerprintOf(publicKey: string) {
  const digest = createHash('sha256').update(Buffer.from(publicKey, 'base64')).digest()
  let out = ''
  for (let i = 0; i < 16; i++) out += PAIRING_CODE_ALPHABET[digest[i] % PAIRING_CODE_ALPHABET.length]
  return out.match(/.{4}/g)?.join('-') ?? out
}

export function verifySignature(publicKey: string, message: string, signature: string) {
  try {
    return verify(null, Buffer.from(message), publicKeyObject(publicKey), Buffer.from(signature, 'base64'))
  } catch {
    return false
  }
}

export function identityFromPem(pem: string): Identity {
  const privateKey = createPrivateKey(pem)
  const der = createPublicKey(privateKey).export({ format: 'der', type: 'spki' })
  const publicKey = der.subarray(der.length - 32).toString('base64')
  return {
    publicKey,
    fingerprint: fingerprintOf(publicKey),
    sign: (message) => sign(null, Buffer.from(message), privateKey).toString('base64'),
  }
}

export function loadIdentity(secrets: Pick<SecretStore, 'get' | 'set'>): Identity {
  let pem = secrets.get(SECRET)
  if (!pem) {
    pem = generateKeyPairSync('ed25519').privateKey.export({ format: 'pem', type: 'pkcs8' }).toString()
    secrets.set(SECRET, pem)
  }
  return identityFromPem(pem)
}
