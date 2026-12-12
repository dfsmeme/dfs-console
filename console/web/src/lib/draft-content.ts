import { useEffect, useSyncExternalStore } from 'react'
import { currentDeck, keptDrafts } from './deck'
import { navigate } from './router'
import { draftPath } from './routes'

export interface DraftContent {
  text: boolean
  cards: number
  context: boolean
  snippet: string
}

const contents = new Map<string, DraftContent>()
let listed: ReadonlyMap<string, DraftContent> = new Map()
const listeners = new Set<() => void>()

function setListed(owner: string, content: DraftContent | null) {
  const before = listed.get(owner)
  if (content === null ? before === undefined : sameContent(before, content)) return
  const next = new Map(listed)
  if (content === null) next.delete(owner)
  else next.set(owner, content)
  listed = next
  for (const listener of listeners) listener()
}

function sameContent(a: DraftContent | undefined, b: DraftContent) {
  return (
    a !== undefined && a.text === b.text && a.cards === b.cards && a.context === b.context && a.snippet === b.snippet
  )
}

export function hasDraftContent(content: DraftContent | null | undefined) {
  return Boolean(content && (content.text || content.cards > 0 || content.context))
}

export function draftContentOf(owner: string) {
  return contents.get(owner) ?? null
}

export function useDraftContent(owner: string, content: DraftContent, shown: boolean) {
  const { text, cards, context, snippet } = content
  useEffect(() => {
    const next = { text, cards, context, snippet }
    contents.set(owner, next)
    if (!shown) setListed(owner, hasDraftContent(next) ? next : null)
  }, [owner, text, cards, context, snippet, shown])
  useEffect(
    () => () => {
      contents.delete(owner)
      setListed(owner, null)
    },
    [owner],
  )
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useListedDrafts() {
  return useSyncExternalStore(subscribe, () => listed)
}

const movedText = new Map<string, string>()

export function stashDraftText(projectId: string, text: string) {
  movedText.set(projectId, text)
}

export function takeDraftText(projectId: string) {
  const text = movedText.get(projectId) ?? null
  movedText.delete(projectId)
  return text
}

export function moveDraft(from: string, to: string, take: (() => string) | null) {
  if (from === to) return
  const target = keptDrafts(currentDeck()).find((draft) => draft.projectId === to)
  if (take && !hasDraftContent(target ? draftContentOf(target.key) : null)) {
    const text = take()
    if (text.trim()) stashDraftText(to, text)
  }
  navigate(draftPath(to), { replace: true })
}
