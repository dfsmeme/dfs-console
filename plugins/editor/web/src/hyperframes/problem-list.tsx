import { Alert, AlertDescription, AlertTitle } from '@dfs/ui/components/ui/alert'
import { Button } from '@dfs/ui/components/ui/button'
import { useCopy } from '@dfs/ui/lib/language'
import { TriangleAlert, X } from 'lucide-react'
import { problemListCopy } from '../copy/hyperframes/problem-list'
import type { FrameProblem } from './problems'

const LISTED = 6

export function ProblemList({
  problems,
  onReview,
  onDismiss,
}: {
  problems: readonly FrameProblem[]
  onReview?: () => void
  onDismiss: () => void
}) {
  const copy = useCopy(problemListCopy)

  if (problems.length === 0) return null
  const rest = problems.length - LISTED
  return (
    <div className="pointer-events-none absolute inset-x-2 bottom-2 z-10 flex max-h-[60%] justify-center">
      <div className="pointer-events-auto w-full max-w-xl overflow-auto rounded-xl bg-background shadow-lg/10">
        <Alert variant="error" className="py-2" role="alert" data-testid="frame-problems">
          <TriangleAlert className="self-center" />
          <AlertTitle className="flex items-center gap-2">
            <span className="min-w-0 flex-1 truncate">{copy.problems}</span>
            {onReview ? (
              <Button size="sm" variant="outline" data-testid="review-dependencies" onClick={onReview}>
                {copy.review}
              </Button>
            ) : null}
            <Button size="icon-xs" variant="ghost" aria-label={copy.close} onClick={onDismiss}>
              <X />
            </Button>
          </AlertTitle>
          <AlertDescription className="flex flex-col gap-1.5 text-xs">
            {problems.slice(0, LISTED).map((problem) => (
              <div key={problem.key} className="min-w-0" data-testid="frame-problem">
                {problem.where ? (
                  <p className="break-all font-medium font-mono text-foreground">{problem.where}</p>
                ) : null}
                <p className="whitespace-pre-wrap wrap-anywhere font-mono text-foreground/80">{problem.message}</p>
              </div>
            ))}
            {rest > 0 ? <p>{copy.more(rest)}</p> : null}
          </AlertDescription>
        </Alert>
      </div>
    </div>
  )
}
