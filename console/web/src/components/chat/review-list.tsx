import { Button } from '@dfs/ui/components/ui/button'
import { Textarea } from '@dfs/ui/components/ui/textarea'
import { ChevronRight, Pencil, X } from 'lucide-react'
import { useState } from 'react'
import { reviewCopy } from '../../copy/lib/review'
import { useCopy } from '../../lib/language'
import type { planNotes } from '../../lib/review'
import type { Note } from '../../lib/review-store'
import type { Reviews } from '../../lib/use-reviews'
import { openViewRequest } from '../../lib/view-bridge'

export function ReviewList({ reviews, plan }: { reviews: Reviews; plan: ReturnType<typeof planNotes> }) {
  const copy = useCopy(reviewCopy)
  const [expanded, setExpanded] = useState(false)
  const [editing, setEditing] = useState<{ note: Note; text: string } | null>(null)
  const [error, setError] = useState('')
  const { notes } = reviews
  const listed = editing && !notes.some((note) => note.key === editing.note.key) ? [...notes, editing.note] : notes
  if (!listed.length && !reviews.error) return null
  const warning = plan.error || reviews.error || error
  const omitted = notes.filter((note) => note.missing && !plan.chosen.has(note)).length
  return (
    <section data-composer-select data-testid="reviews" className="border-b px-3 py-1 text-xs">
      {listed.length > 0 && (
        <button
          type="button"
          aria-expanded={expanded}
          className="flex w-full cursor-pointer items-center gap-1 py-1 text-start font-medium"
          onClick={() => setExpanded(!expanded)}
        >
          <ChevronRight className={expanded ? 'size-3 rotate-90' : 'size-3'} />
          {copy.title(listed.length)}
          {omitted > 0 && (
            <span className="ms-auto text-warning-foreground">
              {copy.skipped} · {omitted}
            </span>
          )}
        </button>
      )}
      {warning && (
        <p role="alert" className="text-warning-foreground">
          {warning}
        </p>
      )}
      {expanded && (
        <ol className="max-h-[min(30dvh,16rem)] divide-y overflow-auto">
          {listed.map((note) => (
            <li key={note.key} className="flex items-start gap-1 py-1.5">
              {editing?.note.key === note.key ? (
                <div className="flex w-full flex-col gap-1">
                  <Textarea
                    autoFocus
                    aria-label={copy.edit}
                    value={editing.text}
                    onChange={(e) => setEditing({ ...editing, text: e.target.value })}
                    onKeyDown={(e) => e.stopPropagation()}
                  />
                  <div className="flex justify-end gap-1">
                    <Button type="button" variant="ghost" size="xs" onClick={() => setEditing(null)}>
                      {copy.cancel}
                    </Button>
                    <Button
                      type="button"
                      size="xs"
                      disabled={!editing.text.trim()}
                      onClick={() => {
                        void reviews.edit(editing.note, editing.text.trim()).then((saved) => {
                          if (saved) setEditing(null)
                        })
                      }}
                    >
                      {copy.save}
                    </Button>
                  </div>
                </div>
              ) : (
                <>
                  <button
                    type="button"
                    className="min-w-0 flex-1 cursor-pointer text-start hover:text-primary"
                    onClick={() =>
                      setError(
                        openViewRequest(reviews.owner, {
                          plugin: note.plugin,
                          window: note.window,
                          params: note.params,
                        }) ?? '',
                      )
                    }
                  >
                    <span className="text-muted-foreground wrap-anywhere">
                      {note.where} · {plan.chosen.has(note) ? copy.picture : note.image ? copy.skipped : copy.plain}
                    </span>
                    <span className="block whitespace-pre-wrap text-sm wrap-anywhere">{note.text}</span>
                  </button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-label={copy.edit}
                    onClick={() => setEditing({ note, text: note.text })}
                  >
                    <Pencil />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-label={copy.remove}
                    onClick={() => void reviews.edit(note, null)}
                  >
                    <X />
                  </Button>
                </>
              )}
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}
