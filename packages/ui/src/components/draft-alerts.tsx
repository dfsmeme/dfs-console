import { cellDraftsCopy } from '../copy/components/cell-drafts'
import type { CellDraft, useCellDrafts } from '../lib/cell-drafts'
import { useCopy } from '../lib/language'
import type { CellKey } from './cell-edit'
import { Button } from './ui/button'

export function DraftAlerts<K extends CellKey>({
  drafts,
  where,
  disabled,
  stop,
}: {
  drafts: ReturnType<typeof useCellDrafts<K>>
  where: (key: K) => string
  disabled: boolean
  stop: (key: K) => void
}) {
  const copy = useCopy(cellDraftsCopy)
  if (!drafts.failed.length) return null
  const retry = async (draft: CellDraft<K>) => {
    const reply = await drafts.save(draft.key, draft.text, draft.version)
    if (reply?.ok) stop(draft.key)
  }
  return (
    <div className="max-h-32 shrink-0 overflow-auto">
      {drafts.failed.map((draft) => (
        <div
          key={`${draft.key.id}:${draft.key.field}`}
          role="alert"
          data-testid="unsaved"
          className="flex shrink-0 flex-wrap items-center gap-1 bg-warning/10 px-3 py-1 text-sm text-warning-foreground"
        >
          <details className="min-w-0 flex-1">
            <summary className="cursor-pointer truncate">
              {copy.failed} · {where(draft.key)}
            </summary>
            <p className="max-h-16 select-text overflow-auto whitespace-pre-wrap wrap-anywhere">{draft.text}</p>
          </details>
          <Button
            size="xs"
            variant="outline"
            onMouseDown={(event) => event.preventDefault()}
            disabled={disabled}
            onClick={() => void retry(draft)}
            data-testid="draft-retry"
          >
            {copy.retry}
          </Button>
          <Button
            size="xs"
            variant="ghost"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => stop(draft.key)}
          >
            {copy.discard}
          </Button>
        </div>
      ))}
    </div>
  )
}
