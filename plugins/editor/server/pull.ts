import { createHash, randomBytes } from 'node:crypto'
import { constants, createReadStream, createWriteStream } from 'node:fs'
import { chmod, copyFile, link, lstat, mkdir, readdir, realpath, rename, rm, stat } from 'node:fs/promises'
import path from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { PullMethod } from '@dfs/contracts'
import { copyOf } from '@dfs/contracts'
import { pullCopy } from './copy/pull.ts'

export type { PullMethod }

export type PullSource =
  | { kind: 'local'; file: string }
  | { kind: 'http'; open: (signal: AbortSignal) => Promise<Response> }

export interface PullRequest {
  repoDir: string
  repoPath: string
  source: PullSource
  size: number
  hash: string
  signal?: AbortSignal
  onProgress?: (bytes: number) => void
  reflink?: (from: string, to: string) => Promise<void>
  hardlink?: boolean
}

export type PullResult = { ok: true; method: PullMethod | null } | { ok: false; error: string }

export const PULL_TEMP_MARK = '.dfs-pull-'
const PULLED_FILE_MODE = 0o644
const LINKED_FILE_MODE = 0o444

export function repoFilePath(repoDir: string, repoPath: string) {
  return path.join(repoDir, ...repoPath.split('/'))
}

export async function pathPresent(file: string) {
  try {
    await lstat(file)
    return true
  } catch {
    return false
  }
}

function isInside(child: string, parent: string) {
  const relative = path.relative(parent, child)
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative))
}

async function realDir(dir: string) {
  return realpath(dir).catch(() => path.resolve(dir))
}

export function tempNameFor(dest: string) {
  return path.join(path.dirname(dest), `.${path.basename(dest)}${PULL_TEMP_MARK}${randomBytes(4).toString('hex')}.part`)
}

export async function reflinkCopy(from: string, to: string) {
  await copyFile(from, to, constants.COPYFILE_EXCL | constants.COPYFILE_FICLONE_FORCE)
}

class Hasher extends Transform {
  readonly hash = createHash('sha256')
  readonly #onProgress: ((bytes: number) => void) | undefined
  bytes = 0

  constructor(onProgress?: (bytes: number) => void) {
    super()
    this.#onProgress = onProgress
  }

  override _transform(chunk: Buffer, _encoding: BufferEncoding, done: (error?: Error | null, data?: Buffer) => void) {
    this.hash.update(chunk)
    this.bytes += chunk.length
    this.#onProgress?.(this.bytes)
    done(null, chunk)
  }
}

async function streamInto(input: NodeJS.ReadableStream, temp: string, request: PullRequest) {
  const hasher = new Hasher(request.onProgress)
  await pipeline(input, hasher, createWriteStream(temp, { flags: 'wx', mode: PULLED_FILE_MODE }), {
    signal: request.signal,
  })
  const digest = hasher.hash.digest('hex')
  if (hasher.bytes !== request.size) throw new Error(copyOf(pullCopy).sizeMismatch(request.size, hasher.bytes))
  if (digest !== request.hash) throw new Error(copyOf(pullCopy).hashMismatch)
}

async function fill(temp: string, request: PullRequest): Promise<PullMethod> {
  const { source } = request
  if (source.kind === 'local') {
    try {
      await (request.reflink ?? reflinkCopy)(source.file, temp)
      const copied = await stat(temp)
      if (copied.size !== request.size) throw new Error(copyOf(pullCopy).sizeExpected(request.size))
      request.onProgress?.(copied.size)
      return 'reflink'
    } catch {
      await rm(temp, { force: true })
    }
    if (request.hardlink) {
      try {
        await link(source.file, temp)
        const linked = await stat(temp)
        if (linked.size !== request.size) throw new Error(copyOf(pullCopy).sizeExpected(request.size))
        await chmod(temp, LINKED_FILE_MODE)
        request.onProgress?.(linked.size)
        return 'link'
      } catch {
        await rm(temp, { force: true })
      }
    }
    await streamInto(createReadStream(source.file), temp, request)
    return 'copy'
  }
  const signal = request.signal ?? new AbortController().signal
  const res = await source.open(signal)
  if (!res.ok || !res.body) throw new Error(copyOf(pullCopy).noFile(res.status))
  await streamInto(Readable.fromWeb(res.body as import('node:stream/web').ReadableStream), temp, request)
  return 'download'
}

export async function pullAssetFile(request: PullRequest): Promise<PullResult> {
  const dest = repoFilePath(request.repoDir, request.repoPath)
  if (await pathPresent(dest)) return { ok: true, method: null }
  const dir = path.dirname(dest)
  let temp: string | null = null
  try {
    await mkdir(dir, { recursive: true })
    if (!isInside(await realDir(dir), await realDir(request.repoDir))) {
      return { ok: false, error: copyOf(pullCopy).symlink(path.dirname(request.repoPath)) }
    }
    temp = tempNameFor(dest)
    const method = await fill(temp, request)
    if (method !== 'link') await chmod(temp, PULLED_FILE_MODE)
    if (await pathPresent(dest)) {
      await rm(temp, { force: true })
      return { ok: true, method: null }
    }
    await rename(temp, dest)
    temp = null
    return { ok: true, method }
  } catch (error) {
    if (request.signal?.aborted) return { ok: false, error: copyOf(pullCopy).stopped }
    return { ok: false, error: (error as Error).message }
  } finally {
    if (temp) await rm(temp, { force: true }).catch(() => {})
  }
}

export async function removeStaleTemps(dirs: Iterable<string>, protectedFile: (file: string) => Promise<boolean>) {
  for (const dir of new Set(dirs)) {
    const names = await readdir(dir).catch(() => [] as string[])
    await Promise.all(
      names
        .filter((name) => name.startsWith('.') && name.includes(PULL_TEMP_MARK) && name.endsWith('.part'))
        .map(async (name) => {
          const file = path.join(dir, name)
          if (await protectedFile(file).catch(() => true)) return
          await rm(file, { force: true }).catch(() => {})
        }),
    )
  }
}
