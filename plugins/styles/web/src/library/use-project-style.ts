import {
  copyOf,
  type MainStyleChange,
  type MainStyleResult,
  PLUGIN_OWNER_QUERY,
  PLUGIN_PROJECT_QUERY,
} from '@dfs/contracts'
import { useCallback, useEffect, useState } from 'react'
import { fetchProjectStyle, setProjectStyle } from '@/lib/api'
import { useHostVisible } from '@/lib/host'
import { PICKING } from '@/lib/refer'
import type { ProjectStyleResponse } from '../../../shared/api'
import { projectStyleCopy } from '../copy/library/project-style'

const query = new URLSearchParams(window.location.search)
export const PICK_TARGET = PICKING
  ? { project: query.get(PLUGIN_PROJECT_QUERY) ?? '', owner: query.get(PLUGIN_OWNER_QUERY) ?? '' }
  : null

export function useProjectStyle(revision: number, onChanged: () => void) {
  const [answer, setAnswer] = useState<ProjectStyleResponse | null>(null)
  const [attempt, setAttempt] = useState(0)
  const visible = useHostVisible()
  useEffect(() => {
    void revision
    void attempt
    if (!PICK_TARGET || !visible) return
    const controller = new AbortController()
    fetchProjectStyle(PICK_TARGET.project, PICK_TARGET.owner, controller.signal)
      .then(setAnswer)
      .catch((caught: Error) => {
        if (!controller.signal.aborted) setAnswer({ ok: false, error: caught.message, project: null })
      })
    return () => controller.abort()
  }, [revision, attempt, visible])
  const retry = useCallback(() => setAttempt((count) => count + 1), [])
  const set = useCallback(
    async (change: MainStyleChange): Promise<MainStyleResult> => {
      if (!PICK_TARGET) return { ok: false, conflict: false, error: copyOf(projectStyleCopy).unread, state: null }
      const result = await setProjectStyle(PICK_TARGET.project, PICK_TARGET.owner, change)
      const state = result.state
      if (result.ok) onChanged()
      if (state) setAnswer((current) => (current ? { ok: true, state, project: current.project } : current))
      return result
    },
    [onChanged],
  )
  return { answer, state: answer?.ok ? answer.state : null, retry, set }
}

export type ProjectStyle = ReturnType<typeof useProjectStyle>
