import { copyOf } from '@dfs/contracts'
import { BusyButton } from '@dfs/ui/components/busy-button'
import { ErrorText } from '@dfs/ui/components/error-text'
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from '@dfs/ui/components/ui/alert-dialog'
import { Button } from '@dfs/ui/components/ui/button'
import { ScrollArea } from '@dfs/ui/components/ui/scroll-area'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { useCopy } from '@dfs/ui/lib/language'
import { TriangleAlert } from 'lucide-react'
import { type ReactNode, useEffect, useState } from 'react'
import { deleteItems, fetchUses } from '@/lib/api'
import { useHostModal } from '@/lib/host'
import type { DeleteItemsResponse, UsesResponse, UsingProject } from '../../../shared/api'
import { deleteItemsCopy } from '../copy/library/delete-items'
import { usesCopy } from '../copy/library/uses'
import { type Deletable, deletePlan } from './shelf'
import { projectLabel, unansweredText, unreachedUses } from './use-uses'
import { UsesLoading } from './uses-list'

const NOT_ASKED: UsesResponse = { used: {}, unanswered: [], projectNamesKnown: true }

function Lines({ lines }: { lines: readonly { id: string; name: string; note: ReactNode }[] }) {
  return (
    <ul className="m-0 flex list-none flex-col gap-1 p-0">
      {lines.map(({ id, name, note }) => (
        <li key={id} className="flex min-w-0 flex-wrap gap-x-2" data-delete-line={id}>
          <span className="max-w-full truncate" title={name}>
            {name}
          </span>
          <span className="min-w-0 max-w-full text-muted-foreground wrap-anywhere">{note}</span>
        </li>
      ))}
    </ul>
  )
}

function Plan({ items, uses }: { items: readonly Deletable[]; uses: UsesResponse }) {
  const copy = useCopy(deleteItemsCopy)
  const names = useCopy(usesCopy)
  const { free, used, unanswered } = deletePlan(items, uses)
  const unchecked = unansweredText(unanswered)
  const one = items.length === 1
  const nameOf = (project: UsingProject) => names.withRole(projectLabel(project, uses.projectNamesKnown), project.role)
  return (
    <>
      {used.length ? (
        <section className="flex flex-col gap-1.5" data-uses="used">
          <span>{one ? copy.usedOne : copy.used(used.length)}</span>
          <Lines
            lines={
              one
                ? (used[0]?.projects ?? []).map((project) => ({ id: project.id, name: nameOf(project), note: null }))
                : used.map(({ item, projects }) => ({
                    id: item.id,
                    name: item.name,
                    note: copy.join(projects.map(nameOf)),
                  }))
            }
          />
        </section>
      ) : null}
      {free.length && free.some(({ type }) => type === 'style') ? (
        <span data-uses="none">
          {one
            ? unchecked
              ? copy.unusedSoFar
              : copy.unused
            : (unchecked ? copy.freeSoFar : copy.free)(free.filter(({ type }) => type === 'style').length)}
        </span>
      ) : null}
      {unchecked ? (
        <span className="flex items-start gap-1.5 text-warning-foreground" data-uses="unanswered">
          <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          {unchecked}
        </span>
      ) : null}
    </>
  )
}

export function DeleteItemsDialog({
  items,
  open,
  onOpenChange,
  onDeleted,
}: {
  items: readonly Deletable[]
  open: boolean
  onOpenChange: (open: boolean) => void
  onDeleted: (ids: readonly string[]) => void
}) {
  const copy = useCopy(deleteItemsCopy)
  const [uses, setUses] = useState<UsesResponse | null>(null)
  const [result, setResult] = useState<DeleteItemsResponse | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const asks = items.some(({ type }) => type === 'style')
  useEffect(() => {
    if (!open) return
    setResult(null)
    setError(null)
    setUses(asks ? null : NOT_ASKED)
    if (!asks) return
    const controller = new AbortController()
    fetchUses(controller.signal)
      .catch(unreachedUses)
      .then((next) => {
        if (!controller.signal.aborted) setUses(next)
      })
    return () => controller.abort()
  }, [open, asks])
  useHostModal(open, (reason) => {
    if (reason === 'escape' && !busy) onOpenChange(false)
  })
  const remove = () => {
    setBusy(true)
    setError(null)
    deleteItems(items.map(({ id, version }) => ({ id, version })))
      .then((answer) => {
        if (answer.deleted.length) onDeleted(answer.deleted)
        if (answer.kept.length) return setResult(answer)
        onOpenChange(false)
        toastManager.add({ type: 'success', title: copyOf(deleteItemsCopy).deleted(answer.deleted.length) })
      })
      .catch((caught: Error) => setError(caught.message))
      .finally(() => setBusy(false))
  }
  const [only] = items
  const one = items.length === 1 && only
  const risky = uses && deletePlan(items, uses)
  const anyway = one && risky && (risky.used.length > 0 || risky.unanswered.length > 0)
  return (
    <AlertDialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <AlertDialogPopup data-delete-items={result ? 'result' : uses ? 'ready' : 'asking'}>
        <AlertDialogHeader>
          <AlertDialogTitle className="text-lg leading-7 wrap-anywhere">
            {result
              ? copy.partly(result.deleted.length, result.kept.length)
              : one
                ? copy.one(one.name)
                : copy.title(items.length)}
          </AlertDialogTitle>
          <ScrollArea className="max-h-[min(50vh,24rem)]" overscrollContain>
            <div className="flex min-w-0 flex-col gap-3 text-start text-sm">
              {result ? (
                <Lines
                  lines={result.kept.map(({ id, name, error: why }) => ({ id, name, note: <ErrorText text={why} /> }))}
                />
              ) : uses ? (
                <Plan items={items} uses={uses} />
              ) : (
                <UsesLoading />
              )}
              {error ? (
                <p className="m-0 text-destructive-foreground" role="alert">
                  <ErrorText text={error} />
                </p>
              ) : null}
            </div>
          </ScrollArea>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogClose
            key={result ? 'close' : 'cancel'}
            autoFocus={result !== null}
            render={<Button variant="ghost" />}
            disabled={busy}
          >
            {result ? copy.close : copy.cancel}
          </AlertDialogClose>
          {result ? null : (
            <BusyButton variant="destructive" loading={busy} disabled={!uses} onClick={remove} data-confirm-delete>
              {anyway ? copy.anyway : one ? copy.confirmOne : copy.confirm(items.length)}
            </BusyButton>
          )}
        </AlertDialogFooter>
      </AlertDialogPopup>
    </AlertDialog>
  )
}
