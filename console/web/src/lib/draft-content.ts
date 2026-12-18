import { copyOf } from '@dfs/contracts'
import { useEffect, useState } from 'react'
import { reviewCopy } from '../copy/lib/review'
import { currentDeck, type KeptDraft } from './deck'
import { projectDraftGrant } from './projects'
import { type ReviewScope, reviewScope, watchReviews } from './review-store'
import { navigate, navigationCount } from './router'
import { draftPath, parseRoute } from './routes'
import type { ListedDraft } from './thread-list'

const SNIPPET_MAX = 60

export function draftSnippet(text: string, cardTitle: string) {
  const line =
    text
      .split('\n')
      .find((each) => each.trim())
      ?.trim() ?? cardTitle.trim()
  return line.length > SNIPPET_MAX ? line.slice(0, SNIPPET_MAX) : line
}

async function savedDraft(projectId: string, scope: ReviewScope, mounted?: KeptDraft): Promise<ListedDraft | null> {
  const { cards, notes, parts } = await scope.load()
  const { text } = scope.readText()
  if (!scope.active() || (!text.trim() && !cards.length && !notes.length && !parts.length)) return null
  const title = cards[0]?.title ?? (notes.length ? copyOf(reviewCopy).title(notes.length) : '')
  return {
    projectId,
    key: mounted?.key ?? scope.key,
    openedAt: mounted?.openedAt ?? scope.openedAt(),
    snippet: draftSnippet(text, title),
  }
}

export function useListedDrafts(
  projects: readonly { id: string }[] | undefined,
  mounted: KeptDraft[],
  current: string | null,
) {
  const [listed, setListed] = useState<ListedDraft[]>([])
  useEffect(() => {
    let version = 0
    const refresh = async () => {
      const token = ++version
      const drafts = await Promise.all(
        (projects ?? []).map(({ id }) =>
          savedDraft(
            id,
            reviewScope(id, null),
            mounted.find((d) => d.projectId === id),
          ).catch(() => null),
        ),
      )
      if (token !== version) return
      setListed((before) =>
        drafts
          .filter((draft): draft is ListedDraft => draft !== null)
          .map((draft) => {
            const frozen = current === draft.projectId && before.find((row) => row.key === draft.key)
            return frozen ? { ...draft, snippet: frozen.snippet } : draft
          })
          .sort((a, b) => b.openedAt - a.openedAt),
      )
    }
    const stop = watchReviews(refresh)
    const storage = (event: StorageEvent) => {
      if (event.key?.endsWith(':text') && projects?.some((p) => `${reviewScope(p.id, null).key}:text` === event.key))
        void refresh()
    }
    window.addEventListener('storage', storage)
    void refresh()
    return () => {
      ++version
      stop()
      window.removeEventListener('storage', storage)
    }
  }, [projects, mounted, current])
  return listed
}

const movedText = new Map<string, string>()

export function takeDraftText(projectId: string) {
  const text = movedText.get(projectId) ?? null
  movedText.delete(projectId)
  return text
}

let lastChoice = 0

export async function moveDraft(from: string, to: string, take: (() => string) | null) {
  const choice = ++lastChoice
  const page = navigationCount()
  const slot = currentDeck().slots[0]
  if (from === to || slot?.projectId !== from || slot.threadId !== null) return
  const fromGrant = projectDraftGrant(from)
  const toGrant = projectDraftGrant(to)
  if (!fromGrant || !toGrant) return

  const source = reviewScope(from, null)
  const target = reviewScope(to, null)
  const moveText = take && !(await savedDraft(to, target).catch(() => true))
  if (choice !== lastChoice || page !== navigationCount()) return
  const route = parseRoute(location.pathname)
  if (route.kind !== 'draft' || route.projectId !== from || slot !== currentDeck().slots[0]) return
  if (fromGrant !== projectDraftGrant(from) || toGrant !== projectDraftGrant(to)) return
  try {
    if (!source.active() || !target.active()) return
  } catch {
    return
  }
  if (moveText) {
    const text = take()
    if (text.trim()) movedText.set(to, text)
  }
  navigate(draftPath(to), { replace: true })
}
