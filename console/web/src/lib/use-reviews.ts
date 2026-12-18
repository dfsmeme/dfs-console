import { copyOf } from '@dfs/contracts'
import { registerUnsaved } from '@dfs/ui/lib/page-version'
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { fileReceiverCopy } from '../copy/components/chat/file-receiver'
import { reviewCopy } from '../copy/lib/review'
import { renewDraft } from './deck'
import type { HandoffDraft } from './handoff'
import type { SendGrant } from './projects'
import { sortedNotes } from './review'
import { emptyList, type Note, type ReviewList, reviewScope, watchReviews } from './review-store'
import { threadSelection } from './uploads/thread-selection'
import { useComposerText } from './use-composer-text'
import { notifyReviews, registerViewHandler } from './view-bridge'

export function useReviews(owner: string, project: string, thread: string | null, grant: SendGrant | null) {
  const scope = useMemo(() => reviewScope(project, thread, grant), [project, thread, grant])
  const [state, setState] = useState<{ scope: typeof scope; list: ReviewList }>()
  const [error, setError] = useState('')
  const unsavedRemoval = useSyncExternalStore(threadSelection.subscribe, () => threadSelection.unsaved(project))
  const failed = useCallback(() => setError(copyOf(reviewCopy).error), [])
  const input = useComposerText(scope, failed)
  const addCard = useCallback(
    async (card: HandoffDraft, uploadId?: string) => {
      try {
        return await scope.add(card, uploadId)
      } catch {
        failed()
        throw new Error(copyOf(reviewCopy).error)
      }
    },
    [scope, failed],
  )
  useEffect(() => {
    let disposed = false
    let version = 0
    const reload = async () => {
      const token = ++version
      try {
        const list = await scope.load()
        if (disposed || token !== version) return
        if (!thread && !scope.active()) {
          renewDraft(owner)
          return
        }
        if (list.uncertain) setError(copyOf(fileReceiverCopy).selectionUnavailable)
        setState({ scope, list })
        notifyReviews(
          owner,
          list.notes.map(({ key, plugin, targets, text, capture, image }) => ({
            key,
            plugin,
            targets,
            text,
            capture: image ? undefined : capture,
          })),
        )
      } catch {
        if (!disposed && token === version) {
          failed()
          setState({ scope, list: emptyList() })
        }
      }
    }
    const stopRemoval = threadSelection.onRemoval((failedProject) => {
      if (failedProject === project) setError(copyOf(fileReceiverCopy).selectionUnavailable)
      void reload()
    })
    const stop = watchReviews(reload, scope.key)
    const unregister = registerViewHandler(owner, 'review', async (params) => {
      if (params.kind === 'subscribe') {
        await reload()
        return { count: 0, limited: false }
      }
      const result = await scope.change((notes) => {
        if (params.kind === 'image') {
          if (!notes.some((note) => note.key === params.key && !note.image)) return notes
          return notes.map((note) => (note.key === params.key ? { ...note, image: params.image } : note))
        }
        return [
          ...notes,
          ...params.entries
            .filter((entry) => !notes.some((note) => note.key === entry.key))
            .map((entry) => ({ ...entry, revision: 0 })),
        ]
      })
      return { count: result.notes.length, limited: result.limited }
    })
    void reload()
    return () => {
      disposed = true
      stop()
      stopRemoval()
      unregister()
    }
  }, [owner, scope, failed, thread, project])
  const list = state?.scope === scope ? state.list : null
  const notes = useMemo(() => sortedNotes(list?.notes ?? []), [list])
  const cards = list?.cards ?? []
  const drafted = Boolean(unsavedRemoval || input.text.trim() || notes.length || cards.length || list?.parts.length)
  useEffect(() => (drafted ? registerUnsaved(() => true) : undefined), [drafted])
  return {
    scope,
    failed,
    input,
    cards,
    addCard,
    uploads: list?.uploads ?? [],
    parts: list?.parts ?? [],
    removeCard: (key: string) => scope.removeCard(key).catch(failed),
    notes,
    owner,
    ready: Boolean(list),
    error: unsavedRemoval
      ? copyOf(fileReceiverCopy).removalUnsaved
      : error || (list?.limited ? copyOf(reviewCopy).limited : ''),
    settle: (id: string) => scope.settle(id).catch(failed),
    edit: async (target: Note, text: string | null) => {
      setError('')
      let saved = false
      try {
        await scope.change((before) => {
          const current = before.find((note) => note.key === target.key)
          if (!current || current.revision !== target.revision) {
            setError(copyOf(reviewCopy).changed)
            return before
          }
          saved = true
          if (text === null) return before.filter((note) => note !== current)
          const edited = { ...current, text, revision: target.revision + 1 }
          return before.map((note) => (note === current ? edited : note))
        })
        return saved
      } catch {
        failed()
        return false
      }
    },
    deliver: async (work: () => Promise<boolean>) => {
      setError('')
      let started = false
      try {
        const sent = await scope.send(
          notes,
          cards,
          async () => {
            started = true
            if (!(await work())) return false
            input.delivered()
            if (notes.length || cards.length) await scope.delivered(notes, cards).catch(failed)
            return true
          },
          list?.uploads,
        )
        if (!started)
          setError(
            cards.some((card) => card.upload && threadSelection.status(project, card.upload) === 'unknown')
              ? copyOf(fileReceiverCopy).selectionUnavailable
              : copyOf(reviewCopy).changed,
          )
        return sent
      } catch {
        failed()
        return false
      }
    },
  }
}
export type Reviews = ReturnType<typeof useReviews>
