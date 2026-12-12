import type { ComponentProps, ReactNode } from 'react'
import { useRevealed } from '../lib/loading-delay'
import { cn } from '../lib/utils'
import { Phrased } from './phrased'
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from './ui/empty'
import { Spinner } from './ui/spinner'

export function EmptyArea({ className, ...props }: ComponentProps<typeof Empty>) {
  return (
    <div className="flex flex-1 flex-col">
      <div className="flex min-h-[80%] shrink-0 flex-col justify-center">
        <Empty className={cn('flex-none py-6 md:py-6', className)} {...props} />
      </div>
    </div>
  )
}

export function EmptyIntro({
  icon,
  title,
  description,
  status = false,
  children,
}: {
  icon: ReactNode
  title: string
  description?: string
  status?: boolean
  children?: ReactNode
}) {
  return (
    <EmptyHeader className={status ? 'max-w-lg' : undefined}>
      <EmptyMedia variant="icon" className={status ? 'text-muted-foreground' : undefined}>
        {icon}
      </EmptyMedia>
      <EmptyTitle className="font-semibold text-lg">{title}</EmptyTitle>
      {description ? (
        <EmptyDescription>
          <Phrased text={description} />
        </EmptyDescription>
      ) : null}
      {children}
    </EmptyHeader>
  )
}

export function LoadingArea({ title, testId }: { title: string; testId?: string }) {
  const revealed = useRevealed()
  if (!revealed)
    return <div className="flex flex-1 flex-col" data-loading="waiting" data-testid={testId} aria-busy="true" />
  return (
    <EmptyArea role="status" aria-busy="true" data-testid={testId}>
      <EmptyIntro icon={<Spinner />} title={title} status />
    </EmptyArea>
  )
}
