import type { ViewOpenRequest } from '@dfs/contracts'
import { Button } from '@dfs/ui/components/ui/button'
import { useCopy } from '@dfs/ui/lib/language'
import { FileSearch } from 'lucide-react'
import { useState } from 'react'
import { Hint } from '@/components/hint'
import { embedded, openViewInHost } from '@/lib/host'
import { repoPathOf } from '@/solo/sources'
import { fileRangeOf } from '@/timeline/references'
import { referenceKey, type TimelineItem } from '@/timeline/tracks'
import type { MediaProject } from '../../../shared/api'
import { openViewerCopy } from '../copy/viewer/open-viewer'
import { fileKindOf, NOT_EMBEDDED_VIEWER, viewerOpenRequest } from './viewer'

export function viewerRequestFor(project: MediaProject, item: TimelineItem, publicPath: string) {
  const range = item.kind === 'image' ? null : fileRangeOf(item)
  return viewerOpenRequest(repoPathOf(project, publicPath), fileKindOf(publicPath, item), {
    use: referenceKey(item),
    at: range?.from ?? null,
  })
}

export async function openViewer(request: ViewOpenRequest['params']) {
  if (!embedded) throw new Error(NOT_EMBEDDED_VIEWER())
  await openViewInHost(request)
}

export function OpenViewerButton({ request }: { request: ViewOpenRequest['params'] }) {
  const copy = useCopy(openViewerCopy)

  const [error, setError] = useState<string | null>(null)
  return (
    <>
      <Hint label={embedded ? null : NOT_EMBEDDED_VIEWER()}>
        <Button
          variant="ghost"
          size="sm"
          disabled={!embedded}
          onClick={() => {
            setError(null)
            openViewer(request).catch((caught: Error) => setError(caught.message))
          }}
          data-testid="open-viewer"
        >
          <FileSearch />
          {copy.viewInPanel}
        </Button>
      </Hint>
      {error ? <p className="basis-full ps-2.5 text-xs text-destructive-foreground">{error}</p> : null}
    </>
  )
}
