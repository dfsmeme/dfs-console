import { fileKindOf } from '@dfs/contracts'
import { DESKTOP_BRIDGE, type DesktopBridge } from '@dfs/contracts/desktop'
import { desktopUploads } from '@dfs/contracts/uploads'

export interface TransferItem {
  readonly kind: string
  getAsFile(): File | null
  webkitGetAsEntry?(): { readonly isDirectory: boolean } | null
  getAsFileSystemHandle?(): Promise<FileSystemHandle | null>
}

export interface Transfer {
  readonly types: ReadonlyArray<string>
  readonly files: ArrayLike<File>
  readonly items?: ArrayLike<TransferItem>
}

export interface Received {
  files: File[]
  folders: File[]
  handles?: Map<File, Promise<FileSystemHandle | null>>
}

export function splitTransfer(transfer: Pick<Transfer, 'files' | 'items'>): Received {
  if (!transfer.items) return { files: Array.from(transfer.files), folders: [] }
  const files: File[] = []
  const folders: File[] = []
  const desktop = desktopUploads()
  const handles = new Map<File, Promise<FileSystemHandle | null>>()
  for (const item of Array.from(transfer.items)) {
    if (item.kind !== 'file') continue
    const file = item.getAsFile()
    if (!file) continue
    if (item.webkitGetAsEntry?.()?.isDirectory === true) folders.push(file)
    else {
      files.push(file)
      const handle = desktop ? null : item.getAsFileSystemHandle?.()
      if (handle)
        handles.set(
          file,
          handle.catch(() => null),
        )
    }
  }
  return { files, folders, handles }
}

export type PathOf = (file: File) => string | null

export function desktopPathOf(): PathOf | null {
  const bridge = (globalThis as { [DESKTOP_BRIDGE]?: Partial<DesktopBridge> })[DESKTOP_BRIDGE]
  const pathForFile = bridge?.pathForFile
  if (typeof pathForFile !== 'function') return null
  return (file) => {
    try {
      const path = pathForFile(file)
      return typeof path === 'string' && path.length > 0 ? path : null
    } catch {
      return null
    }
  }
}

const NOT_MEDIA_TYPES = /^(video\/(mp2t|vnd\.dlna\.mpeg-tts)|audio\/(x-)?mpegurl)$/i

function isMediaType(type: string) {
  return /^(audio|video)\//i.test(type) && !NOT_MEDIA_TYPES.test(type)
}

export function isMediaFile(file: { name: string; type: string }) {
  const kind = fileKindOf(file.name)
  if (kind === 'audio' || kind === 'video') return true
  return kind === 'other' && isMediaType(file.type)
}

function comparable(path: string) {
  const windows = /^[a-z]:[\\/]/i.test(path) || path.startsWith('\\\\')
  const slashed = path.replaceAll('\\', '/').replace(/\/+$/, '')
  return windows ? slashed.toLowerCase() : slashed
}

export function isInside(path: string, dirs: readonly string[]) {
  const target = comparable(path)
  return dirs.some((dir) => {
    const root = comparable(dir)
    return root.length > 0 && (target === root || target.startsWith(`${root}/`))
  })
}

export interface FilePlan {
  paths: string[]
  uploads: File[]
  media: { file: File; path: string }[]
  folders: number
}

export function planFiles(received: Received, pathOf: PathOf | null, projectDirs: readonly string[] = []): FilePlan {
  const paths: string[] = []
  const uploads: File[] = []
  const media: FilePlan['media'] = []
  let folders = 0
  for (const file of received.files) {
    const path = pathOf?.(file) ?? null
    if (!path) uploads.push(file)
    else if (isMediaFile(file) && !isInside(path, projectDirs)) media.push({ file, path })
    else paths.push(path)
  }
  for (const folder of received.folders) {
    const path = pathOf?.(folder) ?? null
    if (path) paths.push(path)
    else folders += 1
  }
  return { paths, uploads, media, folders }
}

export interface Routed {
  insert: string[]
  noLibrary: FilePlan['media']
  cardsFull: FilePlan['media']
  taken: File[]
  takenMedia: FilePlan['media']
  dropped: number
}

export function routeFiles(plan: FilePlan, library: boolean, room: number): Routed {
  const noLibrary = library ? [] : plan.media
  const media = library ? plan.media : []
  const files = [...plan.uploads, ...media.map((entry) => entry.file)]
  const taken = files.slice(0, Math.max(0, room))
  const cardsFull = media.filter((entry) => !taken.includes(entry.file))
  return {
    insert: [...plan.paths, ...noLibrary.map((entry) => entry.path), ...cardsFull.map((entry) => entry.path)],
    noLibrary,
    cardsFull,
    taken,
    takenMedia: media.filter((entry) => taken.includes(entry.file)),
    dropped: plan.uploads.length - taken.filter((file) => plan.uploads.includes(file)).length,
  }
}

export type DropMedia = 'none' | 'some' | 'all'

export function dropMediaOf(items: ArrayLike<{ kind: string; type: string }> | null | undefined): DropMedia {
  const files = Array.from(items ?? []).filter((item) => item.kind === 'file')
  const media = files.filter((item) => isMediaType(item.type)).length
  if (!media) return 'none'
  return media === files.length ? 'all' : 'some'
}
