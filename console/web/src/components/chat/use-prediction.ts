import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { api } from '@/lib/api'
import { nextPrediction, PREDICTION_WINDOW_MS, type PredictionTurn } from '@/lib/composer-mode'
import { subscribeConsoleEvents } from '@/lib/events'
import { useSetting } from '@/lib/settings'
import { CONSOLE_SETTINGS } from '../../../../shared/api'

export function usePrediction(turn: PredictionTurn | null, available: boolean) {
  const enabled = useSetting(CONSOLE_SETTINGS.composerPredictions)?.value === true
  const [text, setText] = useState<string | null>(null)
  const active = useRef<PredictionTurn | null>(null)
  const dismiss = useCallback(() => {
    if (!active.current) return
    active.current = null
    setText(null)
  }, [])
  const { threadId, id, endedAt, visible } = turn ?? {}

  useLayoutEffect(() => {
    if (!enabled || !available || !threadId || !id || endedAt === undefined) return dismiss()
    if (!active.current && endedAt !== null) return
    const hide = () => {
      if (active.current?.endedAt != null) dismiss()
    }
    const update = () => {
      const next = nextPrediction(
        active.current,
        { threadId, id, endedAt, visible: !!visible && !document.hidden },
        Date.now(),
      )
      if (active.current === next) return
      active.current = next
      setText(null)
      if (!next || endedAt === null) return
      void api<{ text: string | null }>(`/api/threads/${encodeURIComponent(threadId)}/prediction`, {
        method: 'POST',
        body: { turnId: id },
      }).then(
        (result) => {
          if (active.current === next && !document.hidden && Date.now() - endedAt < PREDICTION_WINDOW_MS)
            setText(result.text)
        },
        () => {},
      )
    }
    const unsubscribe = subscribeConsoleEvents({
      onEvent: (event) => {
        if (event.type === 'prediction-cleared' && event.threadId === threadId && event.turnId === id) dismiss()
      },
      onDrop: dismiss,
    })
    update()
    document.addEventListener('visibilitychange', update)
    window.addEventListener('pagehide', hide)
    return () => {
      unsubscribe()
      document.removeEventListener('visibilitychange', update)
      window.removeEventListener('pagehide', hide)
      hide()
    }
  }, [enabled, available, threadId, id, endedAt, visible, dismiss])
  return { text, dismiss }
}
