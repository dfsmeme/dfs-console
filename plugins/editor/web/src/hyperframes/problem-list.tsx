import { Alert, AlertAction, AlertDescription, AlertTitle } from '@dfs/ui/components/ui/alert'
import { Button } from '@dfs/ui/components/ui/button'
import { useCopy } from '@dfs/ui/lib/language'
import { TriangleAlert, X } from 'lucide-react'
import { problemListCopy } from '../copy/hyperframes/problem-list'
import type { FrameProblem } from './problems'

const LISTED = 6

export function ProblemList({ problems, onDismiss }: { problems: readonly FrameProblem[]; onDismiss: () => void }) {
  const copy = useCopy(problemListCopy)

  if (problems.length === 0) return null
  const rest = problems.length - LISTED
  return (
    <div className="pointer-events-none absolute inset-x-2 bottom-2 z-10 flex max-h-[60%] justify-center">
      <div className="pointer-events-auto w-full max-w-xl overflow-auto rounded-xl bg-background shadow-lg/10">
        <Alert variant="error" className="py-2" role="alert" data-testid="frame-problems">
          <TriangleAlert />
          <AlertTitle>{copy.problems}</AlertTitle>
          <AlertDescription className="flex flex-col gap-1.5 text-xs">
            {problems.slice(0, LISTED).map((problem) => (
              <div key={problem.key} className="min-w-0" data-testid="frame-problem">
                {problem.where ? (
                  <p className="break-all font-medium font-mono text-foreground">{problem.where}</p>
                ) : null}
                <p className="whitespace-pre-wrap break-words font-mono">{problem.message}</p>
              </div>
            ))}
            {rest > 0 ? <p>{copy.more(rest)}</p> : null}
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
