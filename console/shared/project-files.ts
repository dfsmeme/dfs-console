import type { FileKind } from '@dfs/contracts'

export const FILES_WINDOW = 'console.files'
export const FILE_WINDOW = 'console.file'
export const FILE_WINDOW_KEY = 'path'
export const FILES_DIR_PARAM = 'dir'
export const FILES_PATH_PARAM = 'path'

export const LIST_LIMIT = 2000
export const SEARCH_LIMIT = 200
export const SCAN_LIMIT = 20_000
export const TEXT_PREVIEW_BYTES = 256 * 1024
export const OPEN_RANGE_LIMIT = 2 * 1024 * 1024

export type FileMark = 'added' | 'modified' | 'writing'

export interface FileEntry {
  name: string
  path: string
  kind: 'file' | 'dir' | 'link'
  type: FileKind | null
  size: number
  mtimeMs: number
  hidden: boolean
  outside: boolean
  mark: FileMark | null
}

export interface FileListResponse {
  dir: string
  entries: FileEntry[]
  total: number
  truncated: boolean
}

export interface FileSearchResponse {
  entries: FileEntry[]
  scanned: number
  complete: boolean
}

export type DirMarks = Record<string, { added: number; modified: number }>

export type FilesEvent =
  | {
      type: 'snapshot'
      marks: DirMarks
      scanned: number
      complete: boolean
      live: boolean
      liveError?: string
    }
  | { type: 'changed'; dirs: string[]; marks: DirMarks; writing: string[] }
  | { type: 'seen'; paths: string[]; marks: DirMarks }
  | { type: 'live'; live: boolean; liveError?: string }

export const FILES_EVENTS_PATH = /^\/api\/projects\/([^/]+)\/files\/events$/

export function filesEventsPath(projectId: string) {
  return `/api/projects/${encodeURIComponent(projectId)}/files/events`
}

export function filesApiPath(projectId: string, rest: string) {
  return `/api/projects/${encodeURIComponent(projectId)}/files/${rest}`
}

export const TRASH_KEEP_MS = 30 * 24 * 60 * 60 * 1000
export const TRASH_UNDO_MS = 10_000

export interface TrashItem {
  path: string
  kind: 'file' | 'dir'
  size: number
}

export interface TrashBatch {
  id: string
  at: number
  threadId: string | null
  items: TrashItem[]
}

export interface TrashListResponse {
  batches: TrashBatch[]
}

export type DeleteResponse = { ok: true; batch: TrashBatch | null } | { ok: false; crossDevice: true; error: string }

export interface RenameResponse {
  ok: true
  path: string
}

export interface RestoreResponse {
  ok: true
  paths: string[]
}

export interface FileRef {
  file: string
  line: number
  text: string
}

export interface UndoableTurnRef {
  threadId: string
  turnId: string
  title: string
}

export interface RefsResponse {
  refs: FileRef[]
  complete: boolean
  turns: UndoableTurnRef[]
}

export interface FileCardInfo {
  path: string
  name: string
  kind: 'file' | 'dir'
  type: FileKind | null
  size: number
  mtimeMs: number
  assetId: string | null
}
