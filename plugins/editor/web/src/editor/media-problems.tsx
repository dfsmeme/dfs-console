import { Alert, AlertAction, AlertDescription } from '@dfs/ui/components/ui/alert'
import { Button } from '@dfs/ui/components/ui/button'
import { useCopy } from '@dfs/ui/lib/language'
import { TriangleAlert, X } from 'lucide-react'
import { type RefObject, useCallback, useEffect, useState } from 'react'
import { fetchMediaInfo, useServerEvent } from '@/lib/api'
import type { PathOf } from '@/timeline/references'
import { mediaProblemsCopy } from '../copy/editor/media-problems'
import { addProblem, type MediaProblem, mediaProblemText } from './media-problem-text'

export function useMediaProblems(frameRef: RefObject<HTMLElement | null>, pathOf: PathOf) {
  const [problems, setProblems] = useState<MediaProblem[]>([])
  useEffect(() => {
    const onError = (event: Event) => {
      const target = event.target
      if (!(target instanceof HTMLMediaElement) || !frameRef.current?.contains(target)) return
      event.stopImmediatePropagation()
      const path = pathOf(target.currentSrc || target.src)
      if (!path) return
      const detail = target.error?.message ?? null
      void fetchMediaInfo(path)
        .then((info) => info === null)
        .catch(() => false)
        .then((missing) =>
          setProblems((current) => addProblem(current, { path, text: mediaProblemText(path, missing, detail) })),
        )
    }
    window.addEventListener('error', onError, true)
    return () => window.removeEventListener('error', onError, true)
  }, [frameRef, pathOf])
  useServerEvent('public', () => setProblems([]))
  const dismiss = useCallback(() => setProblems([]), [])
  return { problems, dismiss }
}

export function MediaProblems({ problems, onDismiss }: { problems: readonly MediaProblem[]; onDismiss: () => void }) {
  const copy = useCopy(mediaProblemsCopy)

  if (problems.length === 0) return null
  return (
    <div className="pointer-events-none absolute inset-x-2 bottom-2 z-10 flex justify-center">
      <div className="pointer-events-auto max-w-xl rounded-xl bg-background shadow-lg/10">
        <Alert variant="warning" className="py-2" role="status" data-testid="media-problems">
          <TriangleAlert />
          <AlertDescription className="flex flex-col gap-0.5 break-all text-xs">
            {problems.map((problem) => (
              <p key={problem.path}>{problem.text}</p>
            ))}
          </AlertDescription>
          <AlertAction>
            <Button size="icon-xs" variant="ghost" aria-label={copy.close} onClick={onDismiss}>
              <X />
            </Button>
          </AlertAction>
        </Alert>
      </div>
    </div>
  )
}
