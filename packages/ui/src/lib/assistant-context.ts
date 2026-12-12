import { useEffect, useRef } from 'react'
import { embedded, onModelContextSent, updateModelContext } from './host'

export interface ContextOwner {
  context: { text: string; summary: string } | null
  through: number
}

export function useAssistantContext(
  owner: ContextOwner | undefined,
  throughKey: string,
  postSent: (through: number) => Promise<unknown>,
) {
  const THROUGH_KEY = throughKey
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
  }, [owner, THROUGH_KEY])

  useEffect(
    () =>
      onModelContextSent((params) => {
        const through = params.structuredContent?.[THROUGH_KEY]
        if (typeof through === 'number') void postSent(through).catch(() => {})
      }),
    [THROUGH_KEY, postSent],
  )
}
