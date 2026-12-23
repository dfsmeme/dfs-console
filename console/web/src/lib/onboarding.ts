import { copyOf, formatList } from '@dfs/contracts'
import { DESKTOP_BRIDGE, type DesktopBridge, type InstallResult, type SetupTool } from '@dfs/contracts/desktop'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { OnboardingItem, OnboardingReport } from '../../../shared/api'
import { onboardingCopy } from '../copy/lib/onboarding'
import { api } from './api'
import { useLanguage } from './language'

type Action = { row: string; result: InstallResult | 'installing' | 'checking' }

export type OnboardingState = ReturnType<typeof useOnboarding>

export function useOnboarding() {
  const bridge = (globalThis as { [DESKTOP_BRIDGE]?: DesktopBridge })[DESKTOP_BRIDGE]
  const [report, setReport] = useState<OnboardingReport | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [checking, setChecking] = useState(true)
  const [action, setAction] = useState<Action | null>(null)
  const request = useRef(0)
  const language = useLanguage()
  const load = useCallback(async () => {
    const token = ++request.current
    setChecking(true)
    try {
      const next = await api<OnboardingReport>(`/api/onboarding?language=${language}`)
      if (token !== request.current) return
      setReport(next)
      setError(null)
      return next
    } catch (e) {
      if (token === request.current) setError((e as Error).message)
    } finally {
      if (token === request.current) setChecking(false)
    }
  }, [language])
  const recheck = useCallback(() => {
    setAction(null)
    return load()
  }, [load])
  useEffect(() => {
    void recheck()
  }, [recheck])
  const busy = checking || action?.result === 'installing' || action?.result === 'checking'
  const install =
    bridge?.installTool && report?.tools
      ? async (row: string, tool: SetupTool) => {
          if (busy || !bridge.installTool) return
          setAction({ row, result: 'installing' })
          const result = await bridge.installTool(tool).catch(() => 'failed' as const)
          if (result === 'cancelled') return setAction(null)
          setAction({ row, result: 'checking' })
          const next = await load()
          if (
            next?.tools[tool] === 'ready' &&
            (tool !== 'node' || (next.tools.npm === 'ready' && next.tools.npx === 'ready'))
          )
            return setAction(null)
          setAction({ row, result: result === 'installed' ? 'unavailable' : result })
        }
      : null
  return { report, error, checking: busy, recheck, install, action }
}

export function markOnboardingSeen() {
  return api('/api/onboarding/seen', { method: 'POST' }).catch(() => {})
}

export function missingRequired(items: OnboardingItem[]) {
  return items.filter((item) => !item.ok && !item.optional)
}

export function onboardingSummary(items: OnboardingItem[]) {
  const missing = missingRequired(items)
  if (!missing.length) return copyOf(onboardingCopy).allSet
  return copyOf(onboardingCopy).missing(missing.length, formatList(missing.map((item) => item.name)))
}
