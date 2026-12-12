import { type FSWatcher, readdirSync, statSync, watch } from 'node:fs'
import path from 'node:path'

export const SOURCE_EXTENSION = /\.(tsx?|jsx?|mjs|cjs|mts|cts|json)$/i
const SKIPPED_DIRS = new Set(['node_modules', 'out', 'dist', 'build'])

export interface Watching {
  close: () => void
}

export function batchAfterQuiet(ms: number, flush: (items: string[]) => void) {
  const pending = new Set<string>()
  let timer: ReturnType<typeof setTimeout> | null = null
  return {
    add(item: string) {
      pending.add(item)
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => {
        timer = null
        const items = [...pending].sort()
        pending.clear()
        flush(items)
      }, ms)
    },
    cancel() {
      if (timer) clearTimeout(timer)
      timer = null
      pending.clear()
    },
  }
}

export function isSkippedSegment(segment: string) {
  return segment.startsWith('.') || SKIPPED_DIRS.has(segment)
}

export function isSourceFile(rel: string) {
  const segments = rel.split(/[\\/]/).filter(Boolean)
  if (segments.length === 0) return false
  if (segments.slice(0, -1).some(isSkippedSegment)) return false
  const name = segments[segments.length - 1]
  return !name.startsWith('.') && SOURCE_EXTENSION.test(name)
}

const FRAME_SKIPPED_DIRS = new Set(['node_modules', 'out', 'renders'])

export function descendsFrameDir(name: string) {
  return !name.startsWith('.') && !FRAME_SKIPPED_DIRS.has(name)
}

const FRAME_VIEWER_SKIPPED_DIRS = new Set(['node_modules', 'renders'])

function frameFileUnder(rel: string, skipped: ReadonlySet<string>) {
  const segments = rel.split(/[\\/]/).filter(Boolean)
  if (segments.some((segment) => segment.startsWith('.'))) return false
  return segments.length > 0 && !segments.slice(0, -1).some((segment) => skipped.has(segment))
}

export function isFrameFile(rel: string) {
  return frameFileUnder(rel, FRAME_SKIPPED_DIRS)
}

export function isFrameViewerFile(rel: string) {
  return frameFileUnder(rel, FRAME_VIEWER_SKIPPED_DIRS)
}

export function watchFrameFiles(options: Pick<SourceWatchOptions, 'dir' | 'debounceMs' | 'onChange'>): Watching {
  return watchSources({
    ...options,
    skipDirs: [],
    accept: isFrameFile,
    descends: descendsFrameDir,
  })
}

function isDirectory(file: string) {
  try {
    return statSync(file).isDirectory()
  } catch {
    return false
  }
}

function openWatcher(dir: string, recursive: boolean, onEvent: (name: string) => void, onGone: () => void) {
  try {
    const watcher = watch(dir, { recursive }, (_, filename) => {
      if (filename) onEvent(filename.toString())
    })
    watcher.on('error', () => {
      watcher.close()
      onGone()
    })
    return watcher
  } catch {
    return null
  }
}

export interface SourceWatchOptions {
  dir: string
  skipDirs: string[]
  debounceMs?: number
  accept?: (rel: string) => boolean
  descends?: (name: string) => boolean
  onChange: (files: string[]) => void
}

export function watchSources({
  dir,
  skipDirs,
  debounceMs = 100,
  accept = isSourceFile,
  descends = (name) => !isSkippedSegment(name),
  onChange,
}: SourceWatchOptions): Watching {
  const skipped = new Set(skipDirs.map((skip) => path.resolve(skip)))
  const batch = batchAfterQuiet(debounceMs, onChange)
  const children = new Map<string, FSWatcher>()
  let closed = false

  const record = (rel: string) => {
    if (!closed && accept(rel)) batch.add(rel.split(path.sep).join('/'))
  }

  const descendable = (name: string) => {
    const full = path.join(dir, name)
    return descends(name) && !skipped.has(full) && isDirectory(full)
  }

  const watchChild = (name: string) => {
    if (closed || children.has(name) || !descendable(name)) return
    const watcher = openWatcher(
      path.join(dir, name),
      true,
      (filename) => record(path.join(name, filename)),
      () => children.delete(name),
    )
    if (watcher) children.set(name, watcher)
  }

  const top = openWatcher(
    dir,
    false,
    (name) => {
      if (children.has(name) && !isDirectory(path.join(dir, name))) {
        children.get(name)?.close()
        children.delete(name)
      }
      watchChild(name)
      record(name)
    },
    () => {},
  )

  try {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) watchChild(entry.name)
    }
  } catch {}

  return {
    close() {
      closed = true
      batch.cancel()
      top?.close()
      for (const watcher of children.values()) watcher.close()
      children.clear()
    },
  }
}

export interface TreeWatchOptions {
  dir: string
  debounceMs: number
  onChange: (files: string[]) => void
}

export function watchTree({ dir, debounceMs, onChange }: TreeWatchOptions): Watching {
  const batch = batchAfterQuiet(debounceMs, onChange)
  const watcher = openWatcher(
    dir,
    true,
    (filename) => batch.add(filename.split(path.sep).join('/')),
    () => batch.cancel(),
  )
  return {
    close() {
      batch.cancel()
      watcher?.close()
    },
  }
}
