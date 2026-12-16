import { leavingForUpdate, registerUnsaved } from '@dfs/ui/lib/page-version'
import { useEffect, useEffectEvent } from 'react'
import { setLeaveGuard } from '@/lib/view-state'

export interface Kept {
  key: string
  value: unknown
}

export function keptKey(...parts: string[]) {
  return ['styles', 'kept', ...parts].join(':')
}

export function keptOf<T>(key: string): T | null {
  try {
    return JSON.parse(sessionStorage.getItem(key) ?? 'null') as T | null
  } catch {
    return null
  }
}

function forget(key: string) {
  try {
    sessionStorage.removeItem(key)
  } catch {
    return
  }
}

export function useUnsaved(dirty: boolean, kept?: Kept) {
  const keep = useEffectEvent(() => {
    try {
      if (kept) sessionStorage.setItem(kept.key, JSON.stringify(kept.value))
    } catch {
      return true
    }
    return true
  })
  const key = kept?.key
  useEffect(() => {
    if (!dirty) {
      if (key) forget(key)
      return
    }
    setLeaveGuard(() => true)
    const warn = (event: BeforeUnloadEvent) => {
      if (!leavingForUpdate()) event.preventDefault()
    }
    const hide = () => keep()
    window.addEventListener('beforeunload', warn)
    window.addEventListener('pagehide', hide)
    const unregister = registerUnsaved(() => keep())
    return () => {
      setLeaveGuard(null)
      window.removeEventListener('beforeunload', warn)
      window.removeEventListener('pagehide', hide)
      unregister()
      if (key) forget(key)
    }
  }, [dirty, key])
}
