import type { CoverType, ExampleKind, FileKind } from '../shared/api.ts'

const MARKDOWN = ['md', 'markdown']
const TEXT = [
  'txt',
  'text',
  'log',
  'js',
  'mjs',
  'cjs',
  'jsx',
  'ts',
  'tsx',
  'json',
  'jsonc',
  'html',
  'htm',
  'css',
  'scss',
  'less',
  'ps1',
  'psm1',
  'bat',
  'cmd',
  'sh',
  'bash',
  'zsh',
  'py',
  'rb',
  'lua',
  'go',
  'rs',
  'java',
  'kt',
  'c',
  'h',
  'cpp',
  'hpp',
  'cs',
  'sql',
  'yaml',
  'yml',
  'toml',
  'ini',
  'cfg',
  'conf',
  'env',
  'csv',
  'tsv',
  'xml',
  'svg',
  'srt',
  'vtt',
  'ass',
  'glsl',
  'frag',
  'vert',
  'gitignore',
]
const IMAGE = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif', 'bmp', 'svg']
const VIDEO = ['mp4', 'm4v', 'mov', 'webm', 'mkv', 'avi']
const AUDIO = ['wav', 'mp3', 'm4a', 'aac', 'ogg', 'oga', 'opus', 'flac', 'aif', 'aiff']
const FONT = ['otf', 'ttf', 'ttc', 'woff', 'woff2']

const CONTENT_TYPES: Record<string, string> = {
  md: 'text/markdown',
  markdown: 'text/markdown',
  html: 'text/html',
  htm: 'text/html',
  css: 'text/css',
  js: 'text/javascript',
  mjs: 'text/javascript',
  json: 'application/json',
  xml: 'application/xml',
  csv: 'text/csv',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  avif: 'image/avif',
  bmp: 'image/bmp',
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
  mkv: 'video/x-matroska',
  avi: 'video/x-msvideo',
  wav: 'audio/wav',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  opus: 'audio/ogg',
  flac: 'audio/flac',
  aif: 'audio/aiff',
  aiff: 'audio/aiff',
  otf: 'font/otf',
  ttf: 'font/ttf',
  ttc: 'font/collection',
  woff: 'font/woff',
  woff2: 'font/woff2',
  pdf: 'application/pdf',
}

export function extensionOf(name: string) {
  const base = name.slice(name.lastIndexOf('/') + 1)
  const dot = base.lastIndexOf('.')
  return dot >= 0 && dot < base.length - 1 ? base.slice(dot + 1).toLowerCase() : ''
}

export function kindByName(name: string): FileKind | null {
  const extension = extensionOf(name)
  if (MARKDOWN.includes(extension)) return 'markdown'
  if (IMAGE.includes(extension)) return 'image'
  if (VIDEO.includes(extension)) return 'video'
  if (AUDIO.includes(extension)) return 'audio'
  if (FONT.includes(extension)) return 'font'
  if (TEXT.includes(extension)) return 'text'
  return null
}

export function looksLikeText(head: Uint8Array) {
  if (head.includes(0)) return false
  return decodeText(head).encoding !== null
}

export function kindOf(name: string, head: Uint8Array): FileKind {
  return kindByName(name) ?? (looksLikeText(head) ? 'text' : 'other')
}

export function exampleKindOf(kind: FileKind): ExampleKind | null {
  return kind === 'image' || kind === 'video' || kind === 'audio' ? kind : null
}

export function contentTypeOf(name: string, kind: FileKind) {
  const known = CONTENT_TYPES[extensionOf(name)]
  if (known) return known
  return kind === 'text' || kind === 'markdown' ? 'text/plain' : 'application/octet-stream'
}

const utf8 = new TextDecoder('utf-8', { fatal: true })
const gb18030 = new TextDecoder('gb18030')

export function decodeText(bytes: Uint8Array): { text: string; encoding: string | null } {
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return { text: new TextDecoder('utf-8').decode(bytes.subarray(3)), encoding: 'utf-8' }
  }
  if (bytes[0] === 0xff && bytes[1] === 0xfe)
    return { text: new TextDecoder('utf-16le').decode(bytes.subarray(2)), encoding: 'utf-16le' }
  if (bytes[0] === 0xfe && bytes[1] === 0xff)
    return { text: new TextDecoder('utf-16be').decode(bytes.subarray(2)), encoding: 'utf-16be' }
  try {
    return { text: utf8.decode(bytes, { stream: false }), encoding: 'utf-8' }
  } catch {
    const tail = trimPartialUtf8(bytes)
    if (tail !== bytes) {
      try {
        return { text: utf8.decode(tail), encoding: 'utf-8' }
      } catch {}
    }
  }
  const text = gb18030.decode(bytes)
  return { text, encoding: text.includes('�') ? null : 'gb18030' }
}

function trimPartialUtf8(bytes: Uint8Array) {
  for (let back = 1; back <= 3 && back <= bytes.length; back += 1) {
    const byte = bytes[bytes.length - back] ?? 0
    if ((byte & 0xc0) !== 0x80) return (byte & 0x80) === 0 ? bytes : bytes.subarray(0, bytes.length - back)
  }
  return bytes
}

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
const JPEG = [0xff, 0xd8, 0xff]

function startsWith(bytes: Uint8Array, head: readonly number[]) {
  return head.every((byte, index) => bytes[index] === byte)
}

export function coverTypeOf(bytes: Uint8Array): CoverType | null {
  if (startsWith(bytes, PNG)) return 'image/png'
  if (startsWith(bytes, JPEG)) return 'image/jpeg'
  const text = String.fromCharCode(...bytes.subarray(0, 12))
  return text.startsWith('RIFF') && text.slice(8) === 'WEBP' ? 'image/webp' : null
}
