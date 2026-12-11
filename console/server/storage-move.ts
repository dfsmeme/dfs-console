import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream, type Stats } from 'node:fs'
import { chmod, lstat, mkdir, readdir, readlink, rename, rm, rmdir, stat, symlink, utimes } from 'node:fs/promises'
import { join } from 'node:path'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { bothOf, copyOf, type LocalizedText, localized } from '@dfs/contracts'
import type { StorageMoveMode } from '../shared/api.ts'
import { storageMoveCopy } from './copy/storage-move.ts'

export interface MoveProgress {
  phase: 'moving' | 'verifying'
  mode: StorageMoveMode
  doneBytes: number
  totalBytes: number
  doneFiles: number
  totalFiles: number
  current: string | null
}

export interface MoveOptions {
  from: string
  to: string
  prefixes: string[]
  onProgress?: (progress: MoveProgress) => void
  sameDevice?: (from: string, to: string) => Promise<boolean>
  renameDir?: (from: string, to: string) => Promise<void>
  hashFile?: (file: string) => Promise<string>
}

export type MoveResult = { ok: true; mode: StorageMoveMode } | { ok: false; error: string }

const RENAME_FALLBACK = new Set(['EXDEV', 'EPERM', 'EBUSY', 'EACCES'])

const ERRNO_TEXT: Record<string, LocalizedText> = {
  ENOSPC: bothOf(storageMoveCopy, 'diskFull'),
  EDQUOT: bothOf(storageMoveCopy, 'quota'),
  EACCES: bothOf(storageMoveCopy, 'denied'),
  EPERM: bothOf(storageMoveCopy, 'denied'),
  EROFS: bothOf(storageMoveCopy, 'readOnly'),
  EIO: bothOf(storageMoveCopy, 'io'),
  ENOENT: bothOf(storageMoveCopy, 'noFile'),
  EEXIST: bothOf(storageMoveCopy, 'exists'),
  ENOTEMPTY: bothOf(storageMoveCopy, 'notEmpty'),
  EBUSY: bothOf(storageMoveCopy, 'busy'),
  EXDEV: bothOf(storageMoveCopy, 'crossDevice'),
  ENAMETOOLONG: bothOf(storageMoveCopy, 'nameTooLong'),
  EMFILE: bothOf(storageMoveCopy, 'tooManyOpen'),
}

export function describeFsError(error: unknown) {
  const code = (error as NodeJS.ErrnoException).code
  if (code && ERRNO_TEXT[code]) return copyOf(storageMoveCopy).errno(localized(ERRNO_TEXT[code]), code)
  return (error as Error).message
}

class MoveError extends Error {}

function fail(action: string, rel: string, error: unknown): never {
  throw new MoveError(copyOf(storageMoveCopy).actionFailed(action, rel, describeFsError(error)))
}

interface Entry {
  rel: string
  kind: 'dir' | 'file' | 'link'
  size: number
  mode: number
  atime: number
  mtime: number
}

async function exists(path: string) {
  try {
    await lstat(path)
    return true
  } catch {
    return false
  }
}

export async function hasFiles(dir: string) {
  try {
    return (await readdir(dir)).length > 0
  } catch {
    return false
  }
}

async function defaultSameDevice(from: string, to: string) {
  const [a, b] = await Promise.all([stat(from), stat(to)])
  return a.dev === b.dev
}

export async function sha256File(file: string) {
  const hash = createHash('sha256')
  await pipeline(createReadStream(file), hash)
  return hash.digest('hex')
}

async function walk(root: string, rel: string, entries: Entry[]) {
  const dir = join(root, rel)
  let names: string[]
  try {
    names = (await readdir(dir)).sort()
  } catch (error) {
    fail(copyOf(storageMoveCopy).read, rel, error)
  }
  for (const name of names) {
    const childRel = join(rel, name)
    let info: Stats
    try {
      info = await lstat(join(root, childRel))
    } catch (error) {
      fail(copyOf(storageMoveCopy).read, childRel, error)
    }
    const base = { rel: childRel, size: 0, mode: info.mode, atime: info.atimeMs / 1000, mtime: info.mtimeMs / 1000 }
    if (info.isSymbolicLink()) entries.push({ ...base, kind: 'link' })
    else if (info.isDirectory()) {
      entries.push({ ...base, kind: 'dir' })
      await walk(root, childRel, entries)
    } else if (info.isFile()) entries.push({ ...base, kind: 'file', size: info.size })
  }
}

async function copyFileCounting(src: string, dest: string, onBytes: (count: number) => void) {
  const hash = createHash('sha256')
  const counter = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      hash.update(chunk)
      onBytes(chunk.length)
      done(null, chunk)
    },
  })
  await pipeline(createReadStream(src), counter, createWriteStream(dest, { flags: 'wx' }))
  return hash.digest('hex')
}

async function renameAll(options: MoveOptions, prefixes: string[]): Promise<MoveResult> {
  const renameDir = options.renameDir ?? rename
  const moved: string[] = []
  for (const prefix of prefixes) {
    const target = join(options.to, prefix)
    try {
      if (await exists(target)) await rmdir(target)
      await renameDir(join(options.from, prefix), target)
      moved.push(prefix)
    } catch (error) {
      for (const done of moved.reverse()) {
        await renameDir(join(options.to, done), join(options.from, done)).catch(() => {})
      }
      if (RENAME_FALLBACK.has((error as NodeJS.ErrnoException).code ?? '')) return copyAll(options, prefixes)
      return { ok: false, error: copyOf(storageMoveCopy).moveFailed(prefix, describeFsError(error)) }
    }
  }
  options.onProgress?.({
    phase: 'moving',
    mode: 'rename',
    doneBytes: 0,
    totalBytes: 0,
    doneFiles: 0,
    totalFiles: 0,
    current: null,
  })
  return { ok: true, mode: 'rename' }
}

async function copyAll(options: MoveOptions, prefixes: string[]): Promise<MoveResult> {
  const { from, to } = options
  const hashFile = options.hashFile ?? sha256File
  const created: string[] = []
  const progress: MoveProgress = {
    phase: 'moving',
    mode: 'copy',
    doneBytes: 0,
    totalBytes: 0,
    doneFiles: 0,
    totalFiles: 0,
    current: null,
  }
  const report = () => options.onProgress?.({ ...progress })
  try {
    const entries: Entry[] = []
    for (const prefix of prefixes) {
      const info = await lstat(join(from, prefix)).catch((error) => fail(copyOf(storageMoveCopy).read, prefix, error))
      entries.push({
        rel: prefix,
        kind: 'dir',
        size: 0,
        mode: info.mode,
        atime: info.atimeMs / 1000,
        mtime: info.mtimeMs / 1000,
      })
      await walk(from, prefix, entries)
    }
    const files = entries.filter((entry) => entry.kind === 'file')
    progress.totalBytes = files.reduce((sum, entry) => sum + entry.size, 0)
    progress.totalFiles = files.length
    report()
    const hashes = new Map<string, string>()
    for (const prefix of prefixes) {
      const target = join(to, prefix)
      if (await exists(target)) await rmdir(target).catch((error) => fail(copyOf(storageMoveCopy).clear, prefix, error))
      created.push(target)
    }
    for (const entry of entries) {
      const src = join(from, entry.rel)
      const dest = join(to, entry.rel)
      progress.current = entry.rel
      if (entry.kind === 'dir') {
        await mkdir(dest).catch((error) => fail(copyOf(storageMoveCopy).create, entry.rel, error))
        continue
      }
      if (entry.kind === 'link') {
        const linkTarget = await readlink(src).catch((error) => fail(copyOf(storageMoveCopy).read, entry.rel, error))
        await symlink(linkTarget, dest).catch((error) => fail(copyOf(storageMoveCopy).create, entry.rel, error))
        continue
      }
      report()
      const hash = await copyFileCounting(src, dest, (count) => {
        progress.doneBytes += count
        report()
      }).catch((error) => fail(copyOf(storageMoveCopy).copy, entry.rel, error))
      await chmod(dest, entry.mode & 0o7777).catch(() => {})
      await utimes(dest, entry.atime, entry.mtime).catch(() => {})
      hashes.set(entry.rel, hash)
      progress.doneFiles += 1
      report()
    }
    progress.phase = 'verifying'
    progress.doneBytes = 0
    progress.doneFiles = 0
    for (const entry of files) {
      progress.current = entry.rel
      report()
      const dest = join(to, entry.rel)
      const info = await stat(dest).catch((error) => fail(copyOf(storageMoveCopy).verify, entry.rel, error))
      const hash = await hashFile(dest).catch((error) => fail(copyOf(storageMoveCopy).verify, entry.rel, error))
      if (info.size !== entry.size || hash !== hashes.get(entry.rel)) {
        throw new MoveError(copyOf(storageMoveCopy).mismatch(entry.rel))
      }
      progress.doneBytes += entry.size
      progress.doneFiles += 1
      report()
    }
    for (const entry of entries.filter((item) => item.kind === 'dir').reverse()) {
      await utimes(join(to, entry.rel), entry.atime, entry.mtime).catch(() => {})
    }
  } catch (error) {
    for (const dir of created) await rm(dir, { recursive: true, force: true }).catch(() => {})
    return { ok: false, error: error instanceof MoveError ? error.message : describeFsError(error) }
  }
  return { ok: true, mode: 'copy' }
}

export async function removePrefixes(dir: string, prefixes: string[]) {
  const leftovers: string[] = []
  for (const prefix of prefixes) {
    await rm(join(dir, prefix), { recursive: true, force: true }).catch((error) =>
      leftovers.push(`${join(dir, prefix)}: ${describeFsError(error)}`),
    )
  }
  return leftovers
}

export interface PrefixSize {
  prefix: string
  files: number
  bytes: number
}

async function measure(path: string, size: { files: number; bytes: number }) {
  const info = await lstat(path)
  if (info.isFile()) {
    size.files += 1
    size.bytes += info.size
    return
  }
  if (!info.isDirectory()) return
  for (const name of await readdir(path)) await measure(join(path, name), size)
}

export async function measurePrefixes(dir: string, prefixes: string[]): Promise<PrefixSize[]> {
  const sizes: PrefixSize[] = []
  for (const prefix of prefixes) {
    const size = { files: 0, bytes: 0 }
    await measure(join(dir, prefix), size).catch(() => {})
    sizes.push({ prefix, ...size })
  }
  return sizes
}

export async function prefixesToMove(from: string, prefixes: string[]) {
  const found: string[] = []
  for (const prefix of prefixes) {
    if (await hasFiles(join(from, prefix))) found.push(prefix)
  }
  return found
}

export async function conflictingPrefixes(to: string, prefixes: string[]) {
  const found: string[] = []
  for (const prefix of prefixes) {
    const target = join(to, prefix)
    if (!(await exists(target))) continue
    const info = await lstat(target)
    if (!info.isDirectory() || (await hasFiles(target))) found.push(prefix)
  }
  return found
}

export async function moveStorage(options: MoveOptions): Promise<MoveResult> {
  if (options.prefixes.length === 0) return { ok: true, mode: 'rename' }
  const same = await (options.sameDevice ?? defaultSameDevice)(options.from, options.to).catch(() => false)
  return same ? renameAll(options, options.prefixes) : copyAll(options, options.prefixes)
}
