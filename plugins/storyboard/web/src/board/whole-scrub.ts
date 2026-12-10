import { useSyncExternalStore } from 'react'

let whole = false
const listeners = new Set<() => void>()

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function setWhole(next: boolean) {
  whole = next
  for (const listener of listeners) listener()
}

export function useWholeScrub() {
  return [useSyncExternalStore(subscribe, () => whole), setWhole] as const
}
