import { errorParts } from '@dfs/contracts'
import { ErrorDetail } from '@dfs/ui/components/error-text'
import { Button } from '@dfs/ui/components/ui/button'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@dfs/ui/components/ui/empty'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { useRevealed } from '@dfs/ui/lib/loading-delay'
import { cn } from '@dfs/ui/lib/utils'
import { RotateCw, TriangleAlert } from 'lucide-react'
import type { ComponentProps, ReactNode } from 'react'
import { emptyAreaCopy } from '../copy/components/empty-area'
import { useCopy } from '../lib/language'

const AREA_STATUS_ICON = 'text-muted-foreground'
const AREA_FAILURE_HEADER = 'max-w-lg'

export function EmptyArea({ className, children, ...props }: ComponentProps<'div'>) {
  return (
    <div {...props} className={cn('flex min-h-0 flex-1 flex-col', className)}>
      <div className="flex min-h-fit shrink-0 basis-4/5 flex-col">{children}</div>
    </div>
  )
}

export function LoadingArea({
  title,
  revealed,
  ...props
}: ComponentProps<'div'> & { title: string; revealed?: boolean }) {
  const waited = useRevealed()
  if (!(revealed ?? waited)) return <EmptyArea data-loading-area="waiting" aria-busy="true" {...props} />
  return (
    <EmptyArea data-loading-area="shown" aria-busy="true" {...props}>
      <Empty role="status">
        <EmptyHeader>
          <EmptyMedia variant="icon" className={AREA_STATUS_ICON}>
            <Spinner />
          </EmptyMedia>
          <EmptyTitle className="font-semibold text-lg leading-7">{title}</EmptyTitle>
        </EmptyHeader>
      </Empty>
    </EmptyArea>
  )
}

export function FailureArea({
  title,
  error,
  onRetry,
  ...props
}: ComponentProps<'div'> & { title: string; error: string; onRetry: () => void }) {
  const copy = useCopy(emptyAreaCopy)

  const { message, detail } = errorParts(error)
  return (
    <EmptyArea data-failure-area {...props}>
      <AreaFailure title={title} message={message} detail={detail}>
        <Button size="lg" onClick={onRetry}>
          <RotateCw />
          {copy.retry}
        </Button>
      </AreaFailure>
    </EmptyArea>
  )
}

export function AreaFailure({
  icon = <TriangleAlert />,
  title,
  message,
  detail,
  children,
  ...props
}: Omit<ComponentProps<'div'>, 'title'> & {
  icon?: ReactNode
  title: ReactNode
  message: ReactNode
  detail?: string | null
}) {
  return (
    <Empty {...props}>
      <EmptyHeader className={AREA_FAILURE_HEADER}>
        <EmptyMedia variant="icon" className={AREA_STATUS_ICON}>
          {icon}
        </EmptyMedia>
        <EmptyTitle className="font-semibold text-lg leading-7">{title}</EmptyTitle>
        {message ? <EmptyDescription>{message}</EmptyDescription> : null}
        {detail ? <ErrorDetail detail={detail} className="w-full" /> : null}
      </EmptyHeader>
      {children ? <EmptyContent>{children}</EmptyContent> : null}
    </Empty>
  )
}
