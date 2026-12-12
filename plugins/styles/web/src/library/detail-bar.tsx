import { Badge } from '@dfs/ui/components/ui/badge'
import { Button } from '@dfs/ui/components/ui/button'
import { useCopy } from '@dfs/ui/lib/language'
import { ArrowLeft } from 'lucide-react'
import type { ReactNode } from 'react'
import { navigate, type ViewState } from '@/lib/view-state'
import { detailBarCopy } from '../copy/library/detail-bar'

export function DetailBar({
  title,
  dirty,
  status,
  back = { page: 'wall' },
  children,
}: {
  title: string
  dirty: boolean
  status?: ReactNode
  back?: ViewState
  children?: ReactNode
}) {
  const copy = useCopy(detailBarCopy)

  return (
    <header className="flex h-12 shrink-0 items-center gap-1.5 border-b px-4" data-detail-bar>
      <Button
        size="icon-sm"
        variant="ghost"
        className="-ms-1.5"
        aria-label={copy.back}
        onClick={() => void navigate(back)}
        data-back
      >
        <ArrowLeft />
      </Button>
      <h1 className="min-w-0 truncate font-medium text-sm leading-5">{title}</h1>
      {dirty ? (
        <Badge variant="warning" className="shrink-0" data-unsaved>
          {copy.unsaved}
        </Badge>
      ) : null}
      {status}
      <div className="min-w-0 flex-1" />
      {children}
    </header>
  )
}
