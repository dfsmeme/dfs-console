import { copyOf } from '@dfs/contracts'
import { desktopUploadsCopy } from '../copy/client/uploads.ts'
import type { AddEntry } from './uploads/ipc-guard.ts'

export const SPOOL_PIECE = 8 * 1024 * 1024

export interface EntryDeps {
  pathOf: (file: File) => string
  spoolOpen: (size: number) => Promise<string | null>
  spoolWrite: (id: string, bytes: Uint8Array) => Promise<boolean>
  spoolClose: (id: string) => Promise<boolean>
}

async function spool(file: File, deps: EntryDeps) {
  const id = await deps.spoolOpen(file.size)
  if (!id) return null
  for (let at = 0; at < file.size; at += SPOOL_PIECE) {
    const piece = new Uint8Array(await file.slice(at, at + SPOOL_PIECE).arrayBuffer())
    if (!(await deps.spoolWrite(id, piece))) return null
  }
  return (await deps.spoolClose(id)) ? id : null
}

export async function buildEntries(files: unknown, folderPaths: unknown, deps: EntryDeps): Promise<AddEntry[]> {
  if (!Array.isArray(files) || files.length === 0 || !files.every((file) => file instanceof File)) {
    throw new TypeError(copyOf(desktopUploadsCopy).filesOnly)
  }
  const folders = Array.isArray(folderPaths) ? folderPaths : []
  const entries: AddEntry[] = []
  for (const [index, file] of (files as File[]).entries()) {
    let path: string | null = null
    try {
      path = deps.pathOf(file) || null
    } catch {
      path = null
    }
    const folder = folders[index]
    entries.push({
      name: file.name,
      size: file.size,
      lastModified: file.lastModified,
      type: file.type,
      folderPath: typeof folder === 'string' ? folder : null,
      path,
      spool: path ? null : await spool(file, deps),
    })
  }
  return entries
}
