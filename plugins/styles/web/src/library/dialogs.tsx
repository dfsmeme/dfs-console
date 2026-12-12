import type { StyleBrief } from '@dfs/contracts'
import { colon, copyOf } from '@dfs/contracts'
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
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { useCopy } from '@dfs/ui/lib/language'
import { useEffect, useState } from 'react'
import { deleteStyle, fetchUses } from '@/lib/api'
import { useHostModal } from '@/lib/host'
import { answerLeave, useLeaveQuestion } from '@/lib/view-state'
import type { ProjectRef, UsesResponse } from '../../../shared/api'
import { dialogsCopy } from '../copy/library/dialogs'
import { ErrorAlert } from './error-alert'

function ProjectList({ projects, testId }: { projects: (ProjectRef & { error?: string })[]; testId: string }) {
  return (
    <ul
      className="m-0 flex max-h-40 list-none flex-col gap-1 overflow-auto p-0 text-left text-sm"
      data-projects={testId}
    >
      {projects.map((project) => (
        <li key={project.id} className="break-keep wrap-break-word">
          <span className="font-medium">{project.name}</span>
          {project.dir ? (
            <span className="text-muted-foreground">{copyOf(dialogsCopy).projectDir(project.dir)}</span>
          ) : null}
          {project.error ? (
            <span className="text-muted-foreground">
              {colon()}
              {project.error}
            </span>
          ) : null}
        </li>
      ))}
    </ul>
  )
}

function Uses({ uses }: { uses: UsesResponse }) {
  const copy = useCopy(dialogsCopy)

  if (!uses.ok) {
    return (
      <AlertDialogDescription className="text-warning-foreground" data-uses="failed">
        {copy.usesFailed}
        {uses.error}
      </AlertDialogDescription>
    )
  }
  return (
    <>
      {uses.used.length ? (
        <>
          <AlertDialogDescription data-uses="used">
            {uses.used.length} {copy.usedBy}
          </AlertDialogDescription>
          <ProjectList projects={uses.used} testId="used" />
        </>
      ) : uses.unknown.length ? null : (
        <AlertDialogDescription data-uses="none">{copy.unused}</AlertDialogDescription>
      )}
      {uses.unknown.length ? (
        <>
          <AlertDialogDescription className="text-warning-foreground" data-uses="unknown">
            {uses.unknown.length} {copy.unknown}
          </AlertDialogDescription>
          <ProjectList projects={uses.unknown} testId="unknown" />
        </>
      ) : null}
    </>
  )
}

export function DeleteDialog({
  item,
  open,
  onOpenChange,
  onDeleted,
}: {
  item: Pick<StyleBrief, 'id' | 'name' | 'version'>
  open: boolean
  onOpenChange: (open: boolean) => void
  onDeleted: () => void
}) {
  const copy = useCopy(dialogsCopy)

  const [uses, setUses] = useState<UsesResponse | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { id } = item
  useEffect(() => {
    if (!open) return
    setUses(null)
    setError(null)
    const controller = new AbortController()
    fetchUses(id, controller.signal)
      .then(setUses)
      .catch((caught: Error) => {
        if (caught.name !== 'AbortError') setUses({ ok: false, error: caught.message })
      })
    return () => controller.abort()
  }, [open, id])
  useHostModal(open, (reason) => {
    if (reason === 'escape' && !busy) onOpenChange(false)
  })
  const remove = () => {
    setBusy(true)
    deleteStyle(id, item.version)
      .then((result) => {
        if (!result.ok) return setError(copy.deleteFailed(result.error))
        onOpenChange(false)
        toastManager.add({ type: 'success', title: copy.deleted, description: item.name })
        onDeleted()
      })
      .catch((caught: Error) => setError(caught.message))
      .finally(() => setBusy(false))
  }
  const clear = uses?.ok && !uses.used.length && !uses.unknown.length
  return (
    <AlertDialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <AlertDialogPopup data-delete-dialog={uses ? 'ready' : 'asking'}>
        <AlertDialogHeader>
          <AlertDialogTitle className="text-lg leading-7">
            {copy.deleteTitle}
            {item.name}
            {copy.deleteTitleEnd}
          </AlertDialogTitle>
          {uses ? (
            <Uses uses={uses} />
          ) : (
            <AlertDialogDescription className="flex items-center gap-2 max-sm:justify-center">
              <Spinner className="size-4" />
              {copy.checking}
            </AlertDialogDescription>
          )}
          <ErrorAlert text={error} />
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogClose render={<Button variant="ghost" />}>{copy.cancel}</AlertDialogClose>
          <Button variant="destructive" loading={busy} disabled={!uses} onClick={remove} data-confirm-delete>
            {!uses || clear ? copy.confirmDelete : copy.deleteAnyway}
          </Button>
        </AlertDialogFooter>
      </AlertDialogPopup>
    </AlertDialog>
  )
}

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
      <AlertDialogPopup data-restore-dialog={target ?? undefined}>
        <AlertDialogHeader>
          <AlertDialogTitle className="text-lg leading-7">{copy.revertTitle(target ?? 0)}</AlertDialogTitle>
          <AlertDialogDescription>{copy.revertBody(target ?? 0, latest + 1)}</AlertDialogDescription>
          <ErrorAlert text={error} />
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogClose render={<Button variant="ghost" />}>{copy.cancel}</AlertDialogClose>
          <Button loading={busy} onClick={() => target !== null && onConfirm(target)} data-confirm-restore>
            {copy.revert}
          </Button>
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
