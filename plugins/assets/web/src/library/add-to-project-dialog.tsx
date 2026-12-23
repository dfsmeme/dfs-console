import { type AddProjectAssetResponse, type AssetConflict, copyOf, ENGINE_NAMES, engineDirLabel } from '@dfs/contracts'
import { BusyButton } from '@dfs/ui/components/busy-button'
import { ErrorText } from '@dfs/ui/components/error-text'
import { Alert, AlertDescription, AlertTitle } from '@dfs/ui/components/ui/alert'
import { Button } from '@dfs/ui/components/ui/button'
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from '@dfs/ui/components/ui/dialog'
import { Field, FieldDescription, FieldError, FieldLabel } from '@dfs/ui/components/ui/field'
import { Input } from '@dfs/ui/components/ui/input'
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from '@dfs/ui/components/ui/select'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { useCopy } from '@dfs/ui/lib/language'
import { CircleCheck, FolderInput, FolderTree, OctagonX, TriangleAlert } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { PathText } from '@/components/path-text'
import {
  type AssetPlaces,
  addToProject,
  fetchAssetPlaces,
  fetchFolderAssets,
  fetchProjectRefs,
  useServerEvent,
} from '@/lib/api'
import { useHostModal } from '@/lib/host'
import type { AssetDetail, AssetItem } from '../../../shared/api'
import { addToProjectDialogCopy } from '../copy/library/add-to-project-dialog'
import { sourcesCopy } from '../copy/library/sources'
import {
  ADD_BUSY,
  ADD_FORM,
  type AddForm,
  addPathError,
  type BatchOutcome,
  batchPlan,
  batchQuestion,
  batchSummary,
  canAdd,
  chosenPlace,
  diskNote,
  EMPTY_OUTCOME,
  folderNote,
  formAfter,
  outcomeAfter,
  type PullEvent,
  pathTakenNote,
  REFERENCES_LABEL,
  REFERENCES_TARGET,
  suggestedPath,
  takenPaths,
  takenQuestion,
  topFolder,
} from './add-to-project'

const LISTED_PREVIEW = 5

export type AddedResult = Extract<AddProjectAssetResponse, { ok: true }>

type Ref = { assetId: string; path: string }

function placeLabel(place: { engine: keyof typeof ENGINE_NAMES; dir: string }) {
  return copyOf(addToProjectDialogCopy).placeLabel(engineDirLabel(place.dir), ENGINE_NAMES[place.engine])
}

export function TakenChoice({
  question,
  replaceLabel = copyOf(addToProjectDialogCopy).replace,
  renameLabel,
  busy,
  onChoose,
  onCancel,
  paths,
}: {
  question: string
  replaceLabel?: string
  renameLabel: string
  busy: boolean
  onChoose: (conflict: AssetConflict) => void
  onCancel: () => void
  paths?: readonly string[]
}) {
  const tx = useCopy(addToProjectDialogCopy)

  return (
    <Alert variant="warning" data-add-taken>
      <TriangleAlert />
      <AlertTitle className="break-keep wrap-break-word">{question}</AlertTitle>
      <AlertDescription className="flex min-w-0 flex-col gap-2">
        {paths?.length ? (
          <span className="flex flex-col gap-0.5 text-xs">
            {paths.slice(0, LISTED_PREVIEW).map((path) => (
              <PathText key={path} path={path} className="text-foreground" />
            ))}
            {paths.length > LISTED_PREVIEW ? <span>{copyOf(addToProjectDialogCopy).andMore(paths.length)}</span> : null}
          </span>
        ) : null}
        <span className="flex flex-wrap gap-2">
          <BusyButton
            size="sm"
            variant="outline"
            loading={busy}
            onClick={() => onChoose('replace')}
            data-taken="replace"
          >
            {replaceLabel}
          </BusyButton>
          <Button
            size="sm"
            variant="outline"
            className="max-w-full"
            title={renameLabel}
            disabled={busy}
            onClick={() => onChoose('rename')}
            data-taken="rename"
          >
            <span className="truncate">{renameLabel}</span>
          </Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={onCancel} data-taken="cancel">
            {tx.cancel}
          </Button>
        </span>
      </AlertDescription>
    </Alert>
  )
}

type BatchStep =
  | { step: 'idle' }
  | { step: 'running'; done: number; total: number }
  | { step: 'asking'; pending: { asset: AssetItem; path: string }[]; outcome: BatchOutcome; busy: boolean }
  | { step: 'done'; outcome: BatchOutcome }

function AddFolder({
  folder,
  source,
  projectId,
  refs,
  onAdded,
  onRunning,
}: {
  folder: string
  source?: string
  projectId: string
  refs: readonly Ref[]
  onAdded: () => void
  onRunning: (running: boolean) => void
}) {
  const tx = useCopy(addToProjectDialogCopy)

  const [members, setMembers] = useState<AssetItem[] | null>(null)
  const [batch, setBatch] = useState<BatchStep>({ step: 'idle' })
  const [pulling, setPulling] = useState<ReadonlySet<string>>(new Set())
  const [pullErrors, setPullErrors] = useState<{ path: string; error: string }[]>([])
  useEffect(() => {
    const controller = new AbortController()
    fetchFolderAssets(folder, source, controller.signal)
      .then(setMembers)
      .catch(() => setMembers([]))
    return () => controller.abort()
  }, [folder, source])
  const arrived = useRef(new Map<string, PullEvent>())
  const followed = useRef(new Set<string>())
  const settle = (event: PullEvent) => {
    setPulling((current) => {
      if (!current.has(event.path)) return current
      const next = new Set(current)
      next.delete(event.path)
      return next
    })
    if (!event.pulled)
      setPullErrors((current) => [...current, { path: event.path, error: event.error ?? tx.unknownReason }])
  }
  useServerEvent('pull', (event) => {
    if (event.projectId !== projectId) return
    arrived.current.set(event.path, event)
    if (followed.current.has(event.path)) settle(event)
  })
  const plan = useMemo(() => batchPlan(members ?? [], refs), [members, refs])
  if (!members || members.length < 2) return null

  const follow = (path: string) => {
    followed.current.add(path)
    const seen = arrived.current.get(path)
    if (seen) {
      if (!seen.pulled) settle(seen)
      return
    }
    setPulling((current) => new Set([...current, path]))
  }

  const finish = (outcome: BatchOutcome) => {
    onRunning(false)
    setBatch({ step: 'done', outcome })
    onAdded()
  }

  const run = async () => {
    onRunning(true)
    setPullErrors([])
    arrived.current.clear()
    followed.current.clear()
    let outcome: BatchOutcome = { ...EMPTY_OUTCOME, listed: plan.listed.length }
    const pending: { asset: AssetItem; path: string }[] = []
    const total = plan.add.length
    setBatch({ step: 'running', done: 0, total })
    for (const [index, item] of plan.add.entries()) {
      const result = await addToProject(item.asset.id, projectId, item.path).catch((error: Error) => ({
        ok: false as const,
        error: error.message,
      }))
      if (!result.ok && 'taken' in result && result.taken) pending.push(item)
      else {
        outcome = outcomeAfter(outcome, item.asset.name, result)
        if (result.ok && !result.pulled) follow(result.path)
      }
      setBatch({ step: 'running', done: index + 1, total })
    }
    if (pending.length) setBatch({ step: 'asking', pending, outcome, busy: false })
    else finish(outcome)
  }

  const resolve = async (conflict: AssetConflict) => {
    if (batch.step !== 'asking') return
    setBatch({ ...batch, busy: true })
    let outcome = batch.outcome
    for (const item of batch.pending) {
      const result = await addToProject(item.asset.id, projectId, item.path, conflict).catch((error: Error) => ({
        ok: false as const,
        error: error.message,
      }))
      outcome = outcomeAfter(outcome, item.asset.name, result)
      if (result.ok && !result.pulled) follow(result.path)
    }
    finish(outcome)
  }

  const skip = () => {
    if (batch.step !== 'asking') return
    finish({
      ...batch.outcome,
      failed: [
        ...batch.outcome.failed,
        ...batch.pending.map((item) => ({ name: item.asset.name, error: tx.sameNameSkipped })),
      ],
    })
  }

  const allListed = folderNote(folder, members.length, plan.listed.length)
  return (
    <div className="flex flex-col gap-2 border-t pt-3" data-add-folder={folder}>
      {batch.step === 'idle' ? (
        allListed ? (
          <p className="text-muted-foreground text-xs" data-add-folder-listed>
            {allListed}
          </p>
        ) : (
          <Button variant="outline" className="self-start" onClick={() => void run()} data-add-folder-confirm>
            <FolderTree />
            {tx.addFolder(plan.add.length)}
          </Button>
        )
      ) : batch.step === 'running' ? (
        <p className="flex items-center gap-1.5 text-muted-foreground text-xs tabular-nums" data-add-folder-running>
          <Spinner className="size-3.5" />
          {tx.addingFolder(folder, batch.done, batch.total)}
        </p>
      ) : batch.step === 'asking' ? (
        <TakenChoice
          question={batchQuestion(batch.pending.length)}
          replaceLabel={tx.replaceAll}
          renameLabel={tx.renameAll}
          busy={batch.busy}
          paths={batch.pending.map((item) => item.path)}
          onChoose={(conflict) => void resolve(conflict)}
          onCancel={skip}
        />
      ) : (
        <Alert variant={batch.outcome.failed.length || pullErrors.length ? 'warning' : 'success'} data-add-folder-done>
          {batch.outcome.failed.length || pullErrors.length ? <TriangleAlert /> : <CircleCheck />}
          <AlertTitle className="break-keep wrap-break-word">
            {tx.folderSummary(folder, batchSummary(batch.outcome))}
          </AlertTitle>
          <AlertDescription className="flex flex-col gap-0.5 text-xs">
            {batch.outcome.added.length ? (
              <span>
                {tx.locatedIn}
                <PathText path={`references/${folder}/`} className="text-foreground" />
              </span>
            ) : null}
            {pulling.size ? (
              <span className="flex items-center gap-1.5" data-add-folder-pulling>
                <Spinner className="size-3 shrink-0" />
                {tx.pullingCount(pulling.size)}
              </span>
            ) : batch.outcome.added.length ? (
              <span>{tx.allPulled}</span>
            ) : null}
            {batch.outcome.failed.map((failure) => (
              <span key={failure.name} className="text-destructive-foreground">
                {failure.name}
                {tx.colon}
                <ErrorText text={failure.error} />
              </span>
            ))}
            {pullErrors.map((failure) => (
              <span key={failure.path} className="text-destructive-foreground">
                {tx.pullFailed(failure.path, failure.error)}
              </span>
            ))}
          </AlertDescription>
        </Alert>
      )}
    </div>
  )
}

export function AddToProjectDialog({
  asset,
  project,
  open,
  onOpenChange,
  onAdded,
}: {
  asset: AssetDetail
  project: { id: string; name: string | null; dir: string | null }
  open: boolean
  onOpenChange: (open: boolean) => void
  onAdded: (result: AddedResult) => void
}) {
  const tx = useCopy(addToProjectDialogCopy)
  const running = useRef(false)
  const change = (next: boolean) => {
    if (next || !running.current) onOpenChange(next)
  }
  useHostModal(open, (reason) => {
    if (reason === 'escape') change(false)
  })
  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogPopup className="max-w-md" data-add-to-project>
        <DialogHeader>
          <DialogTitle className="break-keep wrap-break-word text-lg leading-7">
            {project.name ? tx.addToProjectNamed(project.name) : tx.addToProject}
          </DialogTitle>
          <DialogDescription className="wrap-break-word">{asset.name}</DialogDescription>
        </DialogHeader>
        <DialogPanel className="flex flex-col gap-4">
          <AddToProjectForm
            asset={asset}
            projectId={project.id}
            onAdded={onAdded}
            onRunning={(next) => {
              running.current = next
            }}
          />
        </DialogPanel>
      </DialogPopup>
    </Dialog>
  )
}

function AddToProjectForm({
  asset,
  projectId,
  onAdded,
  onRunning,
}: {
  asset: AssetDetail
  projectId: string
  onAdded: (result: AddedResult) => void
  onRunning: (running: boolean) => void
}) {
  const tx = useCopy(addToProjectDialogCopy)

  const [target, setTarget] = useState(REFERENCES_TARGET)
  const [refs, setRefs] = useState<Ref[] | null>(null)
  const [places, setPlaces] = useState<AssetPlaces | null>(null)
  const [draft, setDraft] = useState<string | null>(null)
  const [form, setForm] = useState<AddForm>(ADD_FORM)
  const [refsRevision, setRefsRevision] = useState(0)
  useEffect(() => {
    void refsRevision
    const controller = new AbortController()
    fetchProjectRefs(projectId, controller.signal)
      .then((found) => setRefs(found.refs))
      .catch(() => setRefs([]))
    fetchAssetPlaces(projectId, controller.signal)
      .then(setPlaces)
      .catch((error: Error) => {
        if (!controller.signal.aborted)
          setPlaces({ places: [], current: null, taken: [], error: error.message, sameDisk: null })
      })
    return () => controller.abort()
  }, [projectId, refsRevision])
  const refPaths = useMemo(() => (refs ? refs.map((ref) => ref.path) : null), [refs])
  const taken = useMemo(() => takenPaths(refPaths, places), [refPaths, places])
  const toReferences = target === REFERENCES_TARGET
  const place = toReferences ? null : chosenPlace(places, target)
  const suggested = useMemo(() => suggestedPath(asset, target, place, taken), [asset, target, place, taken])
  const path = draft ?? suggested
  const pathError = addPathError(path)
  const takenNote = pathTakenNote(path, taken)
  const folder = topFolder(asset.folderPath)
  const words = useCopy(sourcesCopy)
  const disk =
    asset.preservation === 'external'
      ? words.originalCopy
      : asset.preservation
        ? words.projectCopy
        : diskNote(places?.sameDisk ?? null)
  const send = (conflict?: AssetConflict) => {
    setForm(conflict ? { ...ADD_BUSY, taken: form.taken } : ADD_BUSY)
    addToProject(asset.id, projectId, path, conflict)
      .then((result) => (result.ok ? onAdded(result) : setForm(formAfter(result))))
      .catch((error: Error) => setForm({ ...ADD_FORM, error: error.message }))
  }
  return (
    <>
      <Field>
        <FieldLabel>{tx.where}</FieldLabel>
        <Select
          value={target}
          onValueChange={(value) => {
            if (typeof value !== 'string') return
            setTarget(value)
            setDraft(null)
            setForm(ADD_FORM)
          }}
        >
          <SelectTrigger aria-label={tx.where} data-add-place>
            <SelectValue>{toReferences ? REFERENCES_LABEL() : place ? placeLabel(place) : null}</SelectValue>
          </SelectTrigger>
          <SelectPopup alignItemWithTrigger={false}>
            <SelectItem value={REFERENCES_TARGET}>{REFERENCES_LABEL()}</SelectItem>
            {(places?.places ?? []).map((option) => (
              <SelectItem key={`${option.engine}:${option.dir}`} value={option.dir}>
                {placeLabel(option)}
                <span className="ms-1 font-mono text-muted-foreground text-xs">{option.folder}/</span>
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
        {disk ? (
          <FieldDescription className="break-keep wrap-break-word text-warning-foreground" data-add-disk="other">
            {disk}
          </FieldDescription>
        ) : null}
      </Field>
      {places?.error ? (
        <p className="break-keep wrap-break-word text-muted-foreground text-xs" data-add-places-error>
          <ErrorText text={places.error} />
        </p>
      ) : null}
      <Field invalid={pathError !== null}>
        <FieldLabel>{tx.projectPath}</FieldLabel>
        <Input
          value={path}
          aria-label={tx.projectPath}
          spellCheck={false}
          onChange={(event) => {
            setDraft(event.currentTarget.value)
            if (form.taken) setForm(ADD_FORM)
          }}
          className="font-mono"
          data-add-path
        />
        {pathError ? (
          <FieldError match>{pathError}</FieldError>
        ) : takenNote ? (
          <FieldDescription className="break-keep wrap-break-word" data-add-path-taken>
            {takenNote}
          </FieldDescription>
        ) : null}
      </Field>
      {form.taken ? (
        <TakenChoice
          question={takenQuestion(form.taken)}
          renameLabel={tx.saveAs(form.taken.renamed.slice(form.taken.renamed.lastIndexOf('/') + 1))}
          busy={form.busy}
          onChoose={(conflict) => send(conflict)}
          onCancel={() => setForm(ADD_FORM)}
        />
      ) : (
        <BusyButton
          className="self-start"
          onClick={() => {
            if (canAdd(form, path, taken)) send()
          }}
          loading={form.busy}
          disabled={pathError !== null || taken === null}
          data-add-confirm
        >
          <FolderInput />
          {tx.add}
        </BusyButton>
      )}
      {form.error ? (
        <Alert variant="error" data-add-outcome="error">
          <OctagonX />
          <AlertDescription className="text-destructive-foreground">
            <ErrorText text={form.error} />
          </AlertDescription>
        </Alert>
      ) : null}
      {folder && toReferences && refs ? (
        <AddFolder
          folder={folder}
          source={asset.locations?.find((location) => location.path === asset.folderPath)?.source}
          projectId={projectId}
          refs={refs}
          onAdded={() => setRefsRevision((count) => count + 1)}
          onRunning={onRunning}
        />
      ) : null}
    </>
  )
}
