import { fileExtension } from './plugin.ts'

export const FILE_KINDS = ['video', 'audio', 'image', 'text', 'other'] as const
export type FileKind = (typeof FILE_KINDS)[number]

const EXTENSIONS: Record<Exclude<FileKind, 'other'>, readonly string[]> = {
  video: ['mp4', 'm4v', 'mov', 'webm', 'mkv', 'avi', 'mpg', 'mpeg', 'ogv'],
  audio: ['wav', 'mp3', 'm4a', 'aac', 'ogg', 'oga', 'opus', 'flac', 'aif', 'aiff'],
  image: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif', 'bmp', 'svg', 'ico'],
  text: [
    'txt',
    'md',
    'markdown',
    'json',
    'jsonc',
    'csv',
    'tsv',
    'srt',
    'vtt',
    'log',
    'ts',
    'tsx',
    'js',
    'jsx',
    'mjs',
    'cjs',
    'py',
    'sh',
    'css',
    'html',
    'htm',
    'xml',
    'yml',
    'yaml',
    'toml',
    'ini',
    'env',
    'gitignore',
  ],
}

const BY_EXTENSION = new Map<string, FileKind>(
  (Object.entries(EXTENSIONS) as [FileKind, readonly string[]][]).flatMap(([kind, list]) =>
    list.map((extension) => [extension, kind] as const),
  ),
)

const TEXT_NAMES = new Set(['dockerfile', 'makefile', 'license', 'readme', '.gitignore', '.env'])

export function fileKindOf(path: string): FileKind {
  const name = path.slice(path.lastIndexOf('/') + 1).toLowerCase()
  if (TEXT_NAMES.has(name)) return 'text'
  const extension = fileExtension(name)
  return (extension && BY_EXTENSION.get(extension)) || 'other'
}

const RESERVED = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(\..*)?$/i
const BAD_NAME_CHARS = /[/\\:*?"<>|]/
function hasControl(text: string) {
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index)
    if (code < 0x20 || code === 0x7f) return true
  }
  return false
}
export const FILE_NAME_LIMIT = 255

export type FileNameProblem = 'empty' | 'chars' | 'dot' | 'trailing' | 'reserved' | 'long'

export function fileNameProblem(name: string): FileNameProblem | null {
  if (!name) return 'empty'
  if (BAD_NAME_CHARS.test(name) || hasControl(name)) return 'chars'
  if (name.startsWith('.')) return 'dot'
  if (/[. ]$/.test(name)) return 'trailing'
  if (RESERVED.test(name)) return 'reserved'
  if (name.length > FILE_NAME_LIMIT) return 'long'
  return null
}

export function isSafeFileName(name: string) {
  return fileNameProblem(name) === null
}

export function relPathSegments(path: string, { colon = false }: { colon?: boolean } = {}): string[] | null {
  if (path === '') return []
  if (path.startsWith('/') || path.endsWith('/') || path.includes('\\') || hasControl(path)) return null
  if (!colon && path.includes(':')) return null
  const segments = path.split('/')
  return segments.every((segment) => segment !== '' && segment !== '.' && segment !== '..') ? segments : null
}

export function isSafeRelPath(path: string, options?: { colon?: boolean }) {
  return relPathSegments(path, options) !== null
}

export function parentRelPath(path: string) {
  const index = path.lastIndexOf('/')
  return index < 0 ? '' : path.slice(0, index)
}

export function baseNameOfPath(path: string) {
  return path.slice(path.lastIndexOf('/') + 1)
}
