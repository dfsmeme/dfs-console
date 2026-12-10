import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { Spinner } from '@/components/ui/spinner'
import { useRevealed } from '@/lib/loading-delay'
import { cn } from '@/lib/utils'

export function AreaLoading({ title, className }: { title: string; className?: string }) {
  const revealed = useRevealed()
  if (!revealed) return null
  return (
    <Empty className={cn(className)} role="status" aria-busy="true" data-area-loading>
      <EmptyHeader>
        <EmptyMedia variant="icon" className="text-muted-foreground">
          <Spinner />
        </EmptyMedia>
        <EmptyTitle className="font-semibold text-lg leading-7">{title}</EmptyTitle>
      </EmptyHeader>
    </Empty>
  )
}
