import { viewOwner } from '@/lib/app-url'
import { writeStored } from '@/lib/storage'

export interface KeyValueStore {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

export const OWNED_FRAMES_KEY = 'dfs-editor:owned-frames'
export const OWNED_FRAMES_LIMIT = 80

export function frameKeyOf(projectId: string, compositionId: string, owner: string | null) {
  const base = `dfs-editor:${projectId}:frame:${compositionId}`
  return owner ? `${base}:${owner}` : base
}

function ownedKeys(store: KeyValueStore) {
  try {
    const parsed: unknown = JSON.parse(store.getItem(OWNED_FRAMES_KEY) ?? '[]')
    return Array.isArray(parsed) ? parsed.filter((key): key is string => typeof key === 'string') : []
  } catch {
    return []
  }
}

export function rememberOwned(store: KeyValueStore, key: string) {
  const keys = ownedKeys(store)
  if (keys[0] === key) return
  const next = [key, ...keys.filter((entry) => entry !== key)]
  for (const stale of next.slice(OWNED_FRAMES_LIMIT)) store.removeItem(stale)
  store.setItem(OWNED_FRAMES_KEY, JSON.stringify(next.slice(0, OWNED_FRAMES_LIMIT)))
}

export function writeMemory(key: string, value: string) {
  writeStored(key, value)
  if (!viewOwner()) return
  try {
    rememberOwned(localStorage, key)
  } catch {}
}
