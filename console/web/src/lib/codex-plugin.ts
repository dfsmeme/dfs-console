import type { CodexPluginChange, CodexPluginStatus, DesktopBridge } from '@dfs/contracts/desktop'
import { DESKTOP_BRIDGE } from '@dfs/contracts/desktop'
import { useCallback, useEffect, useRef, useState } from 'react'

export type CodexPluginButton = 'install' | 'update' | 'repair' | 'reconnect' | 'switch'

export function codexPluginBridge() {
  return (globalThis as { [DESKTOP_BRIDGE]?: DesktopBridge })[DESKTOP_BRIDGE]?.codexPlugin ?? null
}

export function installButton(status: CodexPluginStatus): CodexPluginButton | null {
  switch (status.state) {
    case 'not-installed':
      return 'install'
    case 'elsewhere':
      return 'switch'
    case 'outdated':
      return releaseOf(status.version) === releaseOf(status.latest) ? 'repair' : 'update'
    case 'unavailable':
      return 'repair'
    case 'reopen':
    case 'idle':
    case 'connected':
      return 'reconnect'
    default:
      return null
  }
}

export function releaseOf(version: string | null) {
  return version?.split('+', 1)[0] ?? null
}

export type CodexPluginView = ReturnType<typeof useCodexPlugin>

export function useCodexPlugin() {
  const bridge = codexPluginBridge()
  const [status, setStatus] = useState<CodexPluginStatus | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [acting, setActing] = useState<CodexPluginChange | 'status' | null>(null)
  const request = useRef(0)
  const busy = useRef(false)

  const run = useCallback(async (action: CodexPluginChange | 'status', ask: () => Promise<CodexPluginStatus>) => {
    if (busy.current && action === 'status') return
    busy.current = action !== 'status'
    const token = ++request.current
    setActing(action)
    try {
      const next = await ask()
      if (token !== request.current) return
      setStatus(next)
      setError(null)
    } catch (e) {
      if (token === request.current) setError(reasonOf(e as Error))
    } finally {
      if (token === request.current) {
        busy.current = false
        setActing(null)
      }
    }
  }, [])
  const refresh = useCallback(() => {
    if (bridge) void run('status', () => bridge.status())
  }, [bridge, run])

  useEffect(() => {
    refresh()
    window.addEventListener('focus', refresh)
    return () => {
      request.current++
      window.removeEventListener('focus', refresh)
    }
  }, [refresh])

  return {
    available: bridge !== null,
    status,
    error,
    acting,
    refresh,
    change: (change: CodexPluginChange) => {
      if (bridge && !busy.current) void run(change, () => bridge.change(change))
    },
  }
}

export function reasonOf(error: Error) {
  return error.message.replace(/^Error invoking remote method '[^']*': (?:Error: )?/, '')
}
