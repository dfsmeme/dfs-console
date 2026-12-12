import { DESKTOP_BRIDGE, type DesktopBridge } from '@dfs/contracts/desktop'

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
  const handles = new Map<File, Promise<FileSystemHandle | null>>()
  for (const item of Array.from(transfer.items)) {
    if (item.kind !== 'file') continue
    const file = item.getAsFile()
    if (!file) continue
    if (item.webkitGetAsEntry?.()?.isDirectory === true) folders.push(file)
    else {
      files.push(file)
      const handle = item.getAsFileSystemHandle?.()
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

export interface FilePlan {
  paths: string[]
  uploads: File[]
  folders: number
}

export function planFiles(received: Received, pathOf: PathOf | null): FilePlan {
  const paths: string[] = []
  const uploads: File[] = []
  let folders = 0
  for (const file of received.files) {
    const path = pathOf?.(file) ?? null
    if (path) paths.push(path)
    else uploads.push(file)
  }
  for (const folder of received.folders) {
    const path = pathOf?.(folder) ?? null
    if (path) paths.push(path)
    else folders += 1
  }
  return { paths, uploads, folders }
}
