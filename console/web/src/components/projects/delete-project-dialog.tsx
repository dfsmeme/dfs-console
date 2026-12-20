import { ErrorText } from '@dfs/ui/components/error-text'
import { Alert, AlertDescription } from '@dfs/ui/components/ui/alert'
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
import { Input } from '@dfs/ui/components/ui/input'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { CircleAlert, Copy, RotateCw, Trash2, TriangleAlert } from 'lucide-react'
import { type FormEvent, useEffect, useId, useState } from 'react'
import { copyWithToast } from '@/components/item-menu'
import {
  closeDeleteProject,
  deleteBlocker,
  deleteRows,
  markDeletedHere,
  useDeleteProjectTarget,
} from '@/lib/project-delete'
import { deleteProject, projectDeletePreview, retryDeleteProject, useCachedProjectList } from '@/lib/projects'
import { formatBytes } from '@/lib/storage'
import { forgetProject } from '@/lib/threads'
import type { DeleteFailure, ProjectDeletePreview } from '../../../../shared/api'
import { tildePath } from '../../../../shared/home-path'
import { projectLabel } from '../../../../shared/project-title'
import { deleteProjectDialogCopy } from '../../copy/components/projects/delete-project-dialog'
import { useCopy } from '../../lib/language'

type Loaded = { kind: 'loading' } | { kind: 'failed'; error: string } | { kind: 'ready'; preview: ProjectDeletePreview }

function keyed<T>(values: readonly T[], keyOf: (value: T) => string): [string, T][] {
  const seen = new Map<string, number>()
  return values.map((value) => {
    const base = keyOf(value)
    const count = (seen.get(base) ?? 0) + 1
    seen.set(base, count)
    return [`${base}#${count}`, value]
  })
}

function ShowItems({ items, children }: { items: readonly string[]; children: React.ReactNode }) {
  const copy = useCopy(deleteProjectDialogCopy)

  const [open, setOpen] = useState(false)
  return (
    <>
      <span className="flex min-w-0 items-center justify-between gap-2">
        <span className="wrap-anywhere min-w-0">{children}</span>
        {items.length ? (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="shrink-0 text-muted-foreground"
            aria-expanded={open}
            onClick={() => setOpen((value) => !value)}
            data-delete-items-toggle
          >
            {open ? copy.collapse : copy.details}
          </Button>
        ) : null}
      </span>
      {open ? (
        <ul className="mt-1 max-h-32 list-none overflow-y-auto rounded-md bg-muted/72 px-2.5 py-1.5 text-muted-foreground text-xs leading-5">
          {keyed(items, (item) => item).map(([key, item]) => (
            <li key={key} className="wrap-anywhere">
              {item}
            </li>
          ))}
        </ul>
      ) : null}
    </>
  )
}

function PreviewBody({ preview }: { preview: ProjectDeletePreview }) {
  const copy = useCopy(deleteProjectDialogCopy)

  const { deletes, keeps } = deleteRows(preview, formatBytes)
  return (
    <div className="grid gap-3 text-sm">
      {deletes.length ? (
        <ul className="grid list-disc gap-1 pl-5 marker:text-muted-foreground" data-delete-rows>
          {deletes.map((row) => (
            <li key={row.key} className="min-w-0 text-foreground">
              <ShowItems items={row.items}>{row.text}</ShowItems>
            </li>
          ))}
        </ul>
      ) : null}
      {keeps.length ? (
        <ul className="grid list-none gap-1 text-muted-foreground" data-delete-keeps>
          {keeps.map((row) => (
            <li key={row.key} className="min-w-0">
              <ShowItems items={row.items}>
                {copy.kept}
                {row.text}
              </ShowItems>
            </li>
          ))}
        </ul>
      ) : null}
      {preview.busy.length ? (
        <Alert variant="warning" data-delete-busy>
          <TriangleAlert />
          <AlertDescription>
            {copy.stopFirst}
            {preview.busy.map((thread) => copy.quoted(thread.title)).join('')}
          </AlertDescription>
        </Alert>
      ) : null}
      {preview.blocked ? (
        <Alert variant="warning" data-delete-blocked>
          <TriangleAlert />
          <AlertDescription>{preview.blocked}</AlertDescription>
        </Alert>
      ) : null}
    </div>
  )
}

function FailureList({ failures, home }: { failures: readonly DeleteFailure[]; home: string | null }) {
  const copy = useCopy(deleteProjectDialogCopy)

  return (
    <ul className="grid list-disc gap-2 pl-5 text-sm marker:text-muted-foreground" data-delete-failures>
      {keyed(failures, (failure) => `${failure.text}\n${failure.path ?? ''}`).map(([key, failure]) => (
        <li key={key} className="min-w-0">
          <span className="wrap-anywhere text-foreground">{failure.text}</span>
          {failure.path ? (
            <span className="flex min-w-0 items-center gap-1">
              <span className="wrap-anywhere select-text font-mono text-muted-foreground text-xs">
                {tildePath(failure.path, home)}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={copy.copyPath}
                title={copy.copyPath}
                onClick={() => copyWithToast(failure.path ?? '', copy.path)}
              >
                <Copy />
              </Button>
            </span>
          ) : null}
        </li>
      ))}
    </ul>
  )
}

export function DeleteProjectDialog() {
  const copy = useCopy(deleteProjectDialogCopy)

  const target = useDeleteProjectTarget()
  const list = useCachedProjectList()
  const home = list?.home ?? null
  const [loaded, setLoaded] = useState<Loaded>({ kind: 'loading' })
  const [input, setInput] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [failures, setFailures] = useState<{ id: string; label: string; items: DeleteFailure[] } | null>(null)
  const inputId = useId()

  useEffect(() => {
    if (!target) return
    let current = true
    setLoaded({ kind: 'loading' })
    setInput('')
    setError(null)
    setFailures(null)
    projectDeletePreview(target)
      .then((result) => {
        if (!current) return
        setLoaded(result.ok ? { kind: 'ready', preview: result.preview } : { kind: 'failed', error: result.error })
      })
      .catch((e: Error) => {
        if (current) setLoaded({ kind: 'failed', error: e.message })
      })
    return () => {
      current = false
    }
  }, [target])

  const preview = loaded.kind === 'ready' ? loaded.preview : null
  const label = preview ? projectLabel(preview.project) : null
  const blocker = preview ? deleteBlocker(preview, input) : copy.checking
  const open = target !== null

  const finished = (id: string, name: string, left: DeleteFailure[]) => {
    if (left.length) {
      setFailures({ id, label: name, items: left })
      return
    }
    toastManager.add({ title: copy.deleted(name), type: 'success' })
    closeDeleteProject()
  }

  const run = async (event?: FormEvent) => {
    event?.preventDefault()
    if (!preview || blocker || pending || !label) return
    setPending(true)
    setError(null)
    const undoMark = markDeletedHere(preview.project.id)
    try {
      const result = await deleteProject(preview.project.id, input)
      if (!result.ok) {
        undoMark()
        setError(result.error)
        if (result.busy.length) setLoaded({ kind: 'ready', preview: { ...preview, busy: result.busy } })
        return
      }
      forgetProject(preview.project.id)
      finished(preview.project.id, label, result.failures)
    } catch (e) {
      undoMark()
      setError((e as Error).message)
    } finally {
      setPending(false)
    }
  }

  const retry = async () => {
    if (!failures || pending) return
    setPending(true)
    setError(null)
    try {
      const result = await retryDeleteProject(failures.id)
      if (!result.ok) setError(result.error)
      else finished(failures.id, failures.label, result.failures)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setPending(false)
    }
  }

  const errorLine = error ? (
    <p className="flex items-start gap-1.5 text-destructive-foreground text-sm" data-delete-error>
      <CircleAlert className="mt-0.5 size-4 shrink-0" />
      <ErrorText text={error} />
    </p>
  ) : null

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !pending) closeDeleteProject()
      }}
    >
      <AlertDialogPopup className="sm:max-w-md" data-project-delete={failures ? 'failures' : loaded.kind}>
        {failures ? (
          <>
            <AlertDialogHeader>
              <AlertDialogTitle className="text-lg leading-7">
                {copy.deletedPrefix}
                {failures.label}
                {copy.quoteEnd}
              </AlertDialogTitle>
              <AlertDialogDescription>{copy.failedItems}</AlertDialogDescription>
            </AlertDialogHeader>
            <div className="grid min-h-0 gap-3 overflow-y-auto px-6 pb-6">
              <FailureList failures={failures.items} home={home} />
              {errorLine}
            </div>
            <AlertDialogFooter>
              <AlertDialogClose render={<Button variant="ghost" disabled={pending} />}>{copy.ok}</AlertDialogClose>
              <Button type="button" variant="outline" disabled={pending} onClick={() => void retry()} data-delete-retry>
                {pending ? <Spinner aria-hidden="true" /> : <RotateCw aria-hidden="true" />}
                {pending ? copy.retrying : copy.retry}
              </Button>
            </AlertDialogFooter>
          </>
        ) : (
          <form className="contents" onSubmit={(event) => void run(event)}>
            <AlertDialogHeader>
              <AlertDialogTitle className="text-lg leading-7">
                {copy.deletePrefix}
                {label ?? copy.thisProject}
                {copy.deleteSuffix}
              </AlertDialogTitle>
              <AlertDialogDescription>{copy.permanent}</AlertDialogDescription>
            </AlertDialogHeader>
            <div className="grid min-h-0 gap-4 overflow-y-auto px-6 pb-6">
              {loaded.kind === 'loading' ? (
                <p className="flex items-center gap-2 text-muted-foreground text-sm" data-delete-loading>
                  <Spinner />
                  {copy.checkingDots}
                </p>
              ) : loaded.kind === 'failed' ? (
                <p className="text-destructive-foreground text-sm">
                  <ErrorText text={loaded.error} />
                </p>
              ) : (
                <PreviewBody preview={loaded.preview} />
              )}
              {preview && label ? (
                <div className="grid gap-1.5">
                  <label htmlFor={inputId} className="text-muted-foreground text-sm">
                    {copy.typePrefix}
                    <span className="select-text text-foreground">{label}</span>
                    {copy.typeSuffix}
                  </label>
                  <Input
                    id={inputId}
                    value={input}
                    autoComplete="off"
                    spellCheck={false}
                    disabled={pending}
                    placeholder={label}
                    onChange={(event) => setInput(event.target.value)}
                    data-delete-confirm-input
                  />
                </div>
              ) : null}
              {errorLine}
            </div>
            <AlertDialogFooter>
              <AlertDialogClose render={<Button variant="ghost" disabled={pending} />}>{copy.cancel}</AlertDialogClose>
              <Button
                type="submit"
                variant="destructive"
                disabled={blocker !== null || pending}
                title={blocker ?? undefined}
                data-delete-project-run
              >
                {pending ? <Spinner aria-hidden="true" /> : <Trash2 aria-hidden="true" />}
                {pending ? copy.deleting : copy.delete}
              </Button>
            </AlertDialogFooter>
          </form>
        )}
      </AlertDialogPopup>
    </AlertDialog>
  )
}
