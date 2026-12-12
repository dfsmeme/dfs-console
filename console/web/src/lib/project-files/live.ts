import type { Closable } from '@dfs/ui/lib/event-socket'
import { useEffect, useRef, useSyncExternalStore } from 'react'
import { type DirMarks, type FilesEvent, filesEventsPath } from '../../../../shared/project-files'
import { openConsoleSocket } from '../console-socket'

export const HIDDEN_CLOSE_MS = 30_000

export interface FilesLiveState {
  marks: DirMarks
  writing: ReadonlySet<string>
  live: boolean | null
  liveError: string | null
  scanned: number
  complete: boolean
  connected: boolean
}

export interface FilesLiveListener {
  visible: boolean
  onDirs?: (dirs: readonly string[]) => void
  onSnapshot?: () => void
}

const EMPTY: FilesLiveState = {
  marks: {},
  writing: new Set(),
  live: null,
  liveError: null,
  scanned: 0,
  complete: true,
  connected: false,
}

interface Entry {
  state: FilesLiveState
  listeners: Set<FilesLiveListener>
  watchers: Set<() => void>
  socket: Closable | null
  closeTimer: ReturnType<typeof setTimeout> | null
}

const entries = new Map<string, Entry>()

function entryOf(projectId: string) {
  let entry = entries.get(projectId)
  if (!entry) {
    entry = { state: EMPTY, listeners: new Set(), watchers: new Set(), socket: null, closeTimer: null }
    entries.set(projectId, entry)
  }
  return entry
}

function set(entry: Entry, next: Partial<FilesLiveState>) {
  entry.state = { ...entry.state, ...next }
  for (const watcher of entry.watchers) watcher()
}

export function applyMarks(current: DirMarks, update: DirMarks): DirMarks {
  const next = { ...current }
  for (const [dir, counts] of Object.entries(update)) {
    if (counts.added + counts.modified > 0) next[dir] = counts
    else delete next[dir]
  }
  return next
}

function receive(entry: Entry, event: FilesEvent) {
  switch (event.type) {
    case 'snapshot':
      set(entry, {
        marks: applyMarks({}, event.marks),
        writing: new Set(),
        live: event.live,
        liveError: event.liveError ?? null,
        scanned: event.scanned,
        complete: event.complete,
      })
      for (const listener of entry.listeners) listener.onSnapshot?.()
      return
    case 'changed':
      set(entry, { marks: applyMarks(entry.state.marks, event.marks), writing: new Set(event.writing) })
      for (const listener of entry.listeners) listener.onDirs?.(event.dirs)
      return
    case 'seen':
      set(entry, { marks: applyMarks(entry.state.marks, event.marks) })
      for (const listener of entry.listeners) listener.onDirs?.(event.paths.map(parentOf))
      return
    case 'live':
      set(entry, { live: event.live, liveError: event.liveError ?? null })
      return
  }
}

function parentOf(path: string) {
  const index = path.lastIndexOf('/')
  return index < 0 ? '' : path.slice(0, index)
}

function reconcile(projectId: string, entry: Entry) {
  const wanted = [...entry.listeners].some((listener) => listener.visible)
  if (wanted) {
    if (entry.closeTimer) clearTimeout(entry.closeTimer)
    entry.closeTimer = null
    if (!entry.socket) {
      entry.socket = openConsoleSocket<FilesEvent>({
        path: filesEventsPath(projectId),
        onMessage: (event) => receive(entry, event),
        onOpen: () => set(entry, { connected: true }),
        onDrop: () => set(entry, { connected: false }),
      })
    }
    return
  }
  if (!entry.socket || entry.closeTimer) return
  const close = () => {
    entry.closeTimer = null
    entry.socket?.close()
    entry.socket = null
    set(entry, { connected: false })
  }
  if (!entry.listeners.size) close()
  else entry.closeTimer = setTimeout(close, HIDDEN_CLOSE_MS)
}

export function listenFiles(projectId: string, listener: FilesLiveListener) {
  const entry = entryOf(projectId)
  entry.listeners.add(listener)
  reconcile(projectId, entry)
  return {
    update(visible: boolean) {
      if (listener.visible === visible) return
      listener.visible = visible
      reconcile(projectId, entry)
    },
    close() {
      entry.listeners.delete(listener)
      reconcile(projectId, entry)
    },
  }
}

export function noteSeenLocally(projectId: string, paths: readonly string[]) {
  const entry = entries.get(projectId)
  if (!entry) return
  for (const listener of entry.listeners) listener.onDirs?.(paths.map(parentOf))
}

export function useFilesLive(
  projectId: string | null,
  visible: boolean,
  handlers: { onDirs?: (dirs: readonly string[]) => void; onSnapshot?: () => void },
): FilesLiveState {
  const latest = useRef(handlers)
  latest.current = handlers
  const handle = useRef<ReturnType<typeof listenFiles> | null>(null)
  const shown = useRef(visible)
  shown.current = visible
  useEffect(() => {
    if (!projectId) return
    const listener: FilesLiveListener = {
      visible: false,
      onDirs: (dirs) => latest.current.onDirs?.(dirs),
      onSnapshot: () => latest.current.onSnapshot?.(),
    }
    const opened = listenFiles(projectId, listener)
    handle.current = opened
    opened.update(shown.current)
    return () => {
      opened.close()
      handle.current = null
    }
  }, [projectId])
  useEffect(() => {
    handle.current?.update(visible)
  }, [visible])
  return useSyncExternalStore(
    (onChange) => {
      if (!projectId) return () => {}
      const entry = entryOf(projectId)
      entry.watchers.add(onChange)
      return () => entry.watchers.delete(onChange)
    },
    () => (projectId ? entryOf(projectId).state : EMPTY),
  )
}
