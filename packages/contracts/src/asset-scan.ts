export { assetScanCopy } from './copy/asset-scan.ts'

export const IMPORT_SCAN_LIMIT = 20_000

export const VIDEO_EXTENSIONS = [
  '.mp4',
  '.m4v',
  '.mov',
  '.mkv',
  '.flv',
  '.webm',
  '.avi',
  '.mts',
  '.m2ts',
  '.mpg',
  '.mpeg',
  '.3gp',
]
export const AUDIO_EXTENSIONS = [
  '.mp3',
  '.wav',
  '.m4a',
  '.aac',
  '.flac',
  '.ogg',
  '.oga',
  '.opus',
  '.aif',
  '.aiff',
  '.caf',
  '.wma',
  '.amr',
]
export const IMAGE_EXTENSIONS = [
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.avif',
  '.heic',
  '.heif',
  '.tif',
  '.tiff',
  '.bmp',
  '.svg',
]
export const MEDIA_EXTENSIONS = [...VIDEO_EXTENSIONS, ...AUDIO_EXTENSIONS, ...IMAGE_EXTENSIONS]

export function ignoredEntry(name: string, directory: boolean) {
  if (name.startsWith('.')) return 'hidden'
  if (
    directory &&
    /^(node_modules|cache|caches|__pycache__|tmp|temp|\$recycle.bin|system volume information)$/i.test(name)
  )
    return 'cache'
  if (/^(~|thumbs\.db$|desktop\.ini$)|(?:~|\.(?:part|partial|crdownload|tmp|temp|download))$/i.test(name))
    return 'temporary'
  return null
}

export interface SourceScope {
  trees: string[]
  files: string[]
  top: boolean
}
export interface SourceSelection {
  root: string
  selected: string[]
  scope: SourceScope
}
export type ImportSkipKind = 'ignored' | 'not-media' | 'duplicate' | 'problem' | 'review'

export interface ImportSkip {
  path: string
  kind: ImportSkipKind
  reason: string
}

export interface ScanFile {
  rel: string
  size: number
}
