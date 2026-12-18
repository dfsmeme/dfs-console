import { Badge } from '@dfs/ui/components/ui/badge'
import { ChevronRight, History } from 'lucide-react'
import { localHistoryCopy } from '@/copy/pages/local-history-page'
import { formatDate } from '@/lib/format'
import { useCopy } from '@/lib/language'
import { Link } from '@/lib/router'
import { threadPath } from '@/lib/routes'
import type { ThreadSummary } from '../../../../shared/api'

export function LocalHistoryList({ sessions }: { sessions: ThreadSummary[] }) {
  const copy = useCopy(localHistoryCopy)
  if (!sessions.length) return null
  return (
    <section className="mt-8 max-w-300" data-local-history>
      <h2 className="mb-2 flex flex-wrap items-center gap-2 px-4 font-medium text-sm">
        <History className="size-4 text-muted-foreground" aria-hidden="true" />
        {copy.title}
        <Badge variant="outline">{copy.readOnly}</Badge>
      </h2>
      <ul className="divide-y">
        {sessions.map((thread) => (
          <li key={thread.id}>
            <Link
              to={threadPath(thread.id)}
              className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-lg px-4 py-3 text-sm hover:bg-muted focus-visible:ring-2"
            >
              <span className="min-w-0 truncate font-medium">{thread.title}</span>
              <span className="flex shrink-0 items-center gap-2 text-muted-foreground text-xs tabular-nums">
                {formatDate(thread.updatedAt)}
                <ChevronRight className="size-4" aria-hidden="true" />
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}
