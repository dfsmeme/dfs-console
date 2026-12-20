import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { api } from '@/lib/api'
import { useSetting } from '@/lib/settings'
import { CONSOLE_SETTINGS } from '../../../../shared/api'

export interface PredictionTurn {
  id: string
  completed: boolean
}

export function usePrediction(threadId: string | undefined, turn: PredictionTurn | null, available: boolean) {
  const enabled = useSetting(CONSOLE_SETTINGS.composerPredictions)?.value === true
  const [text, setText] = useState<string | null>(null)
  const active = useRef<{ id: string; requested: boolean } | null>(null)
  const dismiss = useCallback(() => {
    active.current = null
    setText(null)
  }, [])
  const id = turn?.id
  const completed = turn?.completed

  useLayoutEffect(() => {
    document.addEventListener('visibilitychange', dismiss)
    window.addEventListener('pagehide', dismiss)
    return () => {
      document.removeEventListener('visibilitychange', dismiss)
      window.removeEventListener('pagehide', dismiss)
      active.current = null
    }
  }, [dismiss])

  useLayoutEffect(() => {
    if (!enabled || !available || !threadId || !id || document.hidden) return dismiss()
    if (!completed) {
      active.current = { id, requested: false }
      setText(null)
      return
    }
    const pending = active.current
    if (pending?.id !== id) return dismiss()
    if (pending.requested) return
    pending.requested = true
    void api<{ text: string | null }>(`/api/threads/${encodeURIComponent(threadId)}/prediction`, {
      method: 'POST',
      body: { turnId: id },
    }).then(
      (result) => {
        if (active.current === pending && !document.hidden) setText(result.text)
      },
      () => {},
    )
  }, [enabled, available, threadId, id, completed, dismiss])
  return { text, dismiss }
}
