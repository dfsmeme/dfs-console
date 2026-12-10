import { createHash, randomBytes } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { pipeline } from 'node:stream/promises'

export async function sha256File(file: string, signal?: AbortSignal) {
  const hash = createHash('sha256')
  await pipeline(createReadStream(file), hash, { signal })
  return hash.digest('hex')
}

export function sha256Text(text: string | Buffer) {
  return createHash('sha256').update(text).digest('hex')
}

const CROCKFORD = '0123456789abcdefghjkmnpqrstvwxyz'

export function randomId(prefix: string, length = 20) {
  const bytes = randomBytes(length)
  let text = ''
  for (const byte of bytes) text += CROCKFORD[byte % 32]
  return `${prefix}_${text}`
}

export function fileKeyFor(hash: string, ext: string) {
  return `files/${hash.slice(0, 2)}/${hash}${ext}`
}
