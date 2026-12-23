import { BusyButton } from '@dfs/ui/components/busy-button'
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from '@dfs/ui/components/ui/alert-dialog'
import { Button } from '@dfs/ui/components/ui/button'
import { parkedFocus } from '@dfs/ui/lib/keep-focus'
import { useCopy } from '@dfs/ui/lib/language'
import { useHostModal } from '@/lib/host'
import { answerLeave, useLeaveQuestion } from '@/lib/view-state'
import { dialogsCopy } from '../copy/library/dialogs'
import { ErrorAlert } from './error-alert'

export function RestoreDialog({
  target,
  latest,
  busy,
  error,
  onOpenChange,
  onConfirm,
}: {
  target: number | null
  latest: number
  busy: boolean
  error: string | null
  onOpenChange: (open: boolean) => void
  onConfirm: (version: number) => void
}) {
  const copy = useCopy(dialogsCopy)

  const open = target !== null
  useHostModal(open, (reason) => {
    if (reason === 'escape' && !busy) onOpenChange(false)
  })
  return (
    <AlertDialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <AlertDialogPopup finalFocus={parkedFocus} data-restore-dialog={target ?? undefined}>
        <AlertDialogHeader>
          <AlertDialogTitle className="text-lg leading-7">{copy.revertTitle(target ?? 0)}</AlertDialogTitle>
          <AlertDialogDescription>{copy.revertBody(target ?? 0, latest + 1)}</AlertDialogDescription>
          <ErrorAlert text={error} />
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogClose render={<Button variant="ghost" />}>{copy.cancel}</AlertDialogClose>
          <BusyButton loading={busy} onClick={() => target !== null && onConfirm(target)} data-confirm-restore>
            {copy.revert}
          </BusyButton>
        </AlertDialogFooter>
      </AlertDialogPopup>
    </AlertDialog>
  )
}

export function LeaveDialog() {
  const copy = useCopy(dialogsCopy)

  const asking = useLeaveQuestion()
  useHostModal(asking, () => answerLeave(false))
  return (
    <AlertDialog open={asking} onOpenChange={(next) => !next && answerLeave(false)}>
      <AlertDialogPopup data-leave-dialog>
        <AlertDialogHeader>
          <AlertDialogTitle className="text-lg leading-7">{copy.unsavedTitle}</AlertDialogTitle>
          <AlertDialogDescription>{copy.unsavedBody}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <Button variant="ghost" onClick={() => answerLeave(false)}>
            {copy.back}
          </Button>
          <Button variant="destructive" onClick={() => answerLeave(true)}>
            {copy.discardChanges}
          </Button>
        </AlertDialogFooter>
      </AlertDialogPopup>
    </AlertDialog>
  )
}
