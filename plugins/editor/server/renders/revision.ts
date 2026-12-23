import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readdir, readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import type { RenderRevision } from '@dfs/contracts'

const GIT_TIMEOUT_MS = 20_000
const GIT_BUFFER = 64 * 1024 * 1024

export const UNKNOWN_REVISION: RenderRevision = { commit: null, dirty: false, fingerprint: null }

function git(cwd: string, args: string[]) {
  return new Promise<string | null>((resolve) => {
    execFile(
      'git',
      ['-c', 'core.quotepath=off', ...args],
      {
        windowsHide: true,
        cwd,
        timeout: GIT_TIMEOUT_MS,
        maxBuffer: GIT_BUFFER,
        env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' },
      },
      (error, stdout) => resolve(error ? null : stdout),
    )
  })
}

export function gitBlobId(content: Buffer) {
  return createHash('sha1').update(`blob ${content.length}\0`).update(content).digest('hex')
}

export function parseStaged(output: string) {
  const blobs = new Map<string, string>()
  for (const entry of output.split('\0')) {
    const match = /^\d+ ([0-9a-f]+) (\d)\t(.+)$/s.exec(entry)
    if (match && match[2] === '0') blobs.set(match[3] as string, match[1] as string)
  }
  return blobs
}

export function parseStatusPaths(output: string) {
  const paths = new Set<string>()
  const entries = output.split('\0')
  for (let index = 0; index < entries.length; index++) {
    const entry = entries[index] as string
    if (entry.length < 4) continue
    const code = entry.slice(0, 2)
    paths.add(entry.slice(3))
    if (code.includes('R') || code.includes('C')) index++
  }
  return paths
}

export function fingerprintOf(files: ReadonlyMap<string, string>) {
  const hash = createHash('sha256')
  for (const file of [...files.keys()].sort()) hash.update(`${file}\t${files.get(file)}\n`)
  return hash.digest('hex').slice(0, 32)
}

export const LEGACY_FINGERPRINT_MARK = 'v4:'
const FINGERPRINT_MARK = 'v5:'

export function sameAsRecorded(recorded: RenderRevision, current: RenderRevision) {
  const before = recorded.fingerprint
  if (before === null || current.fingerprint === null) return null
  if (before === current.fingerprint) return true
  const mark = (value: string) => /^v\d+:/.exec(value)?.[0] ?? ''
  return mark(before) === mark(current.fingerprint) ? false : null
}

export interface IgnoredScope {
  dir: string
  skip: readonly string[]
}

export function countsIgnored(inside: string, skip: readonly string[]) {
  const parts = inside.split('/')
  if (skip.includes(parts[0] as string)) return false
  if (parts.some((part) => part.startsWith('.'))) return false
  return !/\.(part|tmp)$/i.test(inside)
}

export const HYPERFRAMES_GENERATED =
  /^\.hyperframes\/(?:(?:artifacts|cache)(?:\/|$)|(?:history-|render-outputs|video-state|project\.lock))/

async function walk(dir: string, rel: string, found: string[]) {
  const entries = await readdir(path.join(dir, rel), { withFileTypes: true }).catch(() => [])
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue
    const child = rel ? `${rel}/${entry.name}` : entry.name
    if (entry.isDirectory()) await walk(dir, child, found)
    else if (entry.isFile()) found.push(child)
  }
}

async function ignoredFiles(repoDir: string, scope: IgnoredScope) {
  const rel = path.relative(repoDir, scope.dir).split(path.sep).join('/')
  if (rel.startsWith('..') || path.isAbsolute(rel)) return new Map<string, string>()
  const listed = await git(repoDir, [
    'ls-files',
    '-o',
    '-i',
    '--exclude-standard',
    '--directory',
    '-z',
    '--',
    rel || '.',
  ])
  if (listed === null) return null
  const files: string[] = []
  for (const entry of listed.split('\0')) {
    if (!entry) continue
    const inside = rel ? path.posix.relative(rel, entry.replace(/\/$/, '')) : entry.replace(/\/$/, '')
    if (!inside || inside.startsWith('..') || !countsIgnored(inside, scope.skip)) continue
    if (!entry.endsWith('/')) {
      files.push(entry)
      continue
    }
    const below: string[] = []
    await walk(repoDir, entry.replace(/\/$/, ''), below)
    files.push(...below.filter((file) => countsIgnored(rel ? path.posix.relative(rel, file) : file, scope.skip)))
  }
  const signed = await Promise.all(
    files.map(async (file) => {
      const info = await stat(path.join(repoDir, file)).catch(() => null)
      return info?.isFile() ? ([file, `ignored:${info.size}:${info.mtimeMs}`] as const) : null
    }),
  )
  return new Map(signed.filter((entry) => entry !== null))
}

export async function readRevision(
  repoDir: string,
  scopeDir: string,
  ignored?: IgnoredScope,
  outputs?: { files: ReadonlySet<string>; legacy: boolean },
  generated: RegExp | null = null,
): Promise<RenderRevision> {
  const scope = path.relative(repoDir, scopeDir).split(path.sep).join('/') || '.'
  const commit = (await git(repoDir, ['rev-parse', '--verify', '--quiet', 'HEAD']))?.trim() || null
  const [staged, status, untracked, ignoredMap] = await Promise.all([
    git(repoDir, ['ls-files', '-s', '-z', '--', scope]),
    git(repoDir, ['status', '--porcelain=v1', '-z', '--untracked-files=all', '--', scope]),
    git(repoDir, ['ls-files', '-o', '--exclude-standard', '-z', '--', scope]),
    ignored ? ignoredFiles(repoDir, ignored) : new Map<string, string>(),
  ])
  if (staged === null || status === null || untracked === null || ignoredMap === null) {
    return { ...UNKNOWN_REVISION, commit }
  }
  const files = parseStaged(staged)
  const changed = parseStatusPaths(status)
  for (const file of untracked.split('\0')) if (file) changed.add(file)
  const prefix = scope === '.' ? '' : `${scope}/`
  const byEngine = generated
    ? [...files.keys(), ...changed].filter(
        (file) => file.startsWith(prefix) && generated.test(file.slice(prefix.length)),
      )
    : []
  for (const file of [...(outputs?.files ?? []), ...byEngine]) {
    files.delete(file)
    changed.delete(file)
    ignoredMap.delete(file)
  }
  for (const file of changed) {
    const content = await readFile(path.join(repoDir, file)).catch(() => null)
    if (content) files.set(file, gitBlobId(content))
    else files.delete(file)
  }
  for (const [file, signature] of ignoredMap) files.set(file, signature)
  const mark = outputs?.legacy ? LEGACY_FINGERPRINT_MARK : FINGERPRINT_MARK
  return { commit, dirty: changed.size > 0, fingerprint: `${mark}${fingerprintOf(files)}` }
}
