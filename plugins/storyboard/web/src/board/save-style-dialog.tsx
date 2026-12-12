import { STYLE_NAME_LIMIT, STYLE_SECTION_LIMIT } from '@dfs/contracts'
import { FailureText } from '@dfs/ui/components/failure-detail'
import { Field } from '@dfs/ui/components/side'
import { Button } from '@dfs/ui/components/ui/button'
import { Dialog, DialogFooter, DialogHeader, DialogPanel, DialogPopup, DialogTitle } from '@dfs/ui/components/ui/dialog'
import { Input } from '@dfs/ui/components/ui/input'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { Textarea } from '@dfs/ui/components/ui/textarea'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { useHostModal } from '@dfs/ui/lib/host'
import { useCopy } from '@dfs/ui/lib/language'
import { useState } from 'react'
import { postStyle } from '@/lib/api'
import { saveStyleCopy } from '../copy/board/save-style-dialog'

export interface StyleDraft {
  name: string
  look: string
}

export function SaveStyleDialog({
  draft,
  onDraft,
  onSaved,
}: {
  draft: StyleDraft | null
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
  const save = async () => {
    if (!draft) return
    setSaving(true)
    setError(null)
    try {
      const answer = await postStyle(draft.name.trim(), draft.look.trim())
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
