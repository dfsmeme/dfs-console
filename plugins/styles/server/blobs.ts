import { createHash, randomBytes } from 'node:crypto'
import {
  closeSync,
  createReadStream,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import path from 'node:path'
import { copyOf } from '@dfs/contracts'
import { blobsCopy } from './copy/blobs.ts'

export const BLOBS_DIR = 'blobs'
export const TMP_DIR = 'tmp'
const HASH_PATTERN = /^[0-9a-f]{64}$/

export interface Stored {
  hash: string
  size: number
}

export function hashFile(file: string) {
  return new Promise<string>((resolve, reject) => {
    const hash = createHash('sha256')
    createReadStream(file)
      .on('data', (chunk) => hash.update(chunk))
      .on('end', () => resolve(hash.digest('hex')))
      .on('error', reject)
  })
}

export function readHead(file: string, limit: number) {
  const fd = openSync(file, 'r')
  try {
    const buffer = Buffer.alloc(limit)
    const read = readSync(fd, buffer, 0, limit, 0)
    return buffer.subarray(0, read)
  } finally {
    closeSync(fd)
  }
}

export class Blobs {
  readonly #dir: string
  readonly #tmp: string

  constructor(dataDir: string) {
    this.#dir = path.join(dataDir, BLOBS_DIR)
    this.#tmp = path.join(dataDir, TMP_DIR)
  }

  clearTemp() {
    rmSync(this.#tmp, { recursive: true, force: true })
  }

  tempFile(suffix = '') {
    mkdirSync(this.#tmp, { recursive: true })
    return path.join(this.#tmp, `${process.pid}-${randomBytes(6).toString('hex')}${suffix}`)
  }

  file(hash: string) {
    if (!HASH_PATTERN.test(hash)) throw new Error(copyOf(blobsCopy).badHash(hash))
    return path.join(this.#dir, hash.slice(0, 2), hash)
  }

  has(hash: string) {
    return existsSync(this.file(hash))
  }

  adopt(temp: string, hash: string): Stored {
    const target = this.file(hash)
    const size = statSync(temp).size
    if (existsSync(target)) {
      rmSync(temp, { force: true })
      return { hash, size }
    }
    mkdirSync(path.dirname(target), { recursive: true })
    renameSync(temp, target)
    return { hash, size }
  }

  async putFile(temp: string): Promise<Stored> {
    return this.adopt(temp, await hashFile(temp))
  }

  putBytes(bytes: Uint8Array): Stored {
    const hash = createHash('sha256').update(bytes).digest('hex')
    if (this.has(hash)) return { hash, size: bytes.byteLength }
    const temp = this.tempFile()
    try {
      writeFileSync(temp, bytes)
      return this.adopt(temp, hash)
    } catch (error) {
      rmSync(temp, { force: true })
      throw error
    }
  }

  read(hash: string) {
    try {
      return readFileSync(this.file(hash))
    } catch {
      return null
    }
  }

  size(hash: string) {
    try {
      return statSync(this.file(hash)).size
    } catch {
      return null
    }
  }

  discard(file: string) {
    rmSync(file, { force: true })
  }

  drop(hash: string) {
    rmSync(this.file(hash), { force: true })
  }
}
