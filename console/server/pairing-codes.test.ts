import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { type Database, openDataDir } from './db.ts'
import { sha256 } from './hash.ts'
import {
  consumePairingCode,
  generatePairingCode,
  issuePairingCode,
  PAIRING_CODE_ALPHABET,
  PAIRING_CODE_TTL_MS,
} from './pairing-codes.ts'
import { tempDir } from './testing.ts'

let db: Database
let data: ReturnType<typeof tempDir>

beforeEach(() => {
  data = tempDir()
  db = openDataDir(data.dir)
})

afterEach(() => {
  db.close()
  data.remove()
})

describe('generatePairingCode', () => {
  it('12 位，只用不易混的字符', () => {
    for (let i = 0; i < 200; i++) {
      const code = generatePairingCode()
      expect(code).toHaveLength(12)
      for (const ch of code) expect(PAIRING_CODE_ALPHABET).toContain(ch)
    }
    expect(PAIRING_CODE_ALPHABET).not.toMatch(/[01IO]/)
  })
})

describe('配对码', () => {
  it('库里只存哈希', () => {
    const { code } = issuePairingCode(db)
    const rows = db.prepare('SELECT code_hash FROM pairing_codes').all() as { code_hash: string }[]
    expect(rows).toEqual([{ code_hash: sha256(code) }])
    expect(JSON.stringify(rows)).not.toContain(code)
  })

  it('只能用一次', () => {
    const { code } = issuePairingCode(db)
    expect(consumePairingCode(db, code)).toEqual({ ok: true })
    expect(consumePairingCode(db, code)).toEqual({ ok: false, reason: 'used' })
  })

  it('10 分钟后失效', () => {
    const issuedAt = 1_000_000
    const { code, expiresAt } = issuePairingCode(db, issuedAt)
    expect(expiresAt - issuedAt).toBe(10 * 60 * 1000)
    expect(consumePairingCode(db, code, issuedAt + PAIRING_CODE_TTL_MS)).toEqual({ ok: false, reason: 'expired' })
    expect(consumePairingCode(db, code, issuedAt + PAIRING_CODE_TTL_MS - 1)).toEqual({ ok: true })
  })

  it('不认识的码', () => {
    issuePairingCode(db)
    expect(consumePairingCode(db, 'ABCDEFGHJKLM')).toEqual({ ok: false, reason: 'unknown' })
  })

  it('大小写和首尾空白不影响', () => {
    const { code } = issuePairingCode(db)
    expect(consumePairingCode(db, ` ${code.toLowerCase()} `)).toEqual({ ok: true })
  })

  it('多个码各自有效', () => {
    const first = issuePairingCode(db)
    const second = issuePairingCode(db)
    expect(consumePairingCode(db, second.code)).toEqual({ ok: true })
    expect(consumePairingCode(db, first.code)).toEqual({ ok: true })
  })

  it('另一个连接（pnpm pair）写的码，服务不用重启就能用', () => {
    const other = openDataDir(data.dir)
    const { code } = issuePairingCode(other)
    other.close()
    expect(consumePairingCode(db, code)).toEqual({ ok: true })
  })
})
