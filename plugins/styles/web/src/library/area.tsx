import { AreaLoading } from '@dfs/ui/components/area-loading'
import { ErrorText } from '@dfs/ui/components/error-text'
import { Button } from '@dfs/ui/components/ui/button'
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@dfs/ui/components/ui/empty'
import { useCopy } from '@dfs/ui/lib/language'
import { Palette, RotateCw } from 'lucide-react'
import type { ReactNode } from 'react'
import { areaCopy } from '../copy/library/area'

const AREA_EMPTY = 'gap-6 px-4 py-0 md:py-0'

function AreaCenter({ children }: { children: ReactNode }) {
  return (
    <div className="relative min-h-72 flex-1" data-area-center>
      <div className="absolute inset-x-0 top-[40%] flex -translate-y-1/2 justify-center">{children}</div>
    </div>
  )
}

export function AreaWait({ title }: { title: string }) {
  return (
    <AreaCenter>
      <AreaLoading title={title} className={AREA_EMPTY} />
    </AreaCenter>
  )
}

export function AreaNone({
  title,
  icon = <Palette />,
  children,
}: {
  title: string
  icon?: ReactNode
  children: ReactNode
}) {
  return (
    <AreaCenter>
      <Empty className={AREA_EMPTY} data-area-none>
        <EmptyHeader>
          <EmptyMedia variant="icon">{icon}</EmptyMedia>
          <EmptyTitle className="font-semibold text-lg leading-7">{title}</EmptyTitle>
        </EmptyHeader>
        {children}
      </Empty>
    </AreaCenter>
  )
}

export function AreaFailure({ title, error, onRetry }: { title: string; error: string; onRetry?: () => void }) {
  const copy = useCopy(areaCopy)

  return (
    <AreaCenter>
      <Empty className={AREA_EMPTY}>
        <EmptyHeader className="max-w-128">
          <EmptyMedia variant="icon" className="text-muted-foreground">
            <Palette />
          </EmptyMedia>
          <EmptyTitle className="font-semibold text-lg leading-7">{title}</EmptyTitle>
          <EmptyDescription>
            <ErrorText text={error} />
          </EmptyDescription>
        </EmptyHeader>
        {onRetry ? (
          <Button size="lg" onClick={onRetry}>
            <RotateCw />
            {copy.retry}
          </Button>
        ) : null}
      </Empty>
    </AreaCenter>
  )
}
