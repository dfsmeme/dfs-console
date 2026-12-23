import { copyOf, errorParts } from '@dfs/contracts'
import { AreaLoading } from '@dfs/ui/components/area-loading'
import { ErrorDetail, ErrorText } from '@dfs/ui/components/error-text'
import { Alert, AlertAction, AlertDescription } from '@dfs/ui/components/ui/alert'
import { Button } from '@dfs/ui/components/ui/button'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@dfs/ui/components/ui/empty'
import { useCopy } from '@dfs/ui/lib/language'
import { HardDriveUpload, Plus, RotateCw, SearchX, TriangleAlert } from 'lucide-react'
import type { ReactNode } from 'react'
import { missingAssetLines } from '@/lib/view-state'
import { addCopy } from '../copy/library/add'
import { libraryCopy } from '../copy/library/library'

export function AreaCenter({ children }: { children: ReactNode }) {
  return (
    <div className="relative min-h-72 flex-1" data-area-center>
      <div className="absolute inset-x-0 top-[40%] flex -translate-y-1/2 justify-center">{children}</div>
    </div>
  )
}

export const AREA_EMPTY = 'gap-6 px-4 py-0 md:py-0'
export const AREA_EMPTY_TITLE = 'font-semibold text-lg leading-7'

export function AreaFailure({ title, error, onRetry }: { title: string; error: string; onRetry: () => void }) {
  const tx = useCopy(libraryCopy)

  const { message, detail } = errorParts(error)
  return (
    <AreaCenter>
      <Empty className={AREA_EMPTY} data-area-failure>
        <EmptyHeader className="max-w-lg">
          <EmptyMedia variant="icon" className="text-muted-foreground">
            <TriangleAlert />
          </EmptyMedia>
          <EmptyTitle className={AREA_EMPTY_TITLE}>{title}</EmptyTitle>
          <EmptyDescription>{message}</EmptyDescription>
          {detail ? <ErrorDetail detail={detail} className="w-full" /> : null}
        </EmptyHeader>
        <EmptyContent>
          <Button size="lg" onClick={onRetry}>
            <RotateCw />
            {tx.retry}
          </Button>
        </EmptyContent>
      </Empty>
    </AreaCenter>
  )
}

export function StaleListAlert({ error, onRetry }: { error: string; onRetry: () => void }) {
  const tx = useCopy(libraryCopy)
  return (
    <Alert variant="error" data-list-stale>
      <TriangleAlert />
      <AlertDescription className="text-destructive-foreground">
        <ErrorText text={error} />
      </AlertDescription>
      <AlertAction>
        <Button size="xs" variant="outline" onClick={onRetry}>
          {tx.retry}
        </Button>
      </AlertAction>
    </Alert>
  )
}

export function EmptyLibrary({
  projectOnly,
  onShowAll,
  onImport,
}: {
  projectOnly: boolean
  onShowAll: () => void
  onImport: () => void
}) {
  const tx = useCopy(libraryCopy)

  return (
    <AreaCenter>
      <Empty className={AREA_EMPTY} data-empty={projectOnly ? 'project' : 'library'}>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <HardDriveUpload />
          </EmptyMedia>
          <EmptyTitle className={AREA_EMPTY_TITLE}>{projectOnly ? tx.noneInProject : tx.noneInLibrary}</EmptyTitle>
        </EmptyHeader>
        <EmptyContent className="flex-row flex-wrap justify-center gap-2">
          {projectOnly ? (
            <Button size="lg" variant="outline" onClick={onShowAll}>
              {tx.viewAll}
            </Button>
          ) : null}
          <Button size="lg" onClick={onImport} data-open-add>
            <Plus />
            {copyOf(addCopy).add}
          </Button>
        </EmptyContent>
      </Empty>
    </AreaCenter>
  )
}

export function DetailState({
  id,
  missing,
  failure,
  onRetry,
  onBack,
}: {
  id: string | null
  missing: boolean
  failure: string | null
  onRetry: () => void
  onBack: () => void
}) {
  const tx = useCopy(libraryCopy)

  if (failure) {
    return (
      <div className="flex min-h-full flex-col">
        <AreaFailure title={tx.loadFailed} error={failure} onRetry={onRetry} />
      </div>
    )
  }
  return (
    <div className="flex min-h-full flex-col">
      <AreaCenter>
        {missing ? (
          <Empty className={AREA_EMPTY} data-asset-missing>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <SearchX />
              </EmptyMedia>
              <EmptyTitle className={AREA_EMPTY_TITLE}>{tx.noSuchAsset}</EmptyTitle>
              <EmptyDescription>
                {missingAssetLines(id).map((line) => (
                  <span key={line} className="block">
                    {line}
                  </span>
                ))}
              </EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button size="lg" variant="outline" onClick={onBack}>
                {tx.backToList}
              </Button>
            </EmptyContent>
          </Empty>
        ) : (
          <AreaLoading title={tx.loadingAsset} className={AREA_EMPTY} />
        )}
      </AreaCenter>
    </div>
  )
}
