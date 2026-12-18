import { createHash } from 'node:crypto'
import { type Dirent, lstatSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { copyOf } from '@dfs/contracts'
import { remoteCopy } from '../copy/remote.ts'
import { isInside } from '../projects.ts'

export class RemoteError extends Error {
  readonly code: string

  constructor(code: string, message: string) {
    super(message)
    this.code = code
  }
}

const say = () => copyOf(remoteCopy)

export const READ_LINE_LIMIT = 2000
export const READ_BYTE_LIMIT = 256 * 1024
export const SEARCH_RESULT_LIMIT = 200
const SEARCH_FILE_LIMIT = 20_000
const SEARCH_BYTE_LIMIT = 2 * 1024 * 1024
const SKIPPED_DIRS = new Set(['node_modules', '.git', '.cache', 'dist', 'out', '.dfs-trash'])
const BINARY_SNIFF = 8192

export function relativeParts(input: unknown): string[] {
  if (typeof input !== 'string') throw new RemoteError('bad-path', say().badPath)
  const text = input.trim()
  if (text === '' || text === '.' || text === './') return []
  if (
    text.includes('\\') ||
    text.includes('\0') ||
    text.startsWith('/') ||
    /^[A-Za-z]:/.test(text) ||
    text.startsWith('~')
  )
    throw new RemoteError('bad-path', say().badPath)
  const parts = text.split('/').filter((part) => part !== '' && part !== '.')
  if (parts.some((part) => part === '..')) throw new RemoteError('bad-path', say().badPath)
  return parts
}

function realRoot(root: string) {
  try {
    return realpathSync(root)
  } catch {
    throw new RemoteError('not-found', say().notFound)
  }
}

export function resolveInside(root: string, input: unknown) {
  const parts = relativeParts(input)
  const rootReal = realRoot(root)
  const joined = join(rootReal, ...parts)
  let real: string
  try {
    real = realpathSync(joined)
  } catch {
    throw new RemoteError('not-found', say().notFound)
  }
  if (!isInside(real, rootReal)) throw new RemoteError('outside', say().outside)
  return { real, rootReal, path: parts.join('/') }
}

export interface RemoteEntry {
  name: string
  kind: 'dir' | 'file' | 'link'
  size: number | null
  modifiedAt: number | null
}

export function listDir(root: string, input: unknown) {
  const { real, path } = resolveInside(root, input)
  if (!statSync(real).isDirectory()) throw new RemoteError('not-directory', say().notDirectory)
  const entries: RemoteEntry[] = []
  for (const dirent of readdirSync(real, { withFileTypes: true })) {
    const full = join(real, dirent.name)
    if (dirent.isSymbolicLink()) {
      entries.push({ name: dirent.name, kind: 'link', size: null, modifiedAt: null })
      continue
    }
    try {
      const stat = lstatSync(full)
      entries.push({
        name: dirent.name,
        kind: stat.isDirectory() ? 'dir' : 'file',
        size: stat.isDirectory() ? null : stat.size,
        modifiedAt: Math.round(stat.mtimeMs),
      })
    } catch {}
  }
  entries.sort((a, b) =>
    (a.kind === 'dir') === (b.kind === 'dir') ? a.name.localeCompare(b.name) : a.kind === 'dir' ? -1 : 1,
  )
  return { path, entries }
}

function isBinary(buffer: Buffer) {
  return buffer.subarray(0, BINARY_SNIFF).includes(0)
}

export function fileHash(buffer: Buffer) {
  return createHash('sha256').update(buffer).digest('hex')
}

export function readFileRange(root: string, input: unknown, options: { offset?: unknown; limit?: unknown } = {}) {
  const { real, path } = resolveInside(root, input)
  const stat = statSync(real)
  if (!stat.isFile()) throw new RemoteError('not-file', say().notFile)
  const buffer = readFileSync(real)
  const sha256 = fileHash(buffer)
  if (isBinary(buffer)) return { path, binary: true as const, size: stat.size, sha256 }
  const lines = buffer.toString('utf8').split(/\r?\n/)
  const offset = Math.max(1, Math.floor(Number(options.offset ?? 1)) || 1)
  const limit = Math.min(
    READ_LINE_LIMIT,
    Math.max(1, Math.floor(Number(options.limit ?? READ_LINE_LIMIT)) || READ_LINE_LIMIT),
  )
  const picked: string[] = []
  let bytes = 0
  let index = offset - 1
  for (; index < lines.length && picked.length < limit; index++) {
    const line = lines[index]
    bytes += Buffer.byteLength(line) + 1
    if (bytes > READ_BYTE_LIMIT && picked.length) break
    picked.push(line)
  }
  return {
    path,
    binary: false as const,
    size: stat.size,
    sha256,
    totalLines: lines.length,
    offset,
    text: picked.join('\n'),
    nextOffset: index < lines.length ? index + 1 : null,
  }
}

export interface SearchHit {
  path: string
  line?: number
  text?: string
}

function walk(rootReal: string, start: string, visit: (relativePath: string, full: string) => boolean) {
  const stack = [start]
  let files = 0
  while (stack.length) {
    const dir = stack.pop() as string
    let dirents: Dirent[]
    try {
      dirents = readdirSync(dir, { withFileTypes: true })
    } catch {
      continue
    }
    for (const dirent of dirents) {
      const full = join(dir, dirent.name)
      if (dirent.isSymbolicLink()) continue
      if (dirent.isDirectory()) {
        if (!SKIPPED_DIRS.has(dirent.name)) stack.push(full)
        continue
      }
      if (!dirent.isFile()) continue
      if (++files > SEARCH_FILE_LIMIT) return
      if (!visit(relative(rootReal, full).split(sep).join('/'), full)) return
    }
  }
}

export function searchFiles(root: string, input: { query?: unknown; mode?: unknown; path?: unknown }) {
  const query = typeof input.query === 'string' ? input.query : ''
  if (!query.trim()) throw new RemoteError('bad-args', say().badArgs)
  const mode = input.mode === 'content' ? 'content' : 'name'
  const { real, rootReal } = resolveInside(root, input.path ?? '')
  const needle = query.toLowerCase()
  const hits: SearchHit[] = []
  let truncated = false
  walk(rootReal, real, (path, full) => {
    if (mode === 'name') {
      if (path.toLowerCase().includes(needle)) hits.push({ path })
    } else {
      let buffer: Buffer
      try {
        if (statSync(full).size > SEARCH_BYTE_LIMIT) return true
        buffer = readFileSync(full)
      } catch {
        return true
      }
      if (isBinary(buffer)) return true
      const lines = buffer.toString('utf8').split(/\r?\n/)
      for (let i = 0; i < lines.length; i++) {
        if (lines[i].toLowerCase().includes(needle)) {
          hits.push({ path, line: i + 1, text: lines[i].slice(0, 300) })
          if (hits.length >= SEARCH_RESULT_LIMIT) break
        }
      }
    }
    if (hits.length >= SEARCH_RESULT_LIMIT) {
      truncated = true
      return false
    }
    return true
  })
  return { mode, hits, ...(truncated ? { note: say().tooManyResults(SEARCH_RESULT_LIMIT) } : {}) }
}
