import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@dfs/ui/components/ui/empty'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { useRevealed } from '@dfs/ui/lib/loading-delay'
import { cn } from '@dfs/ui/lib/utils'
import type { ComponentProps, ReactNode } from 'react'
import { FailureDetail } from '@/components/failure-detail'

export function AreaEmpty({
  icon,
  status = false,
  title,
  description,
  detail,
  detailTestId,
  children,
  className,
  ...props
}: {
  icon: ReactNode
  status?: boolean
  title: ReactNode
  description?: ReactNode
  detail?: string | null
  detailTestId?: string
  children?: ReactNode
} & Omit<ComponentProps<'div'>, 'title'>) {
  return (
    <div className={cn('flex min-h-0 flex-1 flex-col overflow-y-auto', className)} data-slot="area-empty">
      <div aria-hidden className="min-h-0 flex-[1_1_0]" />
      <Empty className="flex-none gap-6 px-4 py-6 md:py-6" {...props}>
        <EmptyHeader className="max-w-lg">
          <EmptyMedia variant="icon" className={cn(status && 'text-muted-foreground')}>
            {icon}
          </EmptyMedia>
          <EmptyTitle className="font-semibold text-lg leading-7">{title}</EmptyTitle>
          {description ? <EmptyDescription className="leading-5">{description}</EmptyDescription> : null}
          <FailureDetail detail={detail ?? null} className="w-full" testId={detailTestId} />
        </EmptyHeader>
        {children ? <EmptyContent className="max-w-md">{children}</EmptyContent> : null}
      </Empty>
      <div aria-hidden className="min-h-0 flex-[1_1_20%]" />
    </div>
  )
}

export function AreaLoading({ title, testId }: { title: ReactNode; testId?: string }) {
  const revealed = useRevealed()
  if (!revealed)
    return (
      <div
        className="flex min-h-0 flex-1 flex-col"
        data-slot="area-empty"
        data-loading="waiting"
        data-testid={testId}
        aria-busy="true"
      />
    )
  return <AreaEmpty icon={<Spinner />} status title={title} role="status" aria-busy="true" data-testid={testId} />
}

export const BLOCK_EMPTY_TITLE = 'font-semibold text-sm leading-5'
