import { copyOf, fileExtension, windowOpensFile, windowPlugin } from '@dfs/contracts'
import type { LocatedFile, PluginStatus } from '../../../shared/api'
import { fileLinksCopy } from '../copy/lib/file-links'
import { parseRoute } from './routes'
import type { OpenRequest } from './view-bridge'

export interface FileLink {
  path: string
  line: string | null
}

const URL_WITH_HOST = /^[a-z][a-z0-9+.-]*:\/\//i
const OTHER_SCHEMES = /^(?:mailto|tel|sms|data|javascript|blob|about):/i
const FILE_URL = /^file:\/\/(?:localhost)?/i
const HASH_LINE = /#L(\d+)(?:C(\d+))?(?:-L?(\d+)(?:C\d+)?)?$/
const COLON_LINE = /:(\d+)(?::(\d+))?(?:-(\d+))?$/

function decode(text: string) {
  try {
    return decodeURIComponent(text)
  } catch {
    return text
  }
}

function lineOfHash(match: RegExpExecArray) {
  const [, start, column, end] = match
  if (end) return `${start}-${end}`
  return column ? `${start}:${column}` : (start as string)
}

function lineOfColon(match: RegExpExecArray) {
  const [, start, column, end] = match
  if (end) return `${start}${column ? `:${column}` : ''}-${end}`
  return column ? `${start}:${column}` : (start as string)
}

function isConsolePath(path: string) {
  return parseRoute(path).kind !== 'notFound'
}

export function fileLinkOf(href: string | undefined): FileLink | null {
  let text = href?.trim() ?? ''
  if (!text || text.startsWith('#') || text.startsWith('?') || text.startsWith('//')) return null
  const fileUrl = FILE_URL.exec(text)
  if (fileUrl) text = text.slice(fileUrl[0].length)
  else if (URL_WITH_HOST.test(text) || OTHER_SCHEMES.test(text)) return null
  let line: string | null = null
  const hashLine = HASH_LINE.exec(text)
  if (hashLine) {
    line = lineOfHash(hashLine)
    text = text.slice(0, hashLine.index)
  }
  text = text.replace(/[?#].*$/, '')
  const colonLine = line ? null : COLON_LINE.exec(text)
  if (colonLine) {
    line = lineOfColon(colonLine)
    text = text.slice(0, colonLine.index)
  }
  let path = decode(text)
  if (path.startsWith('/') && !fileUrl && isConsolePath(path)) return null
  path = path.replace(/^(?:\.\/)+/, '')
  if (!path || path === '/' || path === '.') return null
  return { path, line }
}

export function withLine(path: string, line: string | null) {
  return line ? `${path}:${line}` : path
}

export function baseNameOf(path: string) {
  const parts = path.split('/').filter(Boolean)
  return parts[parts.length - 1] ?? path
}

export function fileLinkLabel(text: string, href: string, link: FileLink) {
  const trimmed = text.trim()
  if (!trimmed || trimmed === href.trim() || trimmed.includes('/')) return withLine(baseNameOf(link.path), link.line)
  return trimmed
}

export function fileOpenRequest(
  plugins: readonly Pick<PluginStatus, 'pluginId' | 'windows'>[] | null,
  projectId: string,
  located: LocatedFile | null,
): OpenRequest | null {
  if (located?.state !== 'file' || !plugins) return null
  for (const plugin of plugins) {
    for (const window of plugin.windows) {
      if (!window.key || !windowOpensFile(window.files, located.path)) continue
      const pluginId = windowPlugin(window.id)
      const name = window.id.length > pluginId.length ? window.id.slice(pluginId.length + 1) : null
      return {
        plugin: pluginId,
        ...(name ? { window: name } : {}),
        project: projectId,
        key: located.path,
        title: baseNameOf(located.path),
      }
    }
  }
  return null
}

export function copiedPath(located: LocatedFile | null, link: FileLink) {
  return withLine(located && located.state !== 'missing' ? located.path : link.path, link.line)
}

export function fileLinkHint(located: LocatedFile | null, link: FileLink) {
  if (!located) return withLine(link.path, link.line)
  const path = withLine(located.path, link.line)
  switch (located.state) {
    case 'outside':
      return copyOf(fileLinksCopy).outside(path)
    case 'missing':
      return copyOf(fileLinksCopy).notFound(withLine(link.path, link.line))
    default:
      return copyOf(fileLinksCopy).inProject(path)
  }
}

export type FileLinkKind = 'video' | 'audio' | 'image' | 'code' | 'folder' | 'file'

const KIND_EXTENSIONS: [FileLinkKind, readonly string[]][] = [
  ['video', ['mp4', 'm4v', 'mov', 'webm', 'mkv', 'avi', 'mpg', 'mpeg']],
  ['audio', ['wav', 'mp3', 'm4a', 'aac', 'ogg', 'oga', 'opus', 'flac', 'aif', 'aiff']],
  ['image', ['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif', 'bmp', 'svg']],
  [
    'code',
    ['ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'json', 'md', 'py', 'sh', 'css', 'html', 'yml', 'yaml', 'toml', 'txt'],
  ],
]

export function fileLinkKind(path: string, located: LocatedFile | null): FileLinkKind {
  if (located?.state === 'dir' || path.endsWith('/')) return 'folder'
  const extension = fileExtension(path)
  return KIND_EXTENSIONS.find(([, extensions]) => extension && extensions.includes(extension))?.[0] ?? 'file'
}

const MEDIA_ICONS: Partial<Record<FileLinkKind, string>> = {
  video: 'file-play',
  audio: 'file-volume',
  image: 'file-image',
}

export function mediaFileIcon(path: string) {
  return MEDIA_ICONS[fileLinkKind(path, null)] ?? null
}
