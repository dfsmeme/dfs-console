import { type AssetConflict, copyOf, ENGINE_NAMES, engineDirLabel, listSeparator } from '@dfs/contracts'
import { ErrorText } from '@dfs/ui/components/error-text'
import { Alert, AlertDescription, AlertTitle } from '@dfs/ui/components/ui/alert'
import { Button } from '@dfs/ui/components/ui/button'
import { Card, CardHeader, CardPanel, CardTitle } from '@dfs/ui/components/ui/card'
import { Field, FieldDescription, FieldError, FieldLabel } from '@dfs/ui/components/ui/field'
import { Input } from '@dfs/ui/components/ui/input'
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from '@dfs/ui/components/ui/select'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { useCopy } from '@dfs/ui/lib/language'
import { CircleCheck, FolderInput, FolderTree, OctagonX, Plus, TriangleAlert } from 'lucide-react'
import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { PathText } from '@/components/path-text'
import {
  type AssetPlaces,
  addToProject,
  fetchAssetPlaces,
  fetchFolderAssets,
  fetchProjectRefs,
  useServerEvent,
} from '@/lib/api'
import type { AssetDetail, AssetItem } from '../../../shared/api'
import { addToProjectCardCopy } from '../copy/library/add-to-project-card'
import {
  ADD_BUSY,
  ADD_FORM,
  type AddFlow,
  addFlowAfter,
  addPathError,
  addView,
  type BatchOutcome,
  batchPlan,
  batchQuestion,
  batchSummary,
  canAdd,
  chosenPlace,
  diskNote,
  EMPTY_OUTCOME,
  folderNote,
  outcomeAfter,
  type PullEvent,
  pathTakenNote,
  pullAfter,
  pullNote,
  REFERENCES_LABEL,
  REFERENCES_TARGET,
  suggestedPath,
  takenPaths,
  takenQuestion,
  topFolder,
} from './add-to-project'
import { projectHint } from './project-name'

const LISTED_PREVIEW = 5

type Ref = { assetId: string; path: string }

function placeLabel(place: { engine: keyof typeof ENGINE_NAMES; dir: string }) {
  return copyOf(addToProjectCardCopy).placeLabel(engineDirLabel(place.dir), ENGINE_NAMES[place.engine])
}

function TakenChoice({
  question,
  replaceLabel = copyOf(addToProjectCardCopy).replace,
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
  const tx = useCopy(addToProjectCardCopy)

  return (
    <Alert variant="warning" data-add-taken>
      <TriangleAlert />
      <AlertTitle className="break-keep wrap-break-word">{question}</AlertTitle>
      <AlertDescription className="flex flex-col gap-2">
        {paths?.length ? (
          <span className="flex flex-col gap-0.5 text-xs">
            {paths.slice(0, LISTED_PREVIEW).map((path) => (
              <PathText key={path} path={path} className="text-foreground" />
            ))}
            {paths.length > LISTED_PREVIEW ? <span>{copyOf(addToProjectCardCopy).andMore(paths.length)}</span> : null}
          </span>
        ) : null}
        <span className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" loading={busy} onClick={() => onChoose('replace')} data-taken="replace">
            {replaceLabel}
          </Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => onChoose('rename')} data-taken="rename">
            {renameLabel}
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
  projectId,
  refs,
  onAdded,
}: {
  folder: string
  projectId: string
  refs: readonly Ref[]
  onAdded: () => void
}) {
  const tx = useCopy(addToProjectCardCopy)

  const [members, setMembers] = useState<AssetItem[] | null>(null)
  const [batch, setBatch] = useState<BatchStep>({ step: 'idle' })
  const [pulling, setPulling] = useState<ReadonlySet<string>>(new Set())
  const [pullErrors, setPullErrors] = useState<{ path: string; error: string }[]>([])
  useEffect(() => {
    const controller = new AbortController()
    fetchFolderAssets(folder, controller.signal)
      .then(setMembers)
      .catch(() => setMembers([]))
    return () => controller.abort()
  }, [folder])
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
    setBatch({ step: 'done', outcome })
    onAdded()
  }

  const run = async () => {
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

export function AddToProject({
  asset,
  projectId,
  projectName,
  projectDir,
  reveal,
}: {
  asset: AssetDetail
  projectId: string
  projectName: string | null
  projectDir: string | null
  reveal: number
}) {
  const tx = useCopy(addToProjectCardCopy)

  const section = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (reveal) section.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [reveal])
  const [target, setTarget] = useState(REFERENCES_TARGET)
  const [refs, setRefs] = useState<Ref[] | null>(null)
  const [places, setPlaces] = useState<AssetPlaces | null>(null)
  const [draft, setDraft] = useState<string | null>(null)
  const [flow, setFlow] = useState<AddFlow>(ADD_FORM)
  const [copying, setCopying] = useState(false)
  const [refsRevision, setRefsRevision] = useState(0)
  const usedHere = asset.usedBy.filter((use) => use.projectId === projectId)
  const usedKey = usedHere.map((use) => use.path).join('\n')
  const request = useMemo(() => ({ projectId, usedKey, refsRevision }), [projectId, usedKey, refsRevision])
  useEffect(() => {
    const controller = new AbortController()
    fetchProjectRefs(request.projectId, controller.signal)
      .then(setRefs)
      .catch(() => setRefs([]))
    fetchAssetPlaces(request.projectId, controller.signal)
      .then(setPlaces)
      .catch((error: Error) => {
        if (!controller.signal.aborted)
          setPlaces({ places: [], current: null, taken: [], error: error.message, sameDisk: null })
      })
    return () => controller.abort()
  }, [request])
  const refPaths = useMemo(() => (refs ? refs.map((ref) => ref.path) : null), [refs])
  const taken = useMemo(() => takenPaths(refPaths, places), [refPaths, places])
  const toReferences = target === REFERENCES_TARGET
  const place = toReferences ? null : chosenPlace(places, target)
  const suggested = useMemo(() => suggestedPath(asset, target, place, taken), [asset, target, place, taken])
  const path = draft ?? suggested
  const pathError = addPathError(path)
  const takenNote = pathTakenNote(path, taken)
  const view = addView(flow, usedHere.length > 0, copying)
  const busy = flow.step === 'form' && flow.busy
  const formError = flow.step === 'form' ? flow.error : null
  const askTaken = flow.step === 'form' ? flow.taken : null
  const folder = topFolder(asset.folderPath)
  const disk = diskNote(places?.sameDisk ?? null)
  const pulls = useRef(new Map<string, PullEvent>())
  useServerEvent('pull', (event) => {
    if (event.projectId !== projectId || event.assetId !== asset.id) return
    pulls.current.set(event.path, event)
    setFlow((current) => pullAfter(current, event))
  })
  const send = (conflict?: AssetConflict) => {
    setFlow(conflict ? { step: 'form', busy: true, error: null, taken: askTaken } : ADD_BUSY)
    pulls.current.clear()
    addToProject(asset.id, projectId, path, conflict)
      .then((result) => {
        const next = addFlowAfter(result, projectName)
        const seen = next.step === 'done' ? pulls.current.get(next.path) : undefined
        setFlow(seen ? pullAfter(next, seen) : next)
      })
      .catch((error: Error) => setFlow({ step: 'form', busy: false, error: error.message, taken: null }))
  }
  const add = () => {
    if (canAdd(flow, path, taken)) send()
  }
  const copy = () => {
    setDraft(null)
    setFlow(ADD_FORM)
    setCopying(true)
  }
  const cancelCopy = () => {
    setDraft(null)
    setFlow(ADD_FORM)
    setCopying(false)
  }
  const folderBlock =
    folder && toReferences && refs ? (
      <AddFolder
        folder={folder}
        projectId={projectId}
        refs={refs}
        onAdded={() => setRefsRevision((count) => count + 1)}
      />
    ) : null
  return (
    <Card
      ref={section}
      render={<section />}
      className="rounded-xl before:rounded-[calc(var(--radius-xl)-1px)]"
      aria-label={tx.addToProject}
      data-add-to-project={view}
    >
      <CardHeader className="gap-1 p-3 in-[[data-slot=card]:has(>[data-slot=card-panel])]:pb-3">
        <CardTitle
          className="break-keep wrap-break-word font-semibold text-sm leading-5"
          title={projectName ? projectHint(projectName, projectDir) : undefined}
        >
          {projectName ? tx.addToProjectNamed(projectName) : tx.addToProject}
        </CardTitle>
      </CardHeader>
      <CardPanel className="flex flex-col gap-3 p-3">
        {view === 'done' && flow.step === 'done' ? (
          <>
            <Alert variant={typeof flow.pull === 'object' ? 'warning' : 'success'} data-add-outcome="done">
              {typeof flow.pull === 'object' ? <TriangleAlert /> : <CircleCheck />}
              <AlertTitle>{flow.title}</AlertTitle>
              <AlertDescription className="flex flex-col gap-0.5">
                <PathText path={flow.path} className="text-foreground text-xs" data-added-path />
                <span
                  className="flex items-center gap-1.5 text-xs"
                  data-pull-state={typeof flow.pull === 'object' ? 'failed' : flow.pull}
                >
                  {flow.pull === 'pulling' ? <Spinner className="size-3 shrink-0" /> : null}
                  {pullNote(flow.pull, flow.method)}
                </span>
              </AlertDescription>
            </Alert>
            <Button variant="outline" className="self-start" onClick={copy} data-add-again>
              <Plus />
              {tx.addAnother}
            </Button>
          </>
        ) : view === 'here' ? (
          <>
            <Alert variant="success" data-add-outcome="here">
              <CircleCheck />
              <AlertTitle>{tx.alreadyHere}</AlertTitle>
              <AlertDescription className="flex flex-col gap-0.5">
                {usedHere.map((use) => (
                  <PathText key={use.path} path={use.path} className="text-foreground text-xs" data-used-here />
                ))}
              </AlertDescription>
            </Alert>
            <Button variant="outline" className="self-start" onClick={copy} data-add-again>
              <Plus />
              {tx.addAnotherPath}
            </Button>
          </>
        ) : (
          <>
            {usedHere.length ? (
              <p className="flex items-start gap-1.5 text-muted-foreground text-xs" data-used-here>
                <CircleCheck className="mt-px size-3.5 shrink-0 text-success" aria-hidden="true" />
                <span className="break-keep wrap-break-word">
                  {tx.alreadyHereColon}
                  {usedHere.map((use, index) => (
                    <Fragment key={use.path}>
                      {index > 0 ? listSeparator() : null}
                      <PathText path={use.path} />
                    </Fragment>
                  ))}
                </span>
              </p>
            ) : null}
            <Field>
              <FieldLabel>{tx.where}</FieldLabel>
              <Select
                value={target}
                onValueChange={(value) => {
                  if (typeof value !== 'string') return
                  setTarget(value)
                  setDraft(null)
                  setFlow(ADD_FORM)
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
                  if (askTaken) setFlow(ADD_FORM)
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
            {askTaken ? (
              <TakenChoice
                question={takenQuestion(askTaken)}
                renameLabel={tx.saveAs(askTaken.renamed.slice(askTaken.renamed.lastIndexOf('/') + 1))}
                busy={busy}
                onChoose={(conflict) => send(conflict)}
                onCancel={() => setFlow(ADD_FORM)}
              />
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <Button onClick={add} loading={busy} disabled={pathError !== null || taken === null} data-add-confirm>
                  <FolderInput />
                  {usedHere.length ? tx.addAnother : tx.add}
                </Button>
                {usedHere.length && copying ? (
                  <Button variant="ghost" onClick={cancelCopy} disabled={busy} data-add-cancel>
                    {tx.cancel}
                  </Button>
                ) : null}
              </div>
            )}
            {formError ? (
              <Alert variant="error" data-add-outcome="error">
                <OctagonX />
                <AlertDescription className="text-destructive-foreground">
                  <ErrorText text={formError} />
                </AlertDescription>
              </Alert>
            ) : null}
          </>
        )}
        {folderBlock}
      </CardPanel>
    </Card>
  )
}
