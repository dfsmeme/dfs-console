export interface FileRename {
  projectId: string
  from: string
  to: string
}

type Listener = (rename: FileRename) => void

const listeners = new Set<Listener>()

export function onFileRenamed(listener: Listener) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function announceFileRenamed(rename: FileRename) {
  for (const listener of listeners) listener(rename)
}
