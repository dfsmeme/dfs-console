import { expect, test } from 'vitest'
import { Sha256, sha256OfBlob } from './sha256'

const reference = async (bytes: Uint8Array<ArrayBuffer>) =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((b) => b.toString(16).padStart(2, '0')).join('')

test('matches WebCrypto for sizes around block edges, fed in odd pieces', async () => {
  for (const size of [0, 1, 55, 56, 63, 64, 65, 119, 120, 1000, 70_001]) {
    const bytes = new Uint8Array(size).map((_, index) => (index * 31 + 7) & 0xff)
    const hash = new Sha256()
    for (let at = 0; at < size; at += 37) hash.update(bytes.subarray(at, at + 37))
    expect(hash.hex()).toBe(await reference(bytes))
  }
})

test('hashes a blob in reads and reports progress', async () => {
  const bytes = new Uint8Array(9 * 1024 * 1024 + 5).map((_, index) => index & 0xff)
  const seen: number[] = []
  expect(await sha256OfBlob(new Blob([bytes]), (n) => seen.push(n))).toBe(await reference(bytes))
  expect(seen.at(-1)).toBe(bytes.length)
})
