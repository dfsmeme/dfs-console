import { Button } from '@dfs/ui/components/ui/button'
import { SquareArrowOutUpRight } from 'lucide-react'
import { useMemo } from 'react'
import { ConversationPane } from '@/components/conversation-pane'
import { ShellContext, type ShellControls, useShell } from '@/components/shell/shell-context'
import { Link } from '@/lib/router'
import { threadPath } from '@/lib/routes'
import type { ThreadSummary } from '../../../shared/api'
import { childThreadPaneCopy } from '../copy/components/child-thread-pane'
import { useCopy } from '../lib/language'

const settled = () => {}

export function ChildThreadPane({
  projectId,
  projectLabel,
  threadId,
  owner,
  shown,
  threads,
  threadsError,
}: {
  projectId: string
  projectLabel: string | null
  threadId: string
  owner: string
  shown: boolean
  threads: ThreadSummary[] | null
  threadsError: string | null
}) {
  const copy = useCopy(childThreadPaneCopy)

  const outer = useShell()
  const shell = useMemo<ShellControls>(() => ({ ...outer, chatShown: shown, showChat: settled }), [outer, shown])
  return (
    <div data-child-thread={threadId} className="flex min-h-0 flex-1 flex-col bg-background">
      <ShellContext.Provider value={shell}>
        <ConversationPane
          projectId={projectId}
          projectLabel={projectLabel}
          threadId={threadId}
          owner={`${owner}~${threadId}`}
          visible={shown}
          threads={threads}
          threadsError={threadsError}
          onSettled={settled}
          newThread={false}
          headerEnd={
            <Button
              variant="ghost"
              size="icon-sm"
              title={copy.openAsThread}
              aria-label={copy.openAsThread}
              className="text-muted-foreground"
              render={<Link to={threadPath(threadId)} />}
            >
              <SquareArrowOutUpRight />
            </Button>
          }
        />
      </ShellContext.Provider>
    </div>
  )
}
