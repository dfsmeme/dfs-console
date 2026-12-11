import { DESKTOP_BRIDGE, type DesktopBridge } from '@dfs/contracts/desktop'

export interface TransferItem {
  readonly kind: string
  getAsFile(): File | null
  webkitGetAsEntry?(): { readonly isDirectory: boolean } | null
}

export interface Transfer {
  readonly types: ReadonlyArray<string>
  readonly files: ArrayLike<File>
  readonly items?: ArrayLike<TransferItem>
}

export interface Received {
  files: File[]
  folders: File[]
}

export function isFileDrag(types: ReadonlyArray<string> | undefined | null) {
  return Boolean(types && Array.from(types).includes('Files'))
}

export function splitTransfer(transfer: Pick<Transfer, 'files' | 'items'>): Received {
  if (!transfer.items) return { files: Array.from(transfer.files), folders: [] }
  const files: File[] = []
  const folders: File[] = []
  for (const item of Array.from(transfer.items)) {
    if (item.kind !== 'file') continue
    const file = item.getAsFile()
    if (!file) continue
    if (item.webkitGetAsEntry?.()?.isDirectory === true) folders.push(file)
    else files.push(file)
  }
  return { files, folders }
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

interface DropEvent {
  readonly defaultPrevented: boolean
  readonly dataTransfer: { readonly types: ReadonlyArray<string>; dropEffect: string } | null
  preventDefault(): void
}

export function refuseStrayDrop(event: DropEvent) {
  if (event.defaultPrevented || !isFileDrag(event.dataTransfer?.types)) return
  event.preventDefault()
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'none'
}

export function installFileDropGuard(target: Pick<Window, 'addEventListener'> = window) {
  target.addEventListener('dragover', refuseStrayDrop)
  target.addEventListener('drop', refuseStrayDrop)
}
