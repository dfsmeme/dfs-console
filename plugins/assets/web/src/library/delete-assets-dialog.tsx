import { copyOf } from '@dfs/contracts'
import { BusyButton } from '@dfs/ui/components/busy-button'
import { ErrorText } from '@dfs/ui/components/error-text'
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
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '@dfs/ui/components/ui/collapsible'
import { ScrollArea } from '@dfs/ui/components/ui/scroll-area'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { useCopy } from '@dfs/ui/lib/language'
import { ChevronRight, TriangleAlert } from 'lucide-react'
import { type ReactNode, useEffect, useState } from 'react'
import { deleteAssets, fetchDeletePlan } from '@/lib/api'
import { useHostModal } from '@/lib/host'
import type { AssetsDeleteResponse, DeletePlan } from '../../../shared/api'
import { usingProjectText } from '../../../shared/project-text'
import { deleteAssetsCopy } from '../copy/library/delete-assets'
import { sourcesCopy } from '../copy/library/sources'
import { UsesLoading } from './asset-uses'
import { deletable, doomedRenders, usedAssets } from './delete-plan'
import { groupSummary, USES_SHOWN_LIMIT, unansweredText } from './use-groups'

interface Line {
  id: string
  name: string
  note: ReactNode
}

function Lines({ lines }: { lines: readonly Line[] }) {
  return (
    <ul className="m-0 flex list-none flex-col gap-1 p-0">
      {lines.map((line) => (
        <li key={line.id} className="flex min-w-0 flex-wrap gap-x-2" data-delete-line={line.id}>
          <span className="max-w-full truncate" title={line.name}>
            {line.name}
          </span>
          <span className="min-w-0 max-w-full text-muted-foreground">{line.note}</span>
        </li>
      ))}
    </ul>
  )
}

function Part({ title, lines, testId }: { title: string; lines: readonly Line[]; testId: string }) {
  const heading = <span className="min-w-0 font-medium">{title}</span>
  if (lines.length <= USES_SHOWN_LIMIT)
    return (
      <section className="flex flex-col gap-1" data-delete-part={testId}>
        {heading}
        {lines.length ? <Lines lines={lines} /> : null}
      </section>
    )
  return (
    <Collapsible data-delete-part={testId}>
      <CollapsibleTrigger className="group flex w-full min-w-0 cursor-pointer items-center gap-1.5 rounded-sm text-start outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11">
        {heading}
        <ChevronRight
          className="size-3.5 shrink-0 text-muted-foreground transition-transform group-data-[panel-open]:rotate-90"
          aria-hidden="true"
        />
      </CollapsibleTrigger>
      <CollapsiblePanel>
        <div className="pt-1">
          <Lines lines={lines} />
        </div>
      </CollapsiblePanel>
    </Collapsible>
  )
}

function Warning({ children, testId }: { children: ReactNode; testId: string }) {
  return (
    <span className="flex items-start gap-1.5 text-warning-foreground" data-delete-part={testId}>
      <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
      {children}
    </span>
  )
}

function Locked({ plan }: { plan: DeletePlan }) {
  const copy = useCopy(deleteAssetsCopy)
  if (!plan.locked.length) return null
  return (
    <Part
      title={copy.locked(plan.locked.length)}
      testId="locked"
      lines={plan.locked.map(({ id, name, usedBy }) => ({
        id,
        name,
        note: copy.join([
          ...new Set(usedBy.map((use) => usingProjectText(use.projectName, plan.used.projectNamesKnown))),
        ]),
      }))}
    />
  )
}

function Plan({ plan }: { plan: DeletePlan }) {
  const copy = useCopy(deleteAssetsCopy)
  const words = useCopy(sourcesCopy)
  const used = usedAssets(plan)
  const known = plan.used.projectNamesKnown
  const renders = doomedRenders(plan)
  const unanswered = unansweredText(plan.used.unanswered)
  return (
    <>
      {plan.free.length ? (
        <Part title={(unanswered ? copy.freeSoFar : copy.free)(plan.free.length)} lines={[]} testId="free" />
      ) : null}
      {renders ? <Warning testId="renders">{copy.renders(renders)}</Warning> : null}
      {used.length ? (
        <Part
          title={copy.used(used.length)}
          testId="used"
          lines={used.map(({ id, name, groups }) => ({
            id,
            name,
            note: copy.join(
              groups.map((group) => copy.usedIn(usingProjectText(group.projectName, known), groupSummary(group))),
            ),
          }))}
        />
      ) : null}
      <Locked plan={plan} />
      {plan.offline?.length ? <Warning testId="offline">{words.offlineFiles(plan.offline.length)}</Warning> : null}
      {plan.tracked?.length ? <Warning testId="tracked">{words.tracked(plan.tracked.length)}</Warning> : null}
      {unanswered ? <Warning testId="unanswered">{unanswered}</Warning> : null}
    </>
  )
}

export function DeleteAssetsDialog({
  ids,
  open,
  onOpenChange,
  onDeleted,
}: {
  ids: readonly string[]
  open: boolean
  onOpenChange: (open: boolean) => void
  onDeleted: (ids: readonly string[]) => void
}) {
  const copy = useCopy(deleteAssetsCopy)
  const [plan, setPlan] = useState<DeletePlan | null>(null)
  const [result, setResult] = useState<AssetsDeleteResponse | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useHostModal(open, (reason) => {
    if (reason === 'escape' && !busy) onOpenChange(false)
  })
  useEffect(() => {
    if (!open) return
    let current = true
    setPlan(null)
    setResult(null)
    setError(null)
    fetchDeletePlan(ids)
      .then((next) => current && setPlan(next))
      .catch((caught: Error) => current && setError(caught.message))
    return () => {
      current = false
    }
  }, [open, ids])
  const gone = plan ? deletable(plan) : []
  const remove = () => {
    setBusy(true)
    setError(null)
    deleteAssets(gone)
      .then((answer) => {
        onDeleted(answer.deleted)
        if (answer.kept.length) return setResult(answer)
        onOpenChange(false)
        const words = copyOf(deleteAssetsCopy)
        const left = plan?.locked.length ?? 0
        toastManager.add({
          type: 'success',
          title: words.deleted(answer.deleted.length),
          ...(left ? { description: words.left(left) } : {}),
        })
      })
      .catch((caught: Error) => setError(caught.message))
      .finally(() => setBusy(false))
  }
  const stuck = plan !== null && gone.length === 0
  const title = result
    ? copy.partly(result.deleted.length, result.kept.length + (plan?.locked.length ?? 0))
    : stuck
      ? copy.allLocked
      : copy.title(plan ? gone.length : ids.length)
  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!busy) onOpenChange(next)
      }}
    >
      <AlertDialogPopup data-delete-assets={result ? 'result' : plan ? 'plan' : 'loading'}>
        <AlertDialogHeader>
          <AlertDialogTitle className="text-lg leading-7">{title}</AlertDialogTitle>
          {result || stuck ? null : <AlertDialogDescription>{copy.cantUndo}</AlertDialogDescription>}
          <ScrollArea className="max-h-[min(50vh,24rem)]" overscrollContain>
            <div className="flex min-w-0 flex-col gap-3 text-start text-sm">
              {result ? (
                <>
                  <Lines
                    lines={result.kept.map(({ id, name, error: note }) => ({
                      id,
                      name,
                      note: <ErrorText text={note} />,
                    }))}
                  />
                  {plan ? <Locked plan={plan} /> : null}
                </>
              ) : plan ? (
                <Plan plan={plan} />
              ) : error ? null : (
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
          <AlertDialogClose render={<Button variant="ghost" />} disabled={busy}>
            {result || stuck ? copy.close : copy.cancel}
          </AlertDialogClose>
          {result || stuck ? null : (
            <BusyButton
              variant="destructive"
              loading={busy}
              disabled={!plan}
              onClick={remove}
              data-confirm-delete-assets
            >
              {copy.confirm(plan ? gone.length : ids.length)}
            </BusyButton>
          )}
        </AlertDialogFooter>
      </AlertDialogPopup>
    </AlertDialog>
  )
}
