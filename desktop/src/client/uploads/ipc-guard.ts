import { isAbsolute } from 'node:path'
import type { DesktopUploadRef } from '@dfs/contracts/uploads'

export interface SenderEvent {
  sender: unknown
  senderFrame: { origin: string } | null
}

export interface RemotePage {
  id: string
  contents: { mainFrame: unknown }
}

function sameOrigin(a: string, b: string) {
  try {
    return new URL(a).origin === new URL(b).origin
  } catch {
    return false
  }
}

export function checkSender(event: SenderEvent, remote: RemotePage | null, origin: string | null) {
  if (!remote || !origin) return null
  if (event.sender !== remote.contents) return null
  if (!event.senderFrame || event.senderFrame !== remote.contents.mainFrame) return null
  if (!sameOrigin(event.senderFrame.origin, origin)) return null
  return remote.id
}

export interface AddEntry {
  name: string
  size: number
  lastModified: number
  type: string
  folderPath: string | null
  path: string | null
  spool: string | null
}

const MAX_ENTRIES = 10_000

export function parseAddEntries(value: unknown): AddEntry[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_ENTRIES) return null
  const out: AddEntry[] = []
  for (const raw of value) {
    const entry = raw as Record<string, unknown> | null
    if (!entry || typeof entry !== 'object') return null
    const { name, size, lastModified, type, folderPath, path, spool } = entry
    if (typeof name !== 'string' || !name || name.length > 1024) return null
    if (typeof size !== 'number' || !Number.isSafeInteger(size) || size < 0) return null
    if (typeof lastModified !== 'number' || !Number.isFinite(lastModified)) return null
    if (typeof type !== 'string') return null
    if (folderPath !== null && typeof folderPath !== 'string') return null
    if (path !== null && (typeof path !== 'string' || !isAbsolute(path))) return null
    if (spool !== null && typeof spool !== 'string') return null
    out.push({ name, size, lastModified, type, folderPath, path, spool })
  }
  return out
}

export function parseRef(value: unknown): DesktopUploadRef | null {
  const ref = value as Record<string, unknown> | null
  if (ref && typeof ref === 'object' && ('batchId' in ref || 'itemId' in ref)) {
    const { batchId, itemId } = ref
    if (
      'item' in ref ||
      'batch' in ref ||
      typeof batchId !== 'string' ||
      !batchId ||
      typeof itemId !== 'string' ||
      !itemId
    )
      return null
    return { batchId, itemId }
  }
  if (ref && typeof ref === 'object' && 'batch' in ref && 'item' in ref) return null
  if (typeof ref?.batch === 'string' && ref.batch) return { batch: ref.batch }
  if (typeof ref?.item === 'string' && ref.item) return { item: ref.item }
  return null
}
