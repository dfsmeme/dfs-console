import { Folder } from 'lucide-react'
import { type FormEvent, useEffect, useState } from 'react'
import { libraryShellCopy } from '../copy/components/library'
import { useCopy } from '../lib/language'
import { BusyButton } from './busy-button'
import { ErrorText } from './error-text'
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from './ui/alert-dialog'
import { Button } from './ui/button'
import { Checkbox } from './ui/checkbox'
import { Dialog, DialogClose, DialogFooter, DialogHeader, DialogPanel, DialogPopup, DialogTitle } from './ui/dialog'
import { Input } from './ui/input'
import { Label } from './ui/label'

export interface CollectionOption {
  id: string
  name: string
  count: number | null
}

export type Membership = 'all' | 'some' | 'none'

export interface MembershipChange {
  add: string[]
  remove: string[]
  create: string | null
}

export function membershipOf(inside: number, total: number): Membership {
  if (inside === 0) return 'none'
  return inside === total ? 'all' : 'some'
}

export function membershipChange(
  before: ReadonlyMap<string, Membership>,
  now: ReadonlyMap<string, Membership>,
  create: string,
): MembershipChange {
  const moved = (to: Membership) =>
    [...now].filter(([id, state]) => state === to && (before.get(id) ?? 'none') !== to).map(([id]) => id)
  return { add: moved('all'), remove: moved('none'), create: create.trim() || null }
}

type Submit = () => Promise<string | null>

function useSubmit(open: boolean, onDone: () => void) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (open) setError(null)
  }, [open])
  const run = (submit: Submit) => {
    if (busy) return
    setBusy(true)
    setError(null)
    submit()
      .then((problem) => (problem ? setError(problem) : onDone()))
      .catch((caught: Error) => setError(caught.message))
      .finally(() => setBusy(false))
  }
  return { busy, error, run }
}

function Problem({ error }: { error: string | null }) {
  return error ? (
    <p className="m-0 text-destructive-foreground text-sm" role="alert">
      <ErrorText text={error} />
    </p>
  ) : null
}

export function CollectionNameDialog({
  open,
  initial,
  onOpenChange,
  onSubmit,
}: {
  open: boolean
  initial: string | null
  onOpenChange: (open: boolean) => void
  onSubmit: (name: string) => Promise<string | null>
}) {
  const copy = useCopy(libraryShellCopy)
  const [name, setName] = useState(initial ?? '')
  const { busy, error, run } = useSubmit(open, () => onOpenChange(false))
  useEffect(() => {
    if (open) setName(initial ?? '')
  }, [open, initial])
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (name.trim()) run(() => onSubmit(name))
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPopup className="max-w-sm" data-collection-name>
        <form onSubmit={submit} className="contents">
          <DialogHeader>
            <DialogTitle className="text-lg leading-7">
              {initial === null ? copy.newCollection : copy.renameCollection}
            </DialogTitle>
          </DialogHeader>
          <DialogPanel>
            <div className="flex flex-col gap-2">
              <Input
                value={name}
                aria-label={copy.name}
                autoFocus
                onFocus={(event) => event.currentTarget.select()}
                onChange={(event) => setName(event.currentTarget.value)}
              />
              <Problem error={error} />
            </div>
          </DialogPanel>
          <DialogFooter variant="bare">
            <DialogClose render={<Button variant="ghost" type="button" />}>{copy.cancel}</DialogClose>
            <BusyButton type="submit" loading={busy} disabled={!name.trim()}>
              {initial === null ? copy.create : copy.save}
            </BusyButton>
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  )
}

export function CollectionsDialog({
  open,
  title,
  collections,
  membership,
  onOpenChange,
  onSubmit,
}: {
  open: boolean
  title: string
  collections: readonly CollectionOption[]
  membership: ReadonlyMap<string, Membership>
  onOpenChange: (open: boolean) => void
  onSubmit: (change: MembershipChange) => Promise<string | null>
}) {
  const copy = useCopy(libraryShellCopy)
  const [before, setBefore] = useState(membership)
  const [now, setNow] = useState(membership)
  const [created, setCreated] = useState('')
  const [wasOpen, setWasOpen] = useState(false)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) {
      setBefore(membership)
      setNow(membership)
      setCreated('')
    }
  }
  const { busy, error, run } = useSubmit(open, () => onOpenChange(false))
  const change = membershipChange(before, now, created)
  const idle = !change.add.length && !change.remove.length && !change.create
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!idle) run(() => onSubmit(change))
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPopup className="max-w-md" data-collections-dialog>
        <form onSubmit={submit} className="contents">
          <DialogHeader>
            <DialogTitle className="pe-8 text-lg leading-7 wrap-anywhere">{title}</DialogTitle>
          </DialogHeader>
          <DialogPanel>
            <div className="flex flex-col gap-3">
              {collections.length ? (
                <ul className="m-0 flex list-none flex-col p-0">
                  {collections.map((collection) => {
                    const state = now.get(collection.id) ?? 'none'
                    return (
                      <li key={collection.id}>
                        <Label className="flex h-10 cursor-pointer gap-2.5 rounded-lg px-2 font-normal hover:bg-accent/60 max-sm:h-11">
                          <Checkbox
                            checked={state === 'all'}
                            indeterminate={state === 'some'}
                            onCheckedChange={(checked) =>
                              setNow(new Map(now).set(collection.id, checked ? 'all' : 'none'))
                            }
                            data-collection-choice={collection.id}
                          />
                          <Folder className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                          <span className="min-w-0 flex-1 truncate" title={collection.name}>
                            {collection.name}
                          </span>
                          {collection.count === null ? null : (
                            <span className="shrink-0 text-muted-foreground text-xs tabular-nums">
                              {collection.count}
                            </span>
                          )}
                        </Label>
                      </li>
                    )
                  })}
                </ul>
              ) : null}
              <Input
                value={created}
                placeholder={copy.orNew}
                aria-label={copy.orNew}
                onChange={(event) => setCreated(event.currentTarget.value)}
                data-collection-new
              />
              <Problem error={error} />
            </div>
          </DialogPanel>
          <DialogFooter variant="bare">
            <DialogClose render={<Button variant="ghost" type="button" />}>{copy.cancel}</DialogClose>
            <BusyButton type="submit" loading={busy} disabled={idle} data-collections-save>
              {copy.save}
            </BusyButton>
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  )
}

export function DeleteCollectionDialog({
  open,
  name,
  note,
  onOpenChange,
  onConfirm,
}: {
  open: boolean
  name: string
  note: string
  onOpenChange: (open: boolean) => void
  onConfirm: () => Promise<string | null>
}) {
  const copy = useCopy(libraryShellCopy)
  const { busy, error, run } = useSubmit(open, () => onOpenChange(false))
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogPopup data-delete-collection>
        <AlertDialogHeader>
          <AlertDialogTitle className="text-lg leading-7 wrap-anywhere">{copy.deleteCollection(name)}</AlertDialogTitle>
          <AlertDialogDescription>{note}</AlertDialogDescription>
          <Problem error={error} />
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogClose render={<Button variant="ghost" />}>{copy.cancel}</AlertDialogClose>
          <BusyButton
            variant="destructive"
            loading={busy}
            onClick={() => run(onConfirm)}
            data-confirm-delete-collection
          >
            {copy.confirmDelete}
          </BusyButton>
        </AlertDialogFooter>
      </AlertDialogPopup>
    </AlertDialog>
  )
}
