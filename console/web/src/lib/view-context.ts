import type { ViewModelContext } from '@dfs/contracts'
import { reviewId } from '@dfs/ui/lib/review-entry'
import { useCallback, useEffect } from 'react'
import type { ReviewList } from './review-store'
import type { Reviews } from './use-reviews'
import { contextText, notifyModelContextSent, registerViewHandler, viewContextSummary } from './view-bridge'

export interface ShownContext {
  text: string
  summary: string
}

export interface ContextPart extends ShownContext {
  revision: string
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
  return text ? [...rest, { revision: reviewId(), source, value, text, summary: viewContextSummary(value) }] : rest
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
  return parts.filter((part) => !sent.some((entry) => entry.revision === part.revision))
}

function contextVersion(value: ViewModelContext) {
  if (!value.structuredContent) return ''
  let hash = 0
  for (const char of contextText(value)) hash = (Math.imul(31, hash) + char.charCodeAt(0)) | 0
  return JSON.stringify([value.structuredContent, hash])
}

export function receiveContext(
  before: ReviewList,
  source: string,
  value: ViewModelContext,
  append?: (previous: string) => string,
) {
  const prior = before.parts.find((part) => part.source === source)
  if (append && prior) value = { ...value, content: [{ type: 'text', text: append(prior.text) }] }
  const token = contextVersion(value)
  if (token && before.sentContexts[source] === token) return before
  if (JSON.stringify(prior?.value) === JSON.stringify(value)) return before
  const sentContexts = { ...before.sentContexts }
  delete sentContexts[source]
  return { ...before, sentContexts, parts: withContextPart(before.parts, source, value) }
}

export function deliveredContext(before: ReviewList, parts: ContextPart[]) {
  const sentContexts = { ...before.sentContexts }
  for (const part of parts) {
    if (part.value.structuredContent) sentContexts[part.source] = contextVersion(part.value)
  }
  return { ...before, parts: withoutSent(before.parts, parts), sentContexts }
}

export function useViewContext(owner: string, { scope, parts, failed }: Reviews) {
  useEffect(() => {
    const reported = new Set<string>()
    return registerViewHandler(owner, 'context', async (value, source, append) => {
      if (!contextText(value) && !reported.has(source)) return
      reported.add(source)
      await scope.update((before) => receiveContext(before, source, value, append)).catch(failed)
    })
  }, [owner, scope, failed])
  const take = useCallback(() => combineContext(owner, parts), [owner, parts])
  const sent = useCallback(
    async (taken: TakenContext, threadId: string) => {
      await scope.update((before) => deliveredContext(before, taken.parts)).catch(failed)
      for (const part of taken.parts)
        notifyModelContextSent(taken.owner, part.source, threadId, part.value.structuredContent)
    },
    [scope, failed],
  )

  const combined = take()
  const shown: ShownContext | null = combined ? { text: combined.text, summary: combined.summary } : null
  return { shown, take, sent }
}
