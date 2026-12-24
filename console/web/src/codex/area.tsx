import { EmptyArea, EmptyIntro, LoadingArea } from '@dfs/ui/components/empty-area'
import { Button } from '@dfs/ui/components/ui/button'
import { EmptyContent } from '@dfs/ui/components/ui/empty'
import { useCopy } from '@dfs/ui/lib/language'
import { RotateCw, TriangleAlert } from 'lucide-react'
import type { ReactNode } from 'react'
import { codexPageCopy } from '../copy/codex/page'

export function Whole({
  icon,
  title,
  description,
  status,
  children,
}: {
  icon: ReactNode
  title: string
  description?: string
  status?: boolean
  children?: ReactNode
}) {
  return (
    <EmptyArea>
      <EmptyIntro icon={icon} title={title} description={description} status={status} />
      {children ? <EmptyContent>{children}</EmptyContent> : null}
    </EmptyArea>
  )
}

export function Waiting({ error, reload }: { error: string | null; reload: () => Promise<void> }) {
  const copy = useCopy(codexPageCopy)
  if (error === null) return <LoadingArea title={copy.loading} />
  return (
    <Whole icon={<TriangleAlert />} title={copy.readFailed} description={error} status>
      <Button size="lg" onClick={() => void reload()}>
        <RotateCw />
        {copy.refresh}
      </Button>
    </Whole>
  )
}

export function Stale({ error, reload }: { error: string | null; reload: () => Promise<void> }) {
  const copy = useCopy(codexPageCopy)
  if (error === null) return null
  return (
    <div
      className="flex items-center gap-2 rounded-lg bg-warning/8 px-3 py-1.5 text-sm text-warning-foreground"
      role="alert"
    >
      <span className="min-w-0 flex-1 wrap-break-word">{copy.refreshFailed(error)}</span>
      <Button size="xs" variant="ghost" onClick={() => void reload()}>
        {copy.refresh}
      </Button>
    </div>
  )
}
