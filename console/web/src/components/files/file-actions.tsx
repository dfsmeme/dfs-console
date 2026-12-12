import { fileNameProblem } from '@dfs/contracts'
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
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from '@dfs/ui/components/ui/dialog'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { formatBytes } from '@dfs/ui/lib/byte-size'
import { TriangleAlert } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { formatDate, formatRelative } from '@/lib/format'
import {
  deleteFiles,
  emptyTrash,
  fetchTrash,
  fileRefs,
  purgeTrash,
  renameFile,
  restoreTrash,
} from '@/lib/project-files/api'
import { fileChangeLines, noteFilesChange, referFiles, renameHandoff } from '@/lib/project-files/chat'
import { announceFileRenamed } from '@/lib/project-files/renames'
import { useThreads } from '@/lib/threads'
import { composeInView } from '@/lib/view-bridge'
import { type RefsResponse, TRASH_UNDO_MS, type TrashBatch } from '../../../../shared/project-files'
import { fileActionsCopy } from '../../copy/components/files/file-actions'
import { useCopy } from '../../lib/language'

const REFS_SHOWN = 8
const NAMES_SHOWN = 6

type Pending =
  | { kind: 'rename'; path: string; name: string; refs: RefsResponse }
  | { kind: 'delete'; paths: string[]; refs: RefsResponse }
  | { kind: 'cross-device'; paths: string[] }

function baseName(path: string) {
  return path.slice(path.lastIndexOf('/') + 1)
}

function parentOf(path: string) {
  const index = path.lastIndexOf('/')
  return index < 0 ? '' : path.slice(0, index)
}

function errorText(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

export function nameProblemText(name: string, problems: Record<string, string>) {
  const problem = fileNameProblem(name)
  return problem ? (problems[problem] ?? null) : null
}

export function useFilesBusy(projectId: string) {
  const tx = useCopy(fileActionsCopy)
  const { threads } = useThreads()
  const busy =
    threads?.some((thread) => thread.projectId === projectId && thread.state !== 'idle' && thread.worktree === null) ??
    false
  return busy ? tx.busy : null
}

export interface FileActionsOptions {
  projectId: string
  owner: string
  threadId: string | null
  inPanel: boolean
  onChanged: (dirs: readonly string[]) => void
}

export function useFileActions({ projectId, owner, threadId, inPanel, onChanged }: FileActionsOptions) {
  const tx = useCopy(fileActionsCopy)
  const busy = useFilesBusy(projectId)
  const [pending, setPending] = useState<Pending | null>(null)
  const [checking, setChecking] = useState(false)
  const [working, setWorking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [trashOpen, setTrashOpen] = useState(false)

  const fail = useCallback(
    (problem: unknown) => toastManager.add({ type: 'error', title: tx.failed, description: errorText(problem) }),
    [tx.failed],
  )
  const note = useCallback(
    (line: string) => {
      if (inPanel) noteFilesChange(owner, line)
    },
    [inPanel, owner],
  )

  const whatOf = useCallback(
    (paths: readonly string[]) =>
      paths.length === 1 ? tx.deleteOne(baseName(paths[0] as string)) : tx.deleteCount(paths.length),
    [tx],
  )

  const restore = useCallback(
    async (batch: string) => {
      try {
        const result = await restoreTrash(projectId, batch)
        note(fileChangeLines().restored(result.paths))
        onChanged(result.paths.map(parentOf))
        toastManager.add({ type: 'success', title: tx.restored(result.paths.length) })
      } catch (problem) {
        fail(problem)
      }
    },
    [projectId, note, onChanged, tx, fail],
  )

  const finishRename = useCallback(
    async (path: string, name: string) => {
      const result = await renameFile(projectId, path, name)
      announceFileRenamed({ projectId, from: path, to: result.path })
      note(fileChangeLines().renamed(path, result.path))
      onChanged([parentOf(path)])
      toastManager.add({ type: 'success', title: tx.renamed(name) })
      return result.path
    },
    [projectId, note, onChanged, tx],
  )

  const rename = useCallback(
    async (path: string, name: string) => {
      const trimmed = name.trim()
      if (trimmed === baseName(path)) return
      const problem = nameProblemText(trimmed, tx.nameProblems)
      if (problem) {
        toastManager.add({ type: 'error', title: tx.failed, description: problem })
        return
      }
      setChecking(true)
      try {
        const refs = await fileRefs(projectId, [path])
        if (refs.refs.length || refs.turns.length || !refs.complete) {
          setError(null)
          setPending({ kind: 'rename', path, name: trimmed, refs })
          return
        }
        await finishRename(path, trimmed)
      } catch (problem) {
        fail(problem)
      } finally {
        setChecking(false)
      }
    },
    [projectId, tx, finishRename, fail],
  )

  const remove = useCallback(
    async (paths: readonly string[]) => {
      if (!paths.length) return
      setChecking(true)
      try {
        const refs = await fileRefs(projectId, paths)
        setError(null)
        setPending({ kind: 'delete', paths: [...paths], refs })
      } catch (problem) {
        fail(problem)
      } finally {
        setChecking(false)
      }
    },
    [projectId, fail],
  )

  const refer = useCallback(
    async (paths: readonly string[]) => {
      try {
        const count = await referFiles(owner, projectId, paths)
        if (count) toastManager.add({ type: 'success', title: tx.referred(count) })
      } catch (problem) {
        fail(problem)
      }
    },
    [owner, projectId, tx, fail],
  )

  const run = useCallback(async (work: () => Promise<Pending | null | undefined>) => {
    setWorking(true)
    setError(null)
    try {
      setPending((await work()) ?? null)
    } catch (problem) {
      setError(errorText(problem))
    } finally {
      setWorking(false)
    }
  }, [])

  const confirmDelete = useCallback(
    (paths: string[], permanent: boolean) =>
      run(async () => {
        const result = await deleteFiles(projectId, paths, { threadId, permanent })
        if (!result.ok) return { kind: 'cross-device', paths }
        onChanged(paths.map(parentOf))
        const batch = result.batch
        if (!batch) {
          note(fileChangeLines().deletedForever(paths))
          toastManager.add({ type: 'success', title: tx.deletedForever(whatOf(paths)) })
          return null
        }
        note(fileChangeLines().deleted(paths))
        const toast = toastManager.add({
          type: 'success',
          title: tx.deleted(whatOf(paths)),
          timeout: TRASH_UNDO_MS,
          actionProps: {
            children: tx.undo,
            onClick: () => {
              toastManager.close(toast)
              void restore(batch.id)
            },
          },
        })
        return null
      }),
    [run, projectId, threadId, onChanged, note, tx, whatOf, restore],
  )

  const confirmRename = useCallback(
    (path: string, name: string) =>
      run(async () => {
        await finishRename(path, name)
        return null
      }),
    [run, finishRename],
  )

  const handOff = useCallback(
    (path: string, name: string, refs: RefsResponse) =>
      run(async () => {
        const to = parentOf(path) ? `${parentOf(path)}/${name}` : name
        await composeInView(owner, renameHandoff(path, to, refs))
        toastManager.add({ type: 'success', title: tx.handedOff })
        return null
      }),
    [run, owner, tx],
  )

  const dialogs = (
    <>
      <PendingDialog
        pending={pending}
        working={working}
        error={error}
        inPanel={inPanel}
        busy={busy}
        onCancel={() => {
          if (!working) setPending(null)
        }}
        onRename={confirmRename}
        onHandOff={handOff}
        onDelete={confirmDelete}
      />
      <TrashDialog
        projectId={projectId}
        open={trashOpen}
        busy={busy}
        onOpenChange={setTrashOpen}
        onRestore={restore}
        onError={fail}
      />
    </>
  )

  return {
    busy,
    checking,
    rename,
    remove,
    refer,
    openTrash: () => setTrashOpen(true),
    dialogs,
  }
}

function RefsBlock({ refs }: { refs: RefsResponse }) {
  const tx = useCopy(fileActionsCopy)
  return (
    <div className="grid gap-2 text-sm" data-file-refs>
      {refs.refs.length ? (
        <div className="grid gap-1">
          <p>{tx.refsTitle}</p>
          <ul className="max-h-40 list-none overflow-y-auto rounded-md bg-muted/72 px-2.5 py-1.5 font-mono text-muted-foreground text-xs leading-5">
            {refs.refs.slice(0, REFS_SHOWN).map((ref) => (
              <li key={`${ref.file}:${ref.line}`} className="wrap-anywhere">
                <span className="text-foreground">
                  {ref.file}:{ref.line}
                </span>{' '}
                {ref.text}
              </li>
            ))}
            {refs.refs.length > REFS_SHOWN ? <li>{tx.refsMore(refs.refs.length - REFS_SHOWN)}</li> : null}
          </ul>
        </div>
      ) : refs.complete ? (
        <p className="text-muted-foreground">{tx.noRefs}</p>
      ) : null}
      {!refs.complete ? <p className="text-muted-foreground">{tx.refsPartial}</p> : null}
      {refs.turns.length ? (
        <Alert variant="warning" data-file-turns>
          <TriangleAlert />
          <AlertDescription>
            {tx.turnsTitle}
            {refs.turns.map((turn) => tx.quoted(turn.title)).join(tx.listSep)}
          </AlertDescription>
        </Alert>
      ) : null}
    </div>
  )
}

function PendingDialog({
  pending,
  working,
  error,
  inPanel,
  busy,
  onCancel,
  onRename,
  onHandOff,
  onDelete,
}: {
  pending: Pending | null
  working: boolean
  error: string | null
  inPanel: boolean
  busy: string | null
  onCancel: () => void
  onRename: (path: string, name: string) => void
  onHandOff: (path: string, name: string, refs: RefsResponse) => void
  onDelete: (paths: string[], permanent: boolean) => void
}) {
  const tx = useCopy(fileActionsCopy)
  const [shown, setShown] = useState(pending)
  useEffect(() => {
    if (pending) setShown(pending)
  }, [pending])
  const current = pending ?? shown
  const names = current && current.kind !== 'rename' ? current.paths.map(baseName) : []
  const what =
    current && current.kind !== 'rename'
      ? current.paths.length === 1
        ? tx.deleteOne(names[0])
        : tx.deleteCount(current.paths.length)
      : ''
  const errorLine = error ? (
    <p className="text-destructive-foreground text-sm" data-file-action-error>
      <ErrorText text={error} />
    </p>
  ) : null
  const spinner = working ? <Spinner className="size-4" /> : null
  return (
    <AlertDialog
      open={pending !== null}
      onOpenChange={(next) => {
        if (!next) onCancel()
      }}
    >
      <AlertDialogPopup className="sm:max-w-lg" data-file-action={current?.kind}>
        {current?.kind === 'rename' ? (
          <>
            <AlertDialogHeader>
              <AlertDialogTitle>{tx.renameTitle(baseName(current.path))}</AlertDialogTitle>
              <AlertDialogDescription className="wrap-anywhere">
                {tx.renameTo(baseName(current.path), current.name)}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <div className="grid gap-3 px-6 pb-2">
              <RefsBlock refs={current.refs} />
              {errorLine}
            </div>
            <AlertDialogFooter>
              <AlertDialogClose render={<Button variant="ghost" disabled={working} />}>{tx.cancel}</AlertDialogClose>
              {inPanel ? (
                <Button
                  variant="outline"
                  disabled={working}
                  onClick={() => onHandOff(current.path, current.name, current.refs)}
                  data-file-handoff
                >
                  {tx.handoff}
                </Button>
              ) : null}
              <Button
                disabled={working || busy !== null}
                title={busy ?? undefined}
                onClick={() => onRename(current.path, current.name)}
                data-file-rename-anyway
              >
                {spinner}
                {tx.renameAnyway}
              </Button>
            </AlertDialogFooter>
          </>
        ) : current?.kind === 'delete' ? (
          <>
            <AlertDialogHeader>
              <AlertDialogTitle className="wrap-anywhere">{tx.deleteTitle(what)}</AlertDialogTitle>
              <AlertDialogDescription>{tx.deleteHint}</AlertDialogDescription>
            </AlertDialogHeader>
            <div className="grid gap-3 px-6 pb-2">
              {names.length > 1 ? (
                <p className="wrap-anywhere text-muted-foreground text-sm">
                  {names.slice(0, NAMES_SHOWN).join(tx.listSep)}
                  {names.length > NAMES_SHOWN ? ' …' : ''}
                </p>
              ) : null}
              <RefsBlock refs={current.refs} />
              {errorLine}
            </div>
            <AlertDialogFooter>
              <AlertDialogClose render={<Button variant="ghost" disabled={working} />}>{tx.cancel}</AlertDialogClose>
              <Button
                variant="destructive"
                disabled={working || busy !== null}
                title={busy ?? undefined}
                onClick={() => onDelete(current.paths, false)}
                data-file-delete-confirm
              >
                {spinner}
                {tx.confirmDelete}
              </Button>
            </AlertDialogFooter>
          </>
        ) : current?.kind === 'cross-device' ? (
          <>
            <AlertDialogHeader>
              <AlertDialogTitle>{tx.crossDeviceTitle}</AlertDialogTitle>
              <AlertDialogDescription className="wrap-anywhere">{tx.crossDevice(what)}</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogClose render={<Button variant="ghost" disabled={working} />}>{tx.cancel}</AlertDialogClose>
              <Button
                variant="destructive"
                disabled={working || busy !== null}
                onClick={() => onDelete(current.paths, true)}
                data-file-delete-forever
              >
                {spinner}
                {tx.deleteForever}
              </Button>
            </AlertDialogFooter>
          </>
        ) : null}
      </AlertDialogPopup>
    </AlertDialog>
  )
}

function TrashDialog({
  projectId,
  open,
  busy,
  onOpenChange,
  onRestore,
  onError,
}: {
  projectId: string
  open: boolean
  busy: string | null
  onOpenChange: (open: boolean) => void
  onRestore: (batch: string) => Promise<void>
  onError: (problem: unknown) => void
}) {
  const tx = useCopy(fileActionsCopy)
  const { threads } = useThreads()
  const [batches, setBatches] = useState<TrashBatch[] | null>(null)
  const [working, setWorking] = useState<string | null>(null)
  const [emptyArmed, setEmptyArmed] = useState(false)

  const load = useCallback(() => {
    fetchTrash(projectId).then(
      (list) => setBatches(list.batches),
      (problem) => {
        setBatches([])
        onError(problem)
      },
    )
  }, [projectId, onError])

  useEffect(() => {
    if (!open) return
    setBatches(null)
    setEmptyArmed(false)
    load()
  }, [open, load])

  const titles = useMemo(() => new Map((threads ?? []).map((thread) => [thread.id, thread.title])), [threads])

  const act = async (key: string, work: () => Promise<unknown>) => {
    setWorking(key)
    try {
      await work()
    } catch (problem) {
      onError(problem)
    } finally {
      setWorking(null)
      load()
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPopup className="sm:max-w-lg" data-files-trash>
        <DialogHeader>
          <DialogTitle>{tx.trash}</DialogTitle>
          <DialogDescription>{tx.trashHint}</DialogDescription>
        </DialogHeader>
        <DialogPanel>
          {batches === null ? (
            <p className="flex items-center gap-2 text-muted-foreground text-sm">
              <Spinner className="size-4" />
              {tx.trashLoading}
            </p>
          ) : batches.length === 0 ? (
            <p className="py-4 text-center text-muted-foreground text-sm" data-files-trash-empty>
              {tx.trashEmpty}
            </p>
          ) : (
            <ul className="grid list-none gap-2">
              {batches.map((batch) => {
                const size = batch.items.reduce((total, item) => total + item.size, 0)
                const from = batch.threadId ? titles.get(batch.threadId) : null
                return (
                  <li key={batch.id} className="grid gap-1 rounded-lg border p-3" data-trash-batch={batch.id}>
                    <div className="flex items-start gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="wrap-anywhere text-sm">
                          {batch.items
                            .slice(0, NAMES_SHOWN)
                            .map((item) => baseName(item.path))
                            .join(tx.listSep)}
                          {batch.items.length > NAMES_SHOWN ? ' …' : ''}
                        </p>
                        <p className="text-muted-foreground text-xs">
                          <span title={formatDate(batch.at)}>{formatRelative(batch.at)}</span>
                          {' · '}
                          {tx.items(batch.items.length)}
                          {' · '}
                          {formatBytes(size)}
                          {from ? ` · ${tx.fromThread(from)}` : ''}
                        </p>
                      </div>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={working !== null || busy !== null}
                        title={busy ?? undefined}
                        onClick={() => act(batch.id, () => onRestore(batch.id))}
                        data-trash-restore
                      >
                        {working === batch.id ? <Spinner className="size-4" /> : null}
                        {tx.restore}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-destructive-foreground"
                        disabled={working !== null}
                        onClick={() => act(`purge-${batch.id}`, () => purgeTrash(projectId, batch.id))}
                        data-trash-purge
                      >
                        {tx.purge}
                      </Button>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </DialogPanel>
        <DialogFooter>
          {batches?.length ? (
            <Button
              variant={emptyArmed ? 'destructive' : 'ghost'}
              className="me-auto"
              disabled={working !== null}
              onClick={() => {
                if (!emptyArmed) return setEmptyArmed(true)
                setEmptyArmed(false)
                void act('empty', () => emptyTrash(projectId))
              }}
              data-trash-empty
            >
              {emptyArmed ? tx.emptyConfirm : tx.emptyTrash}
            </Button>
          ) : null}
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {tx.close}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  )
}
