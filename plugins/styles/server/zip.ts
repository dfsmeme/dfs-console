import { createHash } from 'node:crypto'
import { createWriteStream, rmSync } from 'node:fs'
import { pipeline } from 'node:stream/promises'
import { crc32 } from 'node:zlib'
import { copyOf } from '@dfs/contracts'
import yauzl, { type Entry, type ZipFile } from 'yauzl'
import { type FileKind, PACKAGE_ENTRIES_LIMIT, PACKAGE_UNPACKED_LIMIT, type Skipped } from '../shared/api.ts'
import type { Blobs } from './blobs.ts'
import { zipCopy } from './copy/zip.ts'
import { kindOf } from './files.ts'

export const PATH_LIMIT = 1024
const SNIFF_BYTES = 8192
const UTF8_FLAG = 0x800
const ENCRYPTED_FLAG = 0x1
const UNICODE_PATH_FIELD = 0x7075
const UNIX = 3
const TYPE_MASK = 0o170000
const REGULAR = 0o100000
const DIRECTORY = 0o040000
const SYMLINK = 0o120000

export const SKIP = {
  absolute: (): string => copyOf(zipCopy).absolute,
  parent: (): string => copyOf(zipCopy).dotDot,
  link: (): string => copyOf(zipCopy).link,
  special: (): string => copyOf(zipCopy).notFile,
  encrypted: (): string => copyOf(zipCopy).encrypted,
  method: (): string => copyOf(zipCopy).method,
  control: (): string => copyOf(zipCopy).control,
  long: (): string => copyOf(zipCopy).pathTooLong(PATH_LIMIT),
  duplicate: (): string => copyOf(zipCopy).duplicate,
  mac: (): string => copyOf(zipCopy).macJunk,
  corrupt: (): string => copyOf(zipCopy).checksum,
} as const

export interface PackageFile {
  path: string
  hash: string
  size: number
  kind: FileKind
}

export interface PackageLimits {
  entries: number
  unpacked: number
}

export const DEFAULT_LIMITS: PackageLimits = { entries: PACKAGE_ENTRIES_LIMIT, unpacked: PACKAGE_UNPACKED_LIMIT }

export type PackageRead = { ok: true; files: PackageFile[]; skipped: Skipped[] } | { ok: false; error: string }

const utf8 = new TextDecoder('utf-8', { fatal: true })
const lenientUtf8 = new TextDecoder('utf-8')
const gb18030 = new TextDecoder('gb18030')

function isAscii(bytes: Uint8Array) {
  return bytes.every((byte) => byte < 0x80)
}

function unicodePath(raw: Buffer, extraFields: readonly { id: number; data: Buffer }[]) {
  const field = extraFields.find((item) => item.id === UNICODE_PATH_FIELD)
  if (!field || field.data.length < 5 || field.data[0] !== 1) return null
  if (field.data.readUInt32LE(1) !== crc32(raw)) return null
  try {
    return utf8.decode(field.data.subarray(5))
  } catch {
    return null
  }
}

export function decodeEntryName(raw: Buffer, flags: number, extraFields: readonly { id: number; data: Buffer }[]) {
  const name = (() => {
    if (flags & UTF8_FLAG) return lenientUtf8.decode(raw)
    const unicode = unicodePath(raw, extraFields)
    if (unicode !== null) return unicode
    if (isAscii(raw)) return raw.toString('latin1')
    try {
      return utf8.decode(raw)
    } catch {
      return gb18030.decode(raw)
    }
  })()
  return name.normalize('NFC')
}

function isControl(char: string) {
  const code = char.charCodeAt(0)
  return code < 0x20 || code === 0x7f
}

export type CleanPath = { ok: true; path: string; directory: boolean } | { ok: false; reason: string }

export function cleanEntryPath(name: string): CleanPath {
  const slashed = name.replaceAll('\\', '/')
  if ([...slashed].some(isControl)) return { ok: false, reason: SKIP.control() }
  if (slashed.startsWith('/') || /^[A-Za-z]:/.test(slashed)) return { ok: false, reason: SKIP.absolute() }
  const parts = slashed.split('/')
  if (parts.includes('..')) return { ok: false, reason: SKIP.parent() }
  const kept = parts.filter((part) => part !== '' && part !== '.')
  const directory = slashed.endsWith('/') || kept.length === 0
  const path = kept.join('/')
  if (path.length > PATH_LIMIT) return { ok: false, reason: SKIP.long() }
  if (path === '__MACOSX' || path.startsWith('__MACOSX/') || kept.at(-1) === '.DS_Store')
    return { ok: false, reason: SKIP.mac() }
  return { ok: true, path, directory }
}

function entryType(entry: Entry) {
  if (entry.versionMadeBy >> 8 !== UNIX) return null
  const mode = (entry.externalFileAttributes >>> 16) & TYPE_MASK
  return mode === 0 ? null : mode
}

export function stripSingleTop(paths: readonly string[]) {
  if (!paths.length) return paths
  const first = paths[0]?.split('/')[0]
  const shared = paths.every((item) => item.includes('/') && item.split('/')[0] === first)
  return shared ? paths.map((item) => item.slice(item.indexOf('/') + 1)) : paths
}

function openZip(file: string) {
  return new Promise<ZipFile>((resolve, reject) =>
    yauzl.open(file, { lazyEntries: true, autoClose: false, decodeStrings: false }, (error, zip) =>
      error || !zip ? reject(error ?? new Error(copyOf(zipCopy).cantOpen)) : resolve(zip),
    ),
  )
}

function readEntries(zip: ZipFile) {
  return new Promise<Entry[]>((resolve, reject) => {
    const entries: Entry[] = []
    zip.on('entry', (entry: Entry) => {
      entries.push(entry)
      zip.readEntry()
    })
    zip.on('end', () => resolve(entries))
    zip.on('error', reject)
    zip.readEntry()
  })
}

function openStream(zip: ZipFile, entry: Entry) {
  return new Promise<NodeJS.ReadableStream>((resolve, reject) =>
    zip.openReadStream(entry, (error, stream) =>
      error || !stream ? reject(error ?? new Error(copyOf(zipCopy).cantReadEntries)) : resolve(stream),
    ),
  )
}

interface Accepted {
  entry: Entry
  path: string
}

async function extract(zip: ZipFile, entry: Entry, blobs: Blobs, name: string): Promise<PackageFile | string> {
  const temp = blobs.tempFile()
  const hash = createHash('sha256')
  let crc = 0
  let size = 0
  const head: Buffer[] = []
  let headBytes = 0
  try {
    const stream = await openStream(zip, entry)
    stream.on('data', (chunk: Buffer) => {
      hash.update(chunk)
      crc = crc32(chunk, crc)
      size += chunk.length
      if (headBytes < SNIFF_BYTES) {
        head.push(chunk.subarray(0, SNIFF_BYTES - headBytes))
        headBytes += Math.min(chunk.length, SNIFF_BYTES - headBytes)
      }
    })
    await pipeline(stream, createWriteStream(temp))
  } catch (error) {
    rmSync(temp, { force: true })
    return copyOf(zipCopy).unreadable((error as Error).message)
  }
  if (crc >>> 0 !== entry.crc32 >>> 0) {
    rmSync(temp, { force: true })
    return SKIP.corrupt()
  }
  const stored = blobs.adopt(temp, hash.digest('hex'))
  return { path: name, hash: stored.hash, size, kind: kindOf(name, Buffer.concat(head)) }
}

type Scan = { ok: true; accepted: Accepted[]; skipped: Skipped[] } | { ok: false; error: string }

async function scan(zip: ZipFile, limits: PackageLimits): Promise<Scan> {
  if (zip.entryCount > limits.entries) return { ok: false, error: copyOf(zipCopy).tooManyEntries(limits.entries) }
  let entries: Entry[]
  try {
    entries = await readEntries(zip)
  } catch (error) {
    return { ok: false, error: copyOf(zipCopy).dirUnreadable((error as Error).message) }
  }
  const skipped: Skipped[] = []
  const accepted: Accepted[] = []
  const seen = new Set<string>()
  let unpacked = 0
  for (const entry of entries) {
    const name = decodeEntryName(entry.fileName as unknown as Buffer, entry.generalPurposeBitFlag, entry.extraFields)
    const cleaned = cleanEntryPath(name)
    if (!cleaned.ok) {
      skipped.push({ path: name, reason: cleaned.reason })
      continue
    }
    const type = entryType(entry)
    if (type === SYMLINK) {
      skipped.push({ path: cleaned.path, reason: SKIP.link() })
      continue
    }
    if (cleaned.directory || type === DIRECTORY) continue
    if (type !== null && type !== REGULAR) {
      skipped.push({ path: cleaned.path, reason: SKIP.special() })
      continue
    }
    if (entry.generalPurposeBitFlag & ENCRYPTED_FLAG) {
      skipped.push({ path: cleaned.path, reason: SKIP.encrypted() })
      continue
    }
    if (entry.compressionMethod !== 0 && entry.compressionMethod !== 8) {
      skipped.push({ path: cleaned.path, reason: SKIP.method() })
      continue
    }
    const key = cleaned.path.toLowerCase()
    if (seen.has(key)) {
      skipped.push({ path: cleaned.path, reason: SKIP.duplicate() })
      continue
    }
    seen.add(key)
    unpacked += entry.uncompressedSize
    if (unpacked > limits.unpacked)
      return { ok: false, error: copyOf(zipCopy).tooLarge(Math.round(limits.unpacked / 1_000_000_000)) }
    accepted.push({ entry, path: cleaned.path })
  }
  const paths = stripSingleTop(accepted.map((item) => item.path))
  return { ok: true, accepted: accepted.map((item, index) => ({ ...item, path: paths[index] ?? item.path })), skipped }
}

async function withZip<T>(file: string, run: (zip: ZipFile) => Promise<T>): Promise<T | { ok: false; error: string }> {
  let zip: ZipFile
  try {
    zip = await openZip(file)
  } catch (error) {
    return { ok: false, error: copyOf(zipCopy).notZip((error as Error).message) }
  }
  try {
    return await run(zip)
  } finally {
    zip.close()
  }
}

export async function readPackage(file: string, blobs: Blobs, limits = DEFAULT_LIMITS): Promise<PackageRead> {
  return withZip(file, async (zip): Promise<PackageRead> => {
    const scanned = await scan(zip, limits)
    if (!scanned.ok) return scanned
    const { accepted, skipped } = scanned
    const files: PackageFile[] = []
    for (const item of accepted) {
      const result = await extract(zip, item.entry, blobs, item.path)
      if (typeof result === 'string') skipped.push({ path: item.path, reason: result })
      else files.push(result)
    }
    files.sort((a, b) => comparePaths(a.path, b.path))
    return { ok: true, files, skipped }
  })
}

async function readSmall(zip: ZipFile, entry: Entry, limit: number) {
  const stream = await openStream(zip, entry)
  return new Promise<Buffer | null>((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    stream.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size <= limit) chunks.push(chunk)
    })
    stream.on('end', () => resolve(size <= limit ? Buffer.concat(chunks) : null))
    stream.on('error', reject)
  })
}

export async function readPackageFile(file: string, path: string, limit: number, limits = DEFAULT_LIMITS) {
  const result = await withZip(file, async (zip) => {
    const scanned = await scan(zip, limits)
    if (!scanned.ok) return scanned
    const item = scanned.accepted.find((candidate) => candidate.path === path)
    if (!item || item.entry.uncompressedSize > limit) return { ok: true as const, bytes: null }
    try {
      return { ok: true as const, bytes: await readSmall(zip, item.entry, limit) }
    } catch {
      return { ok: true as const, bytes: null }
    }
  })
  return result.ok ? result.bytes : null
}

export function comparePaths(a: string, b: string) {
  return a < b ? -1 : a > b ? 1 : 0
}
