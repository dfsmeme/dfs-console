import { copyOf, formatList, localized, type UnansweredUses } from '@dfs/contracts'
import { useCallback, useEffect, useState } from 'react'
import { fetchUses } from '@/lib/api'
import { useHostVisible } from '@/lib/host'
import type { UsesResponse, UsingProject } from '../../../shared/api'
import { usesCopy } from '../copy/library/uses'

export function unreachedUses(): UsesResponse {
  return {
    used: {},
    unanswered: [{ plugin: 'styles', name: copyOf(usesCopy).library, reason: 'failed' }],
    projectNamesKnown: true,
  }
}

export function useUses(revision: number) {
  const [uses, setUses] = useState<UsesResponse | null>(null)
  const [attempt, setAttempt] = useState(0)
  const visible = useHostVisible()
  useEffect(() => {
    void revision
    void attempt
    if (!visible) return
    const controller = new AbortController()
    fetchUses(controller.signal)
      .catch(unreachedUses)
      .then((next) => {
        if (!controller.signal.aborted) setUses(next)
      })
    return () => controller.abort()
  }, [revision, attempt, visible])
  const retry = () => {
    setUses(null)
    setAttempt((count) => count + 1)
  }
  const refresh = useCallback(() => setAttempt((count) => count + 1), [])
  return { uses, retry, refresh }
}

export function unansweredText(unanswered: readonly UnansweredUses[]) {
  if (!unanswered.length) return null
  const copy = copyOf(usesCopy)
  return copy.unanswered(
    formatList(
      unanswered.map(({ name, reason }) => (reason === 'missing' ? copy.missing(localized(name)) : localized(name))),
    ),
  )
}

export function projectLabel(project: Pick<UsingProject, 'name'>, namesKnown: boolean) {
  return project.name ?? (namesKnown ? copyOf(usesCopy).removed : copyOf(usesCopy).unknown)
}
