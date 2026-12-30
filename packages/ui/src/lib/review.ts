import { copyOf, type ReviewEntry, type ReviewMark } from '@dfs/contracts'
import { type KeyboardEvent, useCallback, useEffect, useRef, useState } from 'react'
import { toastManager } from '../components/ui/toast'
import { reviewCopy } from '../copy/lib/review'
import { embedded, onReviewChanged, reviewInHost } from './host'

export function saveOnEnter(event: KeyboardEvent, save: () => void) {
  if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing || event.keyCode === 229) return
  event.preventDefault()
  event.stopPropagation()
  if (!event.repeat) save()
}

export async function saveNotes(entries: ReviewEntry[]) {
  const copy = copyOf(reviewCopy)
  try {
    const result = await reviewInHost({ kind: 'add', entries })
    toastManager.add({
      title: copy.count(result.count),
      description: result.limited ? copy.limited : undefined,
      type: result.limited ? 'warning' : 'success',
    })
    return true
  } catch (error) {
    toastManager.add({
      title: copy.failed,
      description: error instanceof Error ? error.message : String(error),
      type: 'error',
    })
    return false
  }
}

export function useReviewMarks(plugin: string, capture?: (recipe: string) => Promise<ReviewEntry['image'] | null>) {
  const [marks, setMarks] = useState<ReviewMark[]>([])
  const enabled = Boolean(capture)
  const latest = useRef(capture)
  latest.current = capture
  useEffect(() => {
    const attempted = new Set<string>()
    return onReviewChanged((all) => {
      const mine = all.filter((mark) => mark.plugin === plugin)
      setMarks(mine)
      for (const { key, capture } of mine) {
        if (!enabled || !capture || !latest.current || attempted.has(key)) continue
        attempted.add(key)
        void latest
          .current(capture)
          .then(async (image) => {
            if (image === null) return
            if (!image) throw new Error()
            const result = await reviewInHost({ kind: 'image', key, image })
            if (result.limited) toastManager.add({ title: copyOf(reviewCopy).limited, type: 'warning' })
          })
          .catch(() => toastManager.add({ title: copyOf(reviewCopy).missing, type: 'warning' }))
      }
    })
  }, [plugin, enabled])
  return marks
}

export function useLegacyNotes<T>(key: string, parse: (raw: string | null) => T[], convert: (draft: T) => ReviewEntry) {
  const read = useCallback(() => {
    try {
      return embedded ? parse(sessionStorage.getItem(key)) : []
    } catch {
      return []
    }
  }, [key, parse])
  const [count, setCount] = useState(() => read().length)
  useEffect(() => {
    const refresh = () => setCount(read().length)
    window.addEventListener('storage', refresh)
    return () => window.removeEventListener('storage', refresh)
  }, [read])
  const claim = async () => {
    const items = read()
    if (items.length && (await saveNotes(items.map(convert)))) sessionStorage.removeItem(key)
    setCount(read().length)
  }
  return count
    ? {
        label: copyOf(reviewCopy).claim(count),
        claim: () => (navigator.locks ? navigator.locks.request(key, claim) : claim()),
      }
    : null
}
