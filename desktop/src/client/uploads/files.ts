import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { open, stat } from 'node:fs/promises'
import { UPLOAD_SAMPLE_BYTES } from '@dfs/contracts'

export interface FileIdentity {
  size: number
  mtimeMs: number
  ino: number
}

const BUSY_CODES = new Set(['EBUSY', 'EPERM', 'EACCES'])

export async function identityOf(path: string): Promise<FileIdentity | null> {
  const info = await stat(path).catch(() => null)
  if (!info?.isFile()) return null
  return { size: info.size, mtimeMs: Math.round(info.mtimeMs), ino: Number(info.ino) }
}

export type FileProblem = 'missing' | 'changed' | 'busy'

export async function sampleOf(path: string, size: number) {
  const length = Math.min(size, UPLOAD_SAMPLE_BYTES)
  const handle = await open(path, 'r')
  try {
    const head = Buffer.alloc(length)
    const tail = Buffer.alloc(length)
    await handle.read(head, 0, length, 0)
    await handle.read(tail, 0, length, Math.max(0, size - length))
    return { head: head.toString('base64'), tail: tail.toString('base64') }
  } finally {
    await handle.close()
  }
}

export async function checkFile(
  path: string,
  expected: FileIdentity,
  sample: { head: string; tail: string } | null,
): Promise<FileProblem | null> {
  let info: FileIdentity | null
  try {
    info = await identityOf(path)
  } catch (error) {
    return BUSY_CODES.has((error as NodeJS.ErrnoException).code ?? '') ? 'busy' : 'missing'
  }
  if (!info) return 'missing'
  if (info.size !== expected.size || info.mtimeMs !== expected.mtimeMs || info.ino !== expected.ino) return 'changed'
  if (!sample) return null
  try {
    const now = await sampleOf(path, info.size)
    return now.head === sample.head && now.tail === sample.tail ? null : 'changed'
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code ?? ''
    if (BUSY_CODES.has(code)) return 'busy'
    return code === 'ENOENT' ? 'missing' : 'busy'
  }
}

export function hashFile(path: string, signal?: AbortSignal) {
  return new Promise<string>((resolve, reject) => {
    const hash = createHash('sha256')
    const stream = createReadStream(path, { signal })
    stream.on('data', (chunk) => hash.update(chunk))
    stream.on('error', reject)
    stream.on('end', () => resolve(hash.digest('hex')))
  })
}

export function problemOf(error: unknown): FileProblem {
  const code = (error as NodeJS.ErrnoException)?.code ?? ''
  if (code === 'ENOENT' || code === 'ENOTDIR') return 'missing'
  return 'busy'
}
