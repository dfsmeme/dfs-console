import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { lstat, readdir, rm, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'
import { copyOf } from '@dfs/contracts'
import type { Skipped } from '../shared/api.ts'
import type { Blobs } from './blobs.ts'
import { folderCopy } from './copy/folder.ts'
import { kindOf } from './files.ts'
import {
  cleanEntryPath,
  comparePaths,
  DEFAULT_LIMITS,
  type PackageFile,
  type PackageLimits,
  type PackageRead,
  SKIP,
  stripSingleTop,
} from './zip.ts'

const SNIFF_BYTES = 8192
export const GIT_DIR = '.git'
export const SKIP_GIT = (): string => copyOf(folderCopy).gitInternal
export const FOLDER_NOT_ABSOLUTE = (): string => copyOf(folderCopy).needFullPath

interface Found {
  file: string
  path: string
  size: number
}

export function folderOf(input: string): { ok: true; dir: string } | { ok: false; error: string } {
  const raw = input.trim()
  if (!raw) return { ok: false, error: copyOf(folderCopy).needPath }
  const expanded = raw === '~' ? homedir() : raw.startsWith('~/') ? path.join(homedir(), raw.slice(2)) : raw
  if (!path.isAbsolute(expanded)) return { ok: false, error: FOLDER_NOT_ABSOLUTE() }
  return { ok: true, dir: path.resolve(expanded) }
}

export function folderName(dir: string) {
  return path.basename(dir)
}

async function walk(root: string, limits: PackageLimits) {
  const found: Found[] = []
  const skipped: Skipped[] = []
  let entries = 0
  let bytes = 0
  const visit = async (dir: string, prefix: string): Promise<string | null> => {
    let names: string[]
    try {
      names = (await readdir(dir)).sort()
    } catch (error) {
      skipped.push({ path: prefix || '.', reason: copyOf(folderCopy).unreadable((error as Error).message) })
      return null
    }
    for (const name of names) {
      const relative = prefix ? `${prefix}/${name}` : name
      const cleaned = cleanEntryPath(relative.normalize('NFC'))
      if (!cleaned.ok) {
        skipped.push({ path: relative, reason: cleaned.reason })
        continue
      }
      if (name === GIT_DIR) {
        skipped.push({ path: `${cleaned.path}/`, reason: SKIP_GIT() })
        continue
      }
      entries += 1
      if (entries > limits.entries) return copyOf(folderCopy).tooManyEntries(limits.entries)
      const full = path.join(dir, name)
      let info: Awaited<ReturnType<typeof lstat>>
      try {
        info = await lstat(full)
      } catch (error) {
        skipped.push({ path: cleaned.path, reason: copyOf(folderCopy).unreadable((error as Error).message) })
        continue
      }
      if (info.isSymbolicLink()) {
        skipped.push({ path: cleaned.path, reason: SKIP.link() })
        continue
      }
      if (info.isDirectory()) {
        const problem = await visit(full, relative)
        if (problem) return problem
        continue
      }
      if (!info.isFile()) {
        skipped.push({ path: cleaned.path, reason: SKIP.special() })
        continue
      }
      bytes += info.size
      if (bytes > limits.unpacked) return copyOf(folderCopy).tooLarge(Math.round(limits.unpacked / 1_000_000_000))
      found.push({ file: full, path: cleaned.path, size: info.size })
    }
    return null
  }
  const problem = await visit(root, '')
  return { problem, found, skipped }
}

async function copyIn(source: string, blobs: Blobs, name: string): Promise<PackageFile | string> {
  const temp = blobs.tempFile()
  const hash = createHash('sha256')
  let size = 0
  const head: Buffer[] = []
  let headBytes = 0
  try {
    const stream = createReadStream(source)
    stream.on('data', (chunk: string | Buffer) => {
      const bytes = typeof chunk === 'string' ? Buffer.from(chunk) : chunk
      hash.update(bytes)
      size += bytes.length
      if (headBytes < SNIFF_BYTES) {
        head.push(bytes.subarray(0, SNIFF_BYTES - headBytes))
        headBytes += Math.min(bytes.length, SNIFF_BYTES - headBytes)
      }
    })
    await pipeline(stream, createWriteStream(temp))
  } catch (error) {
    await rm(temp, { force: true })
    return copyOf(folderCopy).unreadable((error as Error).message)
  }
  const stored = blobs.adopt(temp, hash.digest('hex'))
  return { path: name, hash: stored.hash, size, kind: kindOf(name, Buffer.concat(head)) }
}

export async function readFolder(input: string, blobs: Blobs, limits = DEFAULT_LIMITS): Promise<PackageRead> {
  const where = folderOf(input)
  if (!where.ok) return where
  try {
    const info = await stat(where.dir)
    if (!info.isDirectory()) return { ok: false, error: copyOf(folderCopy).notFolder(where.dir) }
  } catch {
    return { ok: false, error: copyOf(folderCopy).noFolder(where.dir) }
  }
  const walked = await walk(where.dir, limits)
  if (walked.problem) return { ok: false, error: walked.problem }
  const skipped = [...walked.skipped]
  const seen = new Set<string>()
  const accepted: Found[] = []
  for (const item of walked.found) {
    const key = item.path.toLowerCase()
    if (seen.has(key)) {
      skipped.push({ path: item.path, reason: SKIP.duplicate() })
      continue
    }
    seen.add(key)
    accepted.push(item)
  }
  const paths = stripSingleTop(accepted.map((item) => item.path))
  const files: PackageFile[] = []
  for (const [index, item] of accepted.entries()) {
    const name = paths[index] ?? item.path
    const result = await copyIn(item.file, blobs, name)
    if (typeof result === 'string') skipped.push({ path: item.path, reason: result })
    else files.push(result)
  }
  files.sort((a, b) => comparePaths(a.path, b.path))
  return { ok: true, files, skipped }
}
