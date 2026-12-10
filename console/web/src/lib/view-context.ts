import type { ViewModelContext } from '@dfs/contracts'
import { useCallback, useEffect, useRef, useState } from 'react'
import { contextText, notifyModelContextSent, registerViewHandler, viewContextSummary } from './view-bridge'

export interface ShownContext {
  text: string
  summary: string
}

export interface ContextPart extends ShownContext {
  source: string
  value: ViewModelContext
}

export interface TakenContext extends ShownContext {
  owner: string
  parts: ContextPart[]
}

export function withContextPart(parts: readonly ContextPart[], source: string, value: ViewModelContext) {
  const text = contextText(value)
  const rest = parts.filter((part) => part.source !== source)
  return text ? [...rest, { source, value, text, summary: viewContextSummary(value) }] : rest
}

export function combineContext(owner: string, parts: readonly ContextPart[]): TakenContext | null {
  if (!parts.length) return null
  return {
    owner,
    parts: [...parts],
    text: parts.map((part) => part.text).join('\n\n'),
    summary: parts.map((part) => part.summary).join('\uff1b'),
  }
}

export function withoutSent(parts: readonly ContextPart[], sent: readonly ContextPart[]) {
  return parts.filter((part) => !sent.includes(part))
}

export function useViewContext(owner: string) {
  const [parts, setParts] = useState<readonly ContextPart[]>([])
  const latest = useRef(parts)
  latest.current = parts

  useEffect(
    () =>
      registerViewHandler(owner, 'context', (value, source) => {
        const next = withContextPart(latest.current, source, value)
        latest.current = next
        setParts(next)
      }),
    [owner],
  )

  const take = useCallback(() => combineContext(owner, latest.current), [owner])

  const sent = useCallback((taken: TakenContext, threadId: string) => {
    const next = withoutSent(latest.current, taken.parts)
    latest.current = next
    setParts(next)
    for (const part of taken.parts)
      notifyModelContextSent(taken.owner, part.source, threadId, part.value.structuredContent)
  }, [])

  const combined = combineContext(owner, parts)
  const shown: ShownContext | null = combined ? { text: combined.text, summary: combined.summary } : null
  return { shown, take, sent }
}
