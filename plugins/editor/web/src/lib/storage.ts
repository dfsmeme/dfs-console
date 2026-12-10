export function readStored(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

export function writeStored(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch {}
}

export const storageKeys = {
  composition: (projectId: string) => `dfs-editor:${projectId}:composition`,
  muted: 'dfs-editor:muted',
  timelineHeight: 'dfs-editor:timeline-height',
  sheetShare: 'dfs-editor:sheet-share',
  timelineContent: (projectId: string, compositionId: string, allTracks: boolean) =>
    `dfs-editor:${projectId}:timeline-content:${compositionId}:${allTracks ? 'all' : 'main'}`,
  allTracks: 'dfs-editor:timeline-all-tracks',
}
