import { type BigIntStats, constants } from 'node:fs'
import { type FileHandle, lstat, open, realpath } from 'node:fs/promises'
import path from 'node:path'
import type { Readable } from 'node:stream'
import {
  type HostPlatform,
  hostPlatform,
  isAbsoluteHostPath,
  isInsideHostPath,
  normalizeHostPath,
  relPathSegments,
} from '@dfs/contracts'
import { extensionOf, isMediaExtension } from './probe.ts'

export interface FileIdentity {
  dev: bigint
  ino: bigint
  size: bigint
  mtimeNs: bigint
  ctimeNs: bigint
}

export interface OpenFile {
  file: string
  opened: FileIdentity
  now(): Promise<FileIdentity>
  stream(start?: number, end?: number): Readable
  close(): Promise<void>
}

export type FileProblemCode =
  | 'outside'
  | 'missing'
  | 'link'
  | 'hidden'
  | 'folder'
  | 'notFile'
  | 'notMedia'
  | 'changing'
  | 'unreadable'

export class FileProblem extends Error {
  readonly code: FileProblemCode
  readonly ext: string

  constructor(code: FileProblemCode, ext = '') {
    super(code)
    this.name = 'FileProblem'
    this.code = code
    this.ext = ext
  }
}

export function identity(info: Pick<FileIdentity, 'dev' | 'ino'>) {
  return `${info.dev}-${info.ino}`
}
export function fingerprint(info: FileIdentity) {
  return [identity(info), info.size, info.mtimeNs, info.ctimeNs].join(':')
}

export async function pathMatches(file: string, expected: FileIdentity) {
  const info = await lstat(file, { bigint: true }).catch(() => null)
  return !!info && fingerprint(info) === fingerprint(expected)
}

export function sameContent(a: FileIdentity, b: FileIdentity) {
  return a.dev === b.dev && a.ino === b.ino && a.size === b.size && a.mtimeNs === b.mtimeNs
}

function handleFile(file: string, handle: FileHandle, opened: BigIntStats): OpenFile {
  return {
    file,
    opened,
    now: () => handle.stat({ bigint: true }),
    stream: (start = 0, end) => handle.createReadStream({ start, end, autoClose: false }),
    close: () => handle.close(),
  }
}

export async function openFile(file: string): Promise<OpenFile> {
  const handle = await open(file, 'r')
  try {
    return handleFile(file, handle, await handle.stat({ bigint: true }))
  } catch (error) {
    await handle.close()
    throw error
  }
}

export function projectRelPath(root: string, input: string, platform: HostPlatform = hostPlatform()) {
  let rel = platform === 'win32' ? input.replaceAll('\\', '/') : input
  if (isAbsoluteHostPath(input, platform)) {
    const full = normalizeHostPath(input, platform)
    const base = normalizeHostPath(root, platform)
    if (!full || !base || !isInsideHostPath(full, base, platform)) throw new FileProblem('outside')
    rel = full
      .slice(base.length)
      .replaceAll(platform === 'win32' ? '\\' : '/', '/')
      .replace(/^\/+/, '')
  }
  rel = rel.replace(/^(?:\.\/)+/, '').replace(/\/+$/, '')
  if (rel.split('/').includes('..')) throw new FileProblem('outside')
  if (rel === '' || rel === '.') throw new FileProblem('folder')
  const segments = relPathSegments(rel, { colon: platform === 'posix' })
  if (!segments) throw new FileProblem('missing')
  if (segments.some((segment) => segment.startsWith('.') || segment === 'node_modules')) throw new FileProblem('hidden')
  return segments.join('/')
}

function problemOf(error: unknown) {
  const code = (error as NodeJS.ErrnoException).code
  if (code === 'ENOENT' || code === 'ENOTDIR') return new FileProblem('missing')
  if (code === 'ELOOP') return new FileProblem('link')
  if (code === 'EACCES' || code === 'EPERM') return new FileProblem('unreadable')
  if (code === 'EBUSY') return new FileProblem('changing')
  return error
}

async function walkedStat(root: string, segments: readonly string[]) {
  let at = root
  let info: BigIntStats | null = null
  for (const segment of segments) {
    at = path.join(at, segment)
    info = await lstat(at, { bigint: true }).catch((error: unknown) => {
      throw problemOf(error)
    })
    if (info.isSymbolicLink()) throw new FileProblem('link')
  }
  return { full: at, info: info as BigIntStats }
}

export interface FoundFile {
  full: string
  info: BigIntStats
}

export async function inspectProjectFile(root: string, rel: string): Promise<FoundFile> {
  const found = await walkedStat(root, rel.split('/'))
  if (found.info.isDirectory()) throw new FileProblem('folder')
  if (!found.info.isFile()) throw new FileProblem('notFile')
  const ext = extensionOf(found.full)
  if (!isMediaExtension(ext)) throw new FileProblem('notMedia', ext)
  return found
}

const READ_FLAGS = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0)

export async function openProjectFile(root: string, rel: string, expected?: FileIdentity): Promise<OpenFile> {
  const { full } = await inspectProjectFile(root, rel)
  return openChecked(root, rel, full, expected)
}

export async function openStoredFile(root: string, rel: string): Promise<OpenFile> {
  const { full, info } = await walkedStat(root, rel.split('/'))
  if (!info.isFile()) throw new FileProblem('notFile')
  return openChecked(root, rel, full)
}

async function openChecked(root: string, rel: string, full: string, expected?: FileIdentity): Promise<OpenFile> {
  const handle = await open(full, READ_FLAGS).catch((error: unknown) => {
    throw problemOf(error)
  })
  try {
    const opened = await handle.stat({ bigint: true })
    if (expected && fingerprint(opened) !== fingerprint(expected)) throw new FileProblem('changing')
    const { info: after } = await walkedStat(root, rel.split('/'))
    if (!opened.isFile() || opened.dev !== after.dev || opened.ino !== after.ino) throw new FileProblem('changing')
    if (!isInsideHostPath(await realpath(full), root, hostPlatform())) throw new FileProblem('link')
    return handleFile(full, handle, opened)
  } catch (error) {
    await handle.close()
    throw problemOf(error)
  }
}
