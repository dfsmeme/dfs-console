import { DESKTOP_BRIDGE, type DesktopBridge } from '@dfs/contracts/desktop'
import { registerUnsaved } from '@dfs/ui/lib/page-version'
import { useEffect } from 'react'

export function warnUnsaved(unsaved: () => boolean) {
  const unregister = registerUnsaved(unsaved)
  const bridge = (globalThis as { [DESKTOP_BRIDGE]?: DesktopBridge })[DESKTOP_BRIDGE]
  if (typeof window === 'undefined' || (bridge && !bridge.asksBeforeLeaving)) return unregister
  const warn = (event: BeforeUnloadEvent) => {
    if (unsaved()) event.preventDefault()
  }
  window.addEventListener('beforeunload', warn)
  return () => {
    unregister()
    window.removeEventListener('beforeunload', warn)
  }
}

export function useUnsaved(active: boolean) {
  useEffect(() => (active ? warnUnsaved(() => true) : undefined), [active])
}
