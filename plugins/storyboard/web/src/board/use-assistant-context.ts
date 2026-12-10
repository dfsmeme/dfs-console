import { useEffect, useRef } from 'react'
import { postSent } from '@/lib/api'
import { embedded, onModelContextSent, updateModelContext } from '@/lib/host'
import type { OwnerState } from '../../../shared/api'

export const THROUGH_KEY = 'storyboardChangesThrough'

export function useAssistantContext(owner: OwnerState | undefined) {
  const sent = useRef<string | null>(null)
  useEffect(() => {
    if (!embedded || !owner) return
    const text = owner.context?.text ?? null
    const key = text ? `${owner.through}\n${text}` : ''
    if (key === sent.current) return
    sent.current = key
    void updateModelContext(text, { [THROUGH_KEY]: owner.through }, owner.context?.summary ?? '').catch(() => {
      sent.current = null
    })
  }, [owner])

  useEffect(
    () =>
      onModelContextSent((params) => {
        const through = params.structuredContent?.[THROUGH_KEY]
        if (typeof through === 'number') void postSent(through).catch(() => {})
      }),
    [],
  )
}
