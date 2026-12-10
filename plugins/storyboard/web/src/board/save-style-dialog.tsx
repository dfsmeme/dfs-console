import { STYLE_NAME_LIMIT, STYLE_SECTION_LIMIT } from '@dfs/contracts'
import { useState } from 'react'
import { FailureText } from '@/components/failure-detail'
import { Button } from '@/components/ui/button'
import { Dialog, DialogFooter, DialogHeader, DialogPanel, DialogPopup, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { Textarea } from '@/components/ui/textarea'
import { toastManager } from '@/components/ui/toast'
import { postStyle } from '@/lib/api'
import { useHostModal } from '@/lib/host'
import { cn } from '@/lib/utils'
import type { StoryboardState } from '../../../shared/api'
import { saveStyleCopy } from '../copy/board/save-style-dialog'
import { useCopy } from '../lib/language'
import { allShots } from './format'
import { FrameView } from './frame-view'
import { Field } from './side'

export interface StyleDraft {
  name: string
  look: string
  cover: string | null
}

export function SaveStyleDialog({
  draft,
  state,
  onDraft,
  onSaved,
}: {
  draft: StyleDraft | null
  state: StoryboardState
  onDraft: (draft: StyleDraft | null) => void
  onSaved: () => void
}) {
  const copy = useCopy(saveStyleCopy)

  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const close = () => {
    onDraft(null)
    setError(null)
  }
  useHostModal(draft !== null, close)
  const covers = allShots(state.panels).filter((item) => item.shot.hasHtml)
  const save = async () => {
    if (!draft) return
    setSaving(true)
    setError(null)
    try {
      const answer = await postStyle(draft.name.trim(), draft.look.trim(), draft.cover)
      if (answer.ok) {
        toastManager.add({ title: copy.saved, description: answer.style.name, type: 'success' })
        onSaved()
        close()
      } else setError(answer.error)
    } catch (failure) {
      setError((failure as Error).message)
    } finally {
      setSaving(false)
    }
  }
  return (
    <Dialog
      open={draft !== null}
      onOpenChange={(open) => {
        if (!open) close()
      }}
    >
      <DialogPopup className="sm:max-w-xl" data-testid="save-style">
        <DialogHeader>
          <DialogTitle>{copy.title}</DialogTitle>
        </DialogHeader>
        {draft ? (
          <DialogPanel className="flex flex-col gap-3">
            <Field label={copy.name}>
              <Input
                value={draft.name}
                maxLength={STYLE_NAME_LIMIT}
                onChange={(event) => onDraft({ ...draft, name: event.target.value })}
                aria-label={copy.name}
                data-testid="save-style-name"
              />
            </Field>
            <Field label={copy.look}>
              <Textarea
                value={draft.look}
                maxLength={STYLE_SECTION_LIMIT}
                onChange={(event) => onDraft({ ...draft, look: event.target.value })}
                aria-label={copy.look}
                className="[&_textarea]:max-h-64"
                data-testid="save-style-look"
              />
            </Field>
            <Field label={copy.cover}>
              <div className="flex gap-2 overflow-x-auto p-0.5 pb-2">
                <button
                  type="button"
                  aria-pressed={draft.cover === null}
                  className={cn(
                    'flex w-16 shrink-0 cursor-pointer items-center justify-center rounded-lg bg-muted text-muted-foreground text-xs outline-2 outline-transparent',
                    draft.cover === null && 'outline-ring',
                  )}
                  onClick={() => onDraft({ ...draft, cover: null })}
                >
                  {copy.none}
                </button>
                {covers.map(({ shot }) => (
                  <button
                    key={shot.id}
                    type="button"
                    aria-pressed={draft.cover === shot.id}
                    aria-label={copy.coverShot(shot.number)}
                    className={cn(
                      'w-16 shrink-0 cursor-pointer rounded-lg outline-2 outline-transparent',
                      draft.cover === shot.id && 'outline-ring',
                    )}
                    onClick={() => onDraft({ ...draft, cover: shot.id })}
                    data-testid="save-style-cover"
                  >
                    <FrameView shot={shot.id} frame={shot.frame} width={state.width} height={state.height} />
                  </button>
                ))}
              </div>
            </Field>
            {error ? (
              <FailureText message={error} fallback={copy.saveFailed} className="text-destructive-foreground text-sm" />
            ) : null}
          </DialogPanel>
        ) : null}
        <DialogFooter>
          <Button variant="outline" onClick={close}>
            {copy.cancel}
          </Button>
          <Button
            disabled={saving || !draft?.name.trim() || !draft.look.trim()}
            onClick={() => void save()}
            data-testid="save-style-submit"
          >
            {saving ? <Spinner className="size-4" /> : null}
            {copy.save}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  )
}
