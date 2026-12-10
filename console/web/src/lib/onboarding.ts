import { copyOf, formatList } from '@dfs/contracts'
import { useCallback, useEffect, useState } from 'react'
import type { OnboardingItem, OnboardingReport } from '../../../shared/api'
import { onboardingCopy } from '../copy/lib/onboarding'
import { api } from './api'
import { useLanguage } from './language'

export interface OnboardingState {
  report: OnboardingReport | null
  error: string | null
  checking: boolean
  recheck: () => void
}

export function useOnboarding(): OnboardingState {
  const [report, setReport] = useState<OnboardingReport | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [checking, setChecking] = useState(true)
  const language = useLanguage()
  const recheck = useCallback(() => {
    setChecking(true)
    api<OnboardingReport>(`/api/onboarding?language=${language}`)
      .then((next) => {
        setReport(next)
        setError(null)
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setChecking(false))
  }, [language])
  useEffect(recheck, [recheck])
  return { report, error, checking, recheck }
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
