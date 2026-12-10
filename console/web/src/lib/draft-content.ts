import { useEffect } from 'react'

export interface DraftContent {
  text: boolean
  cards: number
  context: boolean
}

const contents = new Map<string, DraftContent>()

export function hasDraftContent(content: DraftContent | null | undefined) {
  return Boolean(content && (content.text || content.cards > 0 || content.context))
}

export function draftContentOf(owner: string) {
  return contents.get(owner) ?? null
}

export function useDraftContent(owner: string, content: DraftContent) {
  const { text, cards, context } = content
  useEffect(() => {
    contents.set(owner, { text, cards, context })
  }, [owner, text, cards, context])
  useEffect(() => () => void contents.delete(owner), [owner])
}
