import { registerUnsaved } from '@dfs/ui/lib/page-version'
import { useEffect, useState } from 'react'

const PREFIX = 'dfs-topics-draft:'

function read<T>(key: string): T | null {
  try {
    const kept = localStorage.getItem(PREFIX + key)
    return kept ? (JSON.parse(kept) as T) : null
  } catch {
    return null
  }
}

function write(key: string, value: unknown) {
  try {
    if (value === null) localStorage.removeItem(PREFIX + key)
    else localStorage.setItem(PREFIX + key, JSON.stringify(value))
  } catch {}
}

export function useDraft<T>(key: string) {
  const [state, setState] = useState(() => ({ key, value: read<T>(key) }))
  if (state.key !== key) setState({ key, value: read<T>(key) })
  const dirty = state.value !== null
  useEffect(() => {
    if (dirty) return registerUnsaved(() => true)
  }, [dirty])
  const set = (value: T | null) => {
    write(key, value)
    setState({ key, value })
  }
  return [state.value, set] as const
}
