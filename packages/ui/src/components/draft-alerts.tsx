import { cellDraftsCopy } from '../copy/components/cell-drafts'
import { cellEditCopy } from '../copy/components/cell-edit'
import type { CellDraft, CellKey, Cells } from '../lib/cell-drafts'
import { useCopy } from '../lib/language'
import { FailureDetail } from './failure-detail'
import { Button } from './ui/button'

export function DraftAlerts<K extends CellKey>({
  cells,
  where,
}: {
  cells: Cells<K> & { failed: CellDraft<K>[] }
  where: (key: K) => string
}) {
  const copy = useCopy(cellDraftsCopy)
  const edit = useCopy(cellEditCopy)
  if (!cells.failed.length) return null
  return (
    <div className="max-h-32 shrink-0 overflow-auto">
      {cells.failed.map((draft) => (
        <div
          key={`${draft.key.id}:${draft.key.field}`}
          role="alert"
          data-testid="unsaved"
          className="flex shrink-0 flex-wrap items-center gap-1 bg-warning/10 px-3 py-1 text-sm text-warning-foreground"
        >
          <details className="min-w-0 flex-[1_1_10rem]" open={draft.conflict || undefined}>
            <summary className="cursor-pointer truncate">
              {copy.failed} · {where(draft.key)}
            </summary>
            {draft.failure ? (
              <div className="text-xs wrap-anywhere">
                {draft.failure.reason}
                <FailureDetail detail={draft.failure.detail} />
              </div>
            ) : null}
            <p className="max-h-16 select-text overflow-auto whitespace-pre-wrap wrap-anywhere">{draft.text}</p>
          </details>
          <Button
            size="xs"
            variant="outline"
            onMouseDown={(event) => event.preventDefault()}
            disabled={cells.disabled}
            onClick={() => cells.save(draft, draft.conflict)}
            data-testid="draft-retry"
          >
            {draft.conflict ? edit.keepLocal : copy.retry}
          </Button>
          <Button
            size="xs"
            variant="ghost"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => cells.discard(draft)}
          >
            {draft.conflict ? edit.viewLatest : copy.discard}
          </Button>
        </div>
      ))}
    </div>
  )
}
