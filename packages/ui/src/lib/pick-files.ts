export interface PickScan {
  skip: (path: string, directory: boolean) => boolean
  unreadable: (path: string) => void
}

export interface PickedFile {
  file: File
  folderPath: string | null
  root?: FileSystemHandle
}

export function isHiddenPath(path: string) {
  return path.split('/').some((segment) => segment.startsWith('.'))
}

export function pickedFromInput(files: readonly File[], scan?: PickScan): PickedFile[] {
  return files.flatMap((file): PickedFile[] => {
    const relative = file.webkitRelativePath
    if (scan?.skip(relative || file.name, false)) return []
    if (!relative?.includes('/')) return [{ file, folderPath: null }]
    return isHiddenPath(relative) ? [] : [{ file, folderPath: relative }]
  })
}

function readBatch(reader: FileSystemDirectoryReader) {
  return new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject))
}

async function readAll(reader: FileSystemDirectoryReader) {
  const entries: FileSystemEntry[] = []
  for (;;) {
    const batch = await readBatch(reader)
    if (!batch.length) return entries
    entries.push(...batch)
  }
}

function fileOf(entry: FileSystemFileEntry) {
  return new Promise<File>((resolve, reject) => entry.file(resolve, reject))
}

function isFileEntry(entry: FileSystemEntry): entry is FileSystemFileEntry {
  return entry.isFile
}

function isDirectoryEntry(entry: FileSystemEntry): entry is FileSystemDirectoryEntry {
  return entry.isDirectory
}

async function walk(entry: FileSystemEntry, folder: string | null, out: PickedFile[], scan?: PickScan) {
  const path = folder ? `${folder}/${entry.name}` : entry.name
  if (scan ? scan.skip(path, entry.isDirectory) : folder && entry.name.startsWith('.')) return
  if (isFileEntry(entry)) {
    const file = await fileOf(entry).catch(() => null)
    if (!file) scan?.unreadable(path)
    if (file) out.push({ file, folderPath: folder ? `${folder}/${file.name}` : null })
    return
  }
  if (!isDirectoryEntry(entry)) return
  const children = await readAll(entry.createReader()).catch(() => {
    scan?.unreadable(path)
    return [] as FileSystemEntry[]
  })
  children.sort((a, b) => a.name.localeCompare(b.name))
  for (const child of children) await walk(child, path, out, scan)
}

export function droppedEntries(transfer: DataTransfer | null) {
  const items = [...(transfer?.items ?? [])]
  const entries = items.map((item) => (item.kind === 'file' ? item.webkitGetAsEntry?.() : null))
  if (!entries.length || entries.some((entry) => !entry)) return null
  return entries as FileSystemEntry[]
}

export async function pickedFromEntries(entries: readonly FileSystemEntry[], scan?: PickScan) {
  const out: PickedFile[] = []
  for (const entry of entries) await walk(entry, null, out, scan)
  return out
}
