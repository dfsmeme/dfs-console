import { copyOf } from '@dfs/contracts'
import { useEffect, useState } from 'react'
import { reviewCopy } from '../copy/lib/review'
import type { KeptDraft } from './deck'
import { reviewScope, watchReviews } from './review-store'
import { navigate } from './router'
import { draftPath } from './routes'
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

async function savedDraft(projectId: string, mounted?: KeptDraft): Promise<ListedDraft | null> {
  const scope = reviewScope(projectId, null)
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

export function stashDraftText(projectId: string, text: string) {
  movedText.set(projectId, text)
}

export function takeDraftText(projectId: string) {
  const text = movedText.get(projectId) ?? null
  movedText.delete(projectId)
  return text
}

export async function moveDraft(from: string, to: string, take: (() => string) | null) {
  if (from === to) return
  if (take && !(await savedDraft(to).catch(() => true))) {
    const text = take()
    if (text.trim()) stashDraftText(to, text)
  }
  navigate(draftPath(to), { replace: true })
}
