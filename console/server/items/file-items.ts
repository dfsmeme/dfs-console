import {
  type CitationSource,
  type FileKind,
  fileKindOf,
  findItems,
  type ItemEntry,
  type ItemRef,
  type ItemsFound,
  type ProjectItem,
  type ProjectItemKind,
} from '@dfs/contracts'
import { FILES_PATH_PARAM, FILES_WINDOW } from '../../shared/project-files.ts'
import { itemsCopy } from '../copy/items.ts'
import { isHiddenName, statEntry, walkProject } from '../file-listing.ts'

export const FILE_KIND: ProjectItemKind = {
  id: 'file',
  name: { zh: itemsCopy.zh.file, en: itemsCopy.en.file },
  icon: 'file',
  key: FILES_PATH_PARAM,
}

export const FILES_CACHE_MS = 3000

const ICONS: Record<FileKind, string> = {
  video: 'file-play',
  audio: 'file-volume',
  image: 'file-image',
  text: 'file-text',
  other: 'file',
}

export function fileName(path: string) {
  return path.slice(path.lastIndexOf('/') + 1)
}

function fileItem(path: string, type: FileKind | null, dir: boolean): ProjectItem {
  const at = path.lastIndexOf('/')
  return {
    kind: FILE_KIND.id,
    id: path,
    name: fileName(path),
    ...(at > 0 ? { detail: path.slice(0, at) } : {}),
    icon: dir ? 'folder-open' : ICONS[type ?? 'other'],
  }
}

interface Scan {
  at: number
  dir: string
  entries: ItemEntry[]
  complete: boolean
}

export class FileItems {
  readonly #scans = new Map<string, Scan>()
  readonly #now: () => number

  constructor(now: () => number = Date.now) {
    this.#now = now
  }

  #scan(projectId: string, dir: string) {
    const last = this.#scans.get(projectId)
    if (last && last.dir === dir && this.#now() - last.at < FILES_CACHE_MS) return last
    const entries: ItemEntry[] = []
    const { complete } = walkProject(dir, ({ path }) => {
      if (path.split('/').some(isHiddenName)) return true
      entries.push({ item: fileItem(path, fileKindOf(path), false), words: [path] })
      return true
    })
    const scan = { at: this.#now(), dir, entries, complete }
    this.#scans.set(projectId, scan)
    return scan
  }

  find(projectId: string, dir: string, request: { query: string; kind: string | null; limit: number }): ItemsFound {
    const scan = this.#scan(projectId, dir)
    const text = scan.complete ? {} : { text: `${scan.entries.length}+` }
    return findItems([{ id: FILE_KIND.id, entries: scan.entries, ...text }], request)
  }

  resolve(dir: string, refs: readonly ItemRef[]): ProjectItem[] {
    return refs.flatMap((ref) => {
      const entry = statEntry(dir, ref.id, null)
      return entry ? [fileItem(ref.id, entry.type, entry.kind === 'dir')] : []
    })
  }

  forget(projectId: string) {
    this.#scans.delete(projectId)
  }
}

export function movedFileSource(from: string, to: string) {
  return (source: CitationSource): CitationSource | null => {
    const path = source.params[FILES_PATH_PARAM]
    if (source.window !== FILES_WINDOW || path === undefined) return null
    if (path !== from && !path.startsWith(`${from}/`)) return null
    return {
      window: source.window,
      params: { ...source.params, [FILES_PATH_PARAM]: `${to}${path.slice(from.length)}` },
    }
  }
}
