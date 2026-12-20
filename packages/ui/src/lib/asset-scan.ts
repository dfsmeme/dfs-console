import { assetScanCopy, copyOf, type ImportSkip, ignoredEntry, MEDIA_EXTENSIONS, type ScanFile } from '@dfs/contracts'
import { droppedEntries, type PickedFile, type PickScan, pickedFromEntries, pickedFromInput } from './pick-files'
import { droppedHandles, pickedFromHandles } from './upload-handles'

export async function droppedAssets(transfer: DataTransfer | null): Promise<DeviceSelection> {
  const handles = droppedHandles(transfer)
  const entries = droppedEntries(transfer)
  const files = [...(transfer?.files ?? [])]
  const { scan, skipped } = deviceScan()
  const fallback = () => (entries ? pickedFromEntries(entries, scan) : pickedFromInput(files, scan))
  const picked = handles
    ? await handles.then((roots) => pickedFromHandles(roots, scan)).catch(fallback)
    : await fallback()
  return { files: picked, skipped }
}

export type DeviceSelection = { files: PickedFile[]; skipped: ImportSkip[] }
export function deviceScan() {
  const skipped: ImportSkip[] = []
  const copy = copyOf(assetScanCopy)
  const scan: PickScan = {
    skip: (path, directory) => {
      const parts = path.split('/')
      const ignored = parts
        .map((name, index) => ignoredEntry(name, directory || index < parts.length - 1))
        .find(Boolean)
      const ext = path.slice(path.lastIndexOf('.')).toLowerCase()
      const reason = ignored
        ? copy[ignored]
        : !directory && parts.length > 1 && !MEDIA_EXTENSIONS.includes(ext)
          ? copy.unsupported
          : null
      if (reason) skipped.push({ path, kind: ignored ? 'ignored' : 'not-media', reason })
      return !!reason
    },
    unreadable: (path) => skipped.push({ path, kind: 'problem', reason: copy.unreadable }),
  }
  return { scan, skipped }
}

export function scanGroups(files: ScanFile[], excluded: ReadonlySet<number>) {
  const folders = new Map<string, { indices: number[]; bytes: number; selected: number }>()
  const selected: number[] = []
  let bytes = 0
  for (const [index, file] of files.entries()) {
    const included = !excluded.has(index)
    if (included) {
      selected.push(index)
      bytes += file.size
    }
    const add = (path: string) => {
      let group = folders.get(path)
      if (!group) {
        group = { indices: [], bytes: 0, selected: 0 }
        folders.set(path, group)
      }
      group.indices.push(index)
      group.bytes += file.size
      if (included) group.selected++
    }
    if (!file.rel.includes('/')) add('')
    for (let i = file.rel.indexOf('/'); i >= 0; i = file.rel.indexOf('/', i + 1)) add(file.rel.slice(0, i))
  }
  return { selected, bytes, folders: [...folders.entries()].sort(([a], [b]) => a.localeCompare(b)) }
}
