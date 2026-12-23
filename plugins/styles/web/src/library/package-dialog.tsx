import { BusyButton } from '@dfs/ui/components/busy-button'
import { Button } from '@dfs/ui/components/ui/button'
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from '@dfs/ui/components/ui/dialog'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { useCopy } from '@dfs/ui/lib/language'
import { useState } from 'react'
import { importNewVersion, importNewVersionFolder } from '@/lib/api'
import { useHostModal } from '@/lib/host'
import type { DraftDetail, PackageResult, Skipped, StyleDetail } from '../../../shared/api'
import { packageDialogCopy } from '../copy/library/package-dialog'
import { startCuration } from './curating'
import { ErrorAlert } from './error-alert'
import { packageProblem, SendingProgress, SkippedList, SourceField, type SourceKind } from './import-dialog'

type Phase =
  | { kind: 'idle' }
  | { kind: 'sending'; share: number }
  | { kind: 'handing' }
  | { kind: 'handed'; draft: DraftDetail; skipped: Skipped[] }

export function PackageDialog({
  style,
  open,
  onOpenChange,
  onStarted,
}: {
  style: StyleDetail
  open: boolean
  onOpenChange: (open: boolean) => void
  onStarted: () => void
}) {
  const copy = useCopy(packageDialogCopy)

  const [kind, setKind] = useState<SourceKind>('zip')
  const [file, setFile] = useState<File | null>(null)
  const [path, setPath] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' })
  const sending = phase.kind === 'sending' || phase.kind === 'handing'

  const reset = () => {
    setKind('zip')
    setFile(null)
    setPath('')
    setError(null)
    setPhase({ kind: 'idle' })
  }
  const close = () => {
    if (sending) return
    onOpenChange(false)
    reset()
  }
  useHostModal(open, (reason) => {
    if (reason === 'escape') close()
  })

  const pick = (next: File) => {
    const problem = packageProblem(next)
    setError(problem)
    if (!problem) setFile(next)
  }

  const failed = (caught: Error) => {
    setPhase({ kind: 'idle' })
    setError(copy.importFailed(caught.message))
  }

  const received = (result: PackageResult) => {
    if (!result.ok) {
      setPhase({ kind: 'idle' })
      return setError(copy.importFailedWhy(result.error))
    }
    setPhase({ kind: 'handing' })
    const skipped = result.skipped
    startCuration(result.draft)
      .then((draft) => {
        onStarted()
        toastManager.add({
          type: 'success',
          title: copy.handed,
          description: draft.thread?.title ?? draft.name,
        })
        if (!skipped.length) {
          onOpenChange(false)
          return reset()
        }
        setPhase({ kind: 'handed', draft, skipped })
      })
      .catch(failed)
  }

  const send = () => {
    setError(null)
    if (kind === 'folder') {
      setPhase({ kind: 'sending', share: 1 })
      importNewVersionFolder(style.id, path.trim()).then(received).catch(failed)
      return
    }
    if (!file) return
    setPhase({ kind: 'sending', share: 0 })
    importNewVersion(style.id, file, (share) => setPhase({ kind: 'sending', share }))
      .then(received)
      .catch(failed)
  }

  const handed = phase.kind === 'handed' ? phase : null
  const ready = kind === 'zip' ? file !== null : path.trim() !== ''
  return (
    <Dialog open={open} onOpenChange={(next) => (next ? onOpenChange(true) : close())}>
      <DialogPopup showCloseButton={false} className="sm:max-w-xl" data-package-dialog={phase.kind}>
        <DialogHeader>
          <DialogTitle>{handed ? copy.handedTitle : copy.title}</DialogTitle>
          {handed ? (
            <DialogDescription data-skipped-title>{copy.skipped(handed.skipped.length)}</DialogDescription>
          ) : null}
        </DialogHeader>
        <DialogPanel className="flex flex-col gap-4">
          {handed ? (
            <SkippedList skipped={handed.skipped} />
          ) : (
            <>
              <SourceField
                kind={kind}
                file={file}
                path={path}
                busy={sending}
                onKind={(next) => {
                  setKind(next)
                  setError(null)
                }}
                onPick={pick}
                onPath={(next) => {
                  setPath(next)
                  setError(null)
                }}
              />
              {phase.kind === 'sending' || phase.kind === 'handing' ? <SendingProgress phase={phase} /> : null}
              <ErrorAlert text={error} />
            </>
          )}
        </DialogPanel>
        <DialogFooter>
          {handed ? (
            <Button autoFocus onClick={close} data-package-done>
              {copy.done}
            </Button>
          ) : (
            <>
              <Button variant="ghost" disabled={sending} onClick={close}>
                {copy.cancel}
              </Button>
              <BusyButton loading={sending} disabled={!ready} onClick={send} data-confirm-package>
                {copy.import}
              </BusyButton>
            </>
          )}
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  )
}
