import { type Dirent, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import path from 'node:path'
import { colon, isProjectFilePath, noEngineName, PROJECT_FILE, projectEngine } from '@dfs/contracts'
import type { EngineView } from '../shared/api.ts'

const IMAGE_TYPES: Record<string, string> = {
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
}

const FONT_TYPES: Record<string, string> = {
  '.otf': 'font/otf',
  '.ttf': 'font/ttf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
}

const VIDEO_EXTENSIONS = new Set(['.avi', '.m4v', '.mkv', '.mov', '.mp4', '.webm'])

export type MediaKind = 'image' | 'font' | 'video'

export interface MediaType {
  kind: MediaKind
  contentType: string
}

export function mediaTypeOf(name: string): MediaType | null {
  const ext = path.extname(name).toLowerCase()
  const image = IMAGE_TYPES[ext]
  if (image) return { kind: 'image', contentType: image }
  const font = FONT_TYPES[ext]
  if (font) return { kind: 'font', contentType: font }
  return VIDEO_EXTENSIONS.has(ext) ? { kind: 'video', contentType: 'image/jpeg' } : null
}

export interface ProjectFile {
  real: string
  size: number
  mtimeMs: number
}

export function findProjectFile(projectDir: string, relative: string): ProjectFile | null {
  if (!isProjectFilePath(relative)) return null
  try {
    const root = realpathSync(projectDir)
    const real = realpathSync(path.join(root, relative))
    const inside = path.relative(root, real)
    if (!inside || inside === '..' || inside.startsWith(`..${path.sep}`) || path.isAbsolute(inside)) return null
    const stat = statSync(real)
    return stat.isFile() ? { real, size: stat.size, mtimeMs: Math.floor(stat.mtimeMs) } : null
  } catch {
    return null
  }
}

const SKIPPED_DIRS = new Set(['node_modules', 'dist', 'build', 'out', 'renders'])
const LISTED_DEPTH = 8
const SCANNED_LIMIT = 20_000

function entriesOf(dir: string): Dirent[] {
  try {
    return readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))
  } catch {
    return []
  }
}

export function listMediaFiles(projectDir: string, query: string, limit: number) {
  const wanted = query.trim().toLowerCase()
  const found: string[] = []
  let scanned = 0
  const walk = (relative: string, depth: number) => {
    for (const entry of entriesOf(path.join(projectDir, relative))) {
      if (found.length >= limit || scanned >= SCANNED_LIMIT) return
      scanned += 1
      if (entry.name.startsWith('.')) continue
      const child = relative ? `${relative}/${entry.name}` : entry.name
      if (entry.isDirectory()) {
        if (depth < LISTED_DEPTH && !SKIPPED_DIRS.has(entry.name)) walk(child, depth + 1)
        continue
      }
      const type = mediaTypeOf(entry.name)
      if (!type || type.kind === 'font' || !child.toLowerCase().includes(wanted)) continue
      if (findProjectFile(projectDir, child)) found.push(child)
    }
  }
  walk('', 0)
  return found
}

export function readProjectEngine(projectDir: string): EngineView {
  let text: string | null = null
  try {
    text = readFileSync(path.join(projectDir, PROJECT_FILE), 'utf8')
  } catch {}
  const read = projectEngine(text, (dir) => {
    try {
      return statSync(path.join(projectDir, dir)).isDirectory()
    } catch {
      return false
    }
  })
  return read.ok
    ? { project: read.project, problem: null }
    : { project: null, problem: `${noEngineName()}${colon()}${read.reason}` }
}

function readJson(file: string): unknown {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

export function projectIdOfRepo(repoDir: string): string | null {
  const value = readJson(path.join(repoDir, PROJECT_FILE))
  const id = value && typeof value === 'object' ? (value as { id?: unknown }).id : undefined
  return typeof id === 'string' && id ? id : null
}
