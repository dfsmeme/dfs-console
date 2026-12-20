import { lstat, realpath } from 'node:fs/promises'
import path from 'node:path'
import { fileKeyFor } from './hash.ts'
import type { AssetRecord } from './library.ts'
import { fingerprint, type OpenFile, openStoredFile } from './open-file.ts'
import { hashing, SETTLE_MS } from './take-file.ts'

export async function unchanged(source: OpenFile) {
  const stamp = fingerprint(source.opened)
  return (
    fingerprint(await source.now()) === stamp &&
    fingerprint(await lstat(source.file, { bigint: true })) === stamp &&
    (await realpath(source.file)) === source.file
  )
}

export class VerifiedFiles {
  readonly #checks = new Map<string, { stamp: string; valid: boolean }>()

  async matches(source: OpenFile, record: Pick<AssetRecord, 'hash' | 'size'>, signal: AbortSignal) {
    if (source.opened.size !== BigInt(record.size)) return false
    const stamp = fingerprint(source.opened)
    const known = this.#checks.get(record.hash)
    const settled = Number(source.opened.ctimeNs / 1_000_000n) + SETTLE_MS < Date.now()
    const valid =
      known?.stamp === stamp ? known.valid : (await hashing(source.stream(), signal, () => {})) === record.hash
    if (!(await unchanged(source))) return false
    if (settled) this.#checks.set(record.hash, { stamp, valid })
    return valid
  }

  async stored(
    root: string,
    record: AssetRecord,
    signal = new AbortController().signal,
    independent = !!record.preservation,
  ): Promise<'ready' | 'missing' | 'conflict'> {
    if (record.fileKey !== fileKeyFor(record.hash, record.ext)) return 'conflict'
    const file = path.join(root, record.fileKey)
    const info = await lstat(file, { bigint: true }).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return null
      throw error
    })
    if (!info) return 'missing'
    if (
      !info.isFile() ||
      (independent && info.nlink !== 1n) ||
      info.size !== BigInt(record.size) ||
      (await realpath(file)) !== file
    )
      return 'conflict'
    const stamp = fingerprint(info)
    const known = this.#checks.get(record.hash)
    if (known?.stamp === stamp) return known.valid ? 'ready' : 'conflict'
    const source = await openStoredFile(root, record.fileKey)
    try {
      return fingerprint(source.opened) === stamp && (await this.matches(source, record, signal)) ? 'ready' : 'conflict'
    } finally {
      await source.close()
    }
  }
}
