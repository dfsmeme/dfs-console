import { DESKTOP_UPLOADS_KEY } from '@dfs/contracts/uploads'
import type { PickedFile, PickScan } from './pick-files'

type Permission = 'granted' | 'denied' | 'prompt'

interface HandlePermissions {
  queryPermission?: (options: { mode: 'read' }) => Promise<Permission>
  requestPermission?: (options: { mode: 'read' }) => Promise<Permission>
}

interface PickerWindow {
  showOpenFilePicker?: (options: { multiple: boolean }) => Promise<FileSystemFileHandle[]>
  showDirectoryPicker?: (options: { mode: 'read' }) => Promise<FileSystemDirectoryHandle>
}

interface HandleItem {
  getAsFileSystemHandle?: () => Promise<FileSystemHandle | null>
}

function inDesktopClient() {
  try {
    return Boolean((window.top as unknown as Record<string, unknown> | null)?.[DESKTOP_UPLOADS_KEY])
  } catch {
    return false
  }
}

export function canPickHandles() {
  if (typeof window === 'undefined' || inDesktopClient()) return false
  const picker = window as unknown as PickerWindow
  return typeof picker.showOpenFilePicker === 'function' && typeof picker.showDirectoryPicker === 'function'
}

function isFileHandle(handle: FileSystemHandle): handle is FileSystemFileHandle {
  return handle.kind === 'file'
}

async function walk(
  handle: FileSystemHandle,
  folder: string | null,
  root: FileSystemHandle,
  out: PickedFile[],
  scan?: PickScan,
) {
  const path = folder ? `${folder}/${handle.name}` : handle.name
  if (scan ? scan.skip(path, handle.kind === 'directory') : folder && handle.name.startsWith('.')) return
  if (isFileHandle(handle)) {
    const file = await handle.getFile().catch(() => null)
    if (!file) scan?.unreadable(path)
    if (file) out.push({ file, folderPath: folder ? `${folder}/${file.name}` : null, root })
    return
  }
  const children: FileSystemHandle[] = []
  try {
    for await (const child of (handle as FileSystemDirectoryHandle).values()) children.push(child)
  } catch (error) {
    if (!scan) throw error
    scan.unreadable(path)
  }
  children.sort((a, b) => a.name.localeCompare(b.name))
  for (const child of children) await walk(child, path, root, out, scan)
}

export async function pickedFromHandles(roots: readonly FileSystemHandle[], scan?: PickScan) {
  const out: PickedFile[] = []
  for (const root of roots) await walk(root, null, root, out, scan)
  return out
}

export async function pickWithHandles(directory: boolean, scan?: PickScan): Promise<PickedFile[]> {
  const picker = window as unknown as PickerWindow
  try {
    const roots: FileSystemHandle[] = directory
      ? [await (picker.showDirectoryPicker as NonNullable<PickerWindow['showDirectoryPicker']>)({ mode: 'read' })]
      : await (picker.showOpenFilePicker as NonNullable<PickerWindow['showOpenFilePicker']>)({ multiple: true })
    return await pickedFromHandles(roots, scan)
  } catch (error) {
    if ((error as Error).name === 'AbortError') return []
    throw error
  }
}

export function droppedHandles(transfer: DataTransfer | null): Promise<FileSystemHandle[]> | null {
  if (!canPickHandles()) return null
  const items = [...(transfer?.items ?? [])].filter((item) => item.kind === 'file')
  if (!items.length || items.some((item) => typeof (item as HandleItem).getAsFileSystemHandle !== 'function')) {
    return null
  }
  const pending = items.map((item) => (item as HandleItem).getAsFileSystemHandle?.() ?? Promise.resolve(null))
  return Promise.all(pending).then((handles) => {
    if (handles.some((handle) => !handle)) throw new Error('no handle')
    return handles as FileSystemHandle[]
  })
}

export async function grantRead(root: FileSystemHandle) {
  const handle = root as FileSystemHandle & HandlePermissions
  if (!handle.queryPermission || !handle.requestPermission) return true
  if ((await handle.queryPermission({ mode: 'read' })) === 'granted') return true
  return (await handle.requestPermission({ mode: 'read' })) === 'granted'
}

export function rootsOf(files: readonly PickedFile[]) {
  return [...new Set(files.flatMap((picked) => (picked.root ? [picked.root] : [])))]
}

export interface HandleStore {
  batches(): Promise<string[]>
  get(batchId: string): Promise<FileSystemHandle[] | null>
  put(batchId: string, roots: readonly FileSystemHandle[]): Promise<void>
  remove(batchId: string): Promise<void>
}

const DB_NAME = 'dfs-uploads'
const STORE = 'roots'

function request<T>(req: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

export function indexedDbHandles(): HandleStore | null {
  if (typeof indexedDB === 'undefined') return null
  let opening: Promise<IDBDatabase> | null = null
  const db = () => {
    opening ??= new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open(DB_NAME, 1)
      open.onupgradeneeded = () => open.result.createObjectStore(STORE)
      open.onsuccess = () => resolve(open.result)
      open.onerror = () => reject(open.error)
    })
    return opening
  }
  const store = async (mode: IDBTransactionMode) => (await db()).transaction(STORE, mode).objectStore(STORE)
  return {
    batches: async () => (await request((await store('readonly')).getAllKeys())).map(String),
    get: async (batchId) => ((await request((await store('readonly')).get(batchId))) as FileSystemHandle[]) ?? null,
    put: async (batchId, roots) => {
      await request((await store('readwrite')).put([...roots], batchId))
    },
    remove: async (batchId) => {
      await request((await store('readwrite')).delete(batchId))
    },
  }
}
