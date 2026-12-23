import { ErrorText } from '@dfs/ui/components/error-text'
import { Button } from '@dfs/ui/components/ui/button'
import { loadFailureCopy } from '../../copy/components/settings/load-failure'
import { useCopy } from '../../lib/language'

export function LoadFailure({ error, onRetry }: { error: string; onRetry: () => void }) {
  const copy = useCopy(loadFailureCopy)
  return (
    <div className="flex items-center justify-between gap-3 px-4 py-2.5" data-load-failure>
      <div role="alert" className="min-w-0 wrap-anywhere text-destructive-foreground text-xs">
        <ErrorText text={error} />
      </div>
      <Button variant="outline" size="sm" className="shrink-0" onClick={onRetry} data-load-retry>
        {copy.retry}
      </Button>
    </div>
  )
}
