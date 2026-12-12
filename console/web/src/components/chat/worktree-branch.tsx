import { PathText } from '@dfs/ui/components/path-text'
import { Popover, PopoverPopup, PopoverTrigger } from '@dfs/ui/components/ui/popover'
import { cn } from '@dfs/ui/lib/utils'
import { GitBranch } from 'lucide-react'
import { useRef } from 'react'
import type { ThreadWorktree } from '../../../../shared/api'
import { worktreeBranchCopy } from '../../copy/components/chat/worktree-branch'
import { useCopy } from '../../lib/language'

export function BranchName({ branch, className }: { branch: string; className?: string }) {
  return (
    <span className={cn('flex min-w-0 items-center gap-1 text-muted-foreground text-xs', className)}>
      <GitBranch className="size-3.5 shrink-0" aria-hidden="true" />
      <span className="truncate font-mono" title={branch}>
        {branch}
      </span>
    </span>
  )
}

export function WorktreeBranch({ worktree, className }: { worktree: ThreadWorktree; className?: string }) {
  const copy = useCopy(worktreeBranchCopy)

  const popup = useRef<HTMLDivElement>(null)
  return (
    <Popover>
      <PopoverTrigger
        data-thread-branch={worktree.branch}
        aria-label={copy.worktreeLabel(worktree.branch)}
        className={cn(
          'flex min-w-0 cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 text-muted-foreground text-xs outline-hidden transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring',
          className,
        )}
      >
        <GitBranch className="size-3.5 shrink-0" aria-hidden="true" />
        <span className="truncate font-mono">{worktree.branch}</span>
      </PopoverTrigger>
      <PopoverPopup
        ref={popup}
        initialFocus={popup}
        side="bottom"
        align="start"
        className="w-80 max-w-[calc(100vw-2rem)]"
        aria-label={copy.worktree}
        data-worktree-popup
      >
        <dl className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-xs">
          <dt className="text-muted-foreground">{copy.branch}</dt>
          <dd className="min-w-0 select-text">
            <PathText path={worktree.branch} />
          </dd>
          <dt className="text-muted-foreground">{copy.worktree}</dt>
          <dd className="min-w-0 select-text">
            <PathText path={worktree.dir} />
          </dd>
        </dl>
      </PopoverPopup>
    </Popover>
  )
}
