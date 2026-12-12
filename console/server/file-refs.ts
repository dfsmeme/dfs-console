import { readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { ASSET_MANIFEST_FILE } from '@dfs/contracts'
import type { FileRef } from '../shared/project-files.ts'
import { realRoot, TRASH_DIR, walkProject } from './file-listing.ts'

export const REF_EXTENSIONS = new Set([
  'ts',
  'tsx',
  'js',
  'jsx',
  'mjs',
  'cjs',
  'html',
  'css',
  'json',
  'md',
  'txt',
  'srt',
  'vtt',
  'yaml',
  'yml',
])
const REF_SKIPPED = new Set(['node_modules', '.git', 'out', 'renders', 'dist', 'build'])
export const REF_FILE_BYTES = 1024 * 1024
export const REF_FILE_LIMIT = 5000
export const REF_TOTAL_BYTES = 50 * 1024 * 1024
export const REF_DEADLINE_MS = 2000
const REF_LINE_TEXT = 200
const REF_RESULT_LIMIT = 200

export interface RefsOptions {
  now?: () => number
  deadlineMs?: number
}

function extOf(path: string) {
  const name = path.slice(path.lastIndexOf('/') + 1)
  const dot = name.lastIndexOf('.')
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : ''
}

function skipped(path: string) {
  if (path === TRASH_DIR || path.startsWith(`${TRASH_DIR}/`)) return true
  return path.split('/').some((segment) => REF_SKIPPED.has(segment))
}

export function refNeedles(paths: readonly string[], dirs: ReadonlySet<string> = new Set()) {
  const needles = new Set<string>()
  for (const path of paths) {
    const tail = dirs.has(path) ? '/' : ''
    needles.add(`${path}${tail}`)
    const segments = path.split('/')
    const at = segments.lastIndexOf('public')
    if (at >= 0 && at < segments.length - 1) needles.add(`${segments.slice(at + 1).join('/')}${tail}`)
  }
  return [...needles]
}

const NAME_CHAR = /[\p{L}\p{N}_.-]/u

function mentions(text: string, needle: string) {
  for (let at = text.indexOf(needle); at >= 0; at = text.indexOf(needle, at + 1)) {
    const before = at === 0 ? '' : (text[at - 1] as string)
    const after = text[at + needle.length] ?? ''
    if (NAME_CHAR.test(before)) continue
    if (!needle.endsWith('/') && after && NAME_CHAR.test(after) && after !== '.') continue
    return true
  }
  return false
}

function lineHits(text: string, needles: readonly string[]) {
  const hits: { line: number; text: string }[] = []
  if (!needles.some((needle) => text.includes(needle))) return hits
  const lines = text.split(/\r?\n/)
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] as string
    if (needles.some((needle) => mentions(line, needle)))
      hits.push({ line: index + 1, text: line.trim().slice(0, REF_LINE_TEXT) })
  }
  return hits
}

export function findRefs(
  projectDir: string,
  paths: readonly string[],
  options: RefsOptions = {},
): { refs: FileRef[]; complete: boolean } {
  const now = options.now ?? Date.now
  const deadline = now() + (options.deadlineMs ?? REF_DEADLINE_MS)
  const root = realRoot(projectDir)
  const dirs = new Set(
    paths.filter((path) => {
      try {
        return statSync(join(root, path)).isDirectory()
      } catch {
        return false
      }
    }),
  )
  const needles = refNeedles(paths, dirs)
  const own = new Set(paths)
  const refs: FileRef[] = []
  let files = 0
  let bytes = 0
  let complete = true
  const scan = (path: string) => {
    let text: string
    try {
      text = readFileSync(join(root, path), 'utf8')
    } catch {
      return
    }
    for (const hit of lineHits(text, needles)) {
      if (refs.length >= REF_RESULT_LIMIT) {
        complete = false
        return
      }
      refs.push({ file: path, ...hit })
    }
  }
  scan(ASSET_MANIFEST_FILE)
  const walked = walkProject(root, ({ path, stat }) => {
    if (now() > deadline) {
      complete = false
      return false
    }
    if (skipped(path) || own.has(path) || path === ASSET_MANIFEST_FILE) return true
    if (!REF_EXTENSIONS.has(extOf(path))) return true
    if (stat.size > REF_FILE_BYTES) return true
    if (files >= REF_FILE_LIMIT || bytes + stat.size > REF_TOTAL_BYTES) {
      complete = false
      return false
    }
    files += 1
    bytes += stat.size
    scan(path)
    return complete
  })
  return { refs, complete: complete && walked.complete }
}

export function assetIdsOf(projectDir: string): Map<string, string> {
  const ids = new Map<string, string>()
  let raw: unknown
  try {
    raw = JSON.parse(readFileSync(join(realRoot(projectDir), ASSET_MANIFEST_FILE), 'utf8'))
  } catch {
    return ids
  }
  const assets = (raw as { assets?: unknown })?.assets
  if (!Array.isArray(assets)) return ids
  for (const entry of assets) {
    const { id, path } = (entry ?? {}) as { id?: unknown; path?: unknown }
    if (typeof id === 'string' && typeof path === 'string' && !ids.has(path)) ids.set(path, id)
  }
  return ids
}
