import { copyOf } from '@dfs/contracts'
import { Alert, AlertAction, AlertTitle } from '@dfs/ui/components/ui/alert'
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
import { Field, FieldDescription, FieldLabel } from '@dfs/ui/components/ui/field'
import { Input } from '@dfs/ui/components/ui/input'
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from '@dfs/ui/components/ui/menu'
import { ScrollArea } from '@dfs/ui/components/ui/scroll-area'
import { Tabs, TabsList, TabsPanel, TabsTab } from '@dfs/ui/components/ui/tabs'
import { Textarea } from '@dfs/ui/components/ui/textarea'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { useCopy } from '@dfs/ui/lib/language'
import { Clapperboard, Ellipsis, ExternalLink, Info, Sparkles, Trash2, TriangleAlert } from 'lucide-react'
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import { embedded, useHostModal } from '@/lib/host'
import { backToList, type EffectTab, type EffectView, effectView, navigate, opensAsPage } from '@/lib/view-state'
import { AreaFailure, AreaWait } from '@/library/area'
import { CuratingBadge } from '@/library/curating'
import { isCurationBroken } from '@/library/curating-state'
import { DetailBar } from '@/library/detail-bar'
import { RestoreDialog } from '@/library/dialogs'
import { ErrorAlert } from '@/library/error-alert'
import { MaterialsTab } from '@/library/materials'
import { keptKey, keptOf, useUnsaved } from '@/library/use-unsaved'
import {
  EFFECT_DESCRIPTION_LIMIT,
  EFFECT_NAME_LIMIT,
  type EffectDetail,
  type EffectDraftDetail,
  type EffectResult,
  type EffectState,
  originLine,
} from '../../../shared/effects'
import { effectPageCopy } from '../copy/effects/effect-page'
import {
  deleteEffect,
  type EffectWhich,
  effectCoverUrl,
  effectFiles,
  fetchEffect,
  fetchEffectDraft,
  restoreEffect,
  reviseEffect,
  saveEffect,
} from './api'
import { EffectCuratingBanner, handEffectToAssistant, useEffectThread } from './curating'
import { openDemo } from './demo'
import { DemoVideo } from './demo-video'
import { EffectHistory } from './history'

const IN_CONVERSATION = embedded && !opensAsPage(embedded, window.location.search)
const NOT_EMBEDDED = (): string => copyOf(effectPageCopy).needConsole

type Loaded = { effect: EffectDetail | null; draft: EffectDraftDetail | null }
type Busy = 'save' | 'revise' | 'restore' | 'delete'
type Text = { name: string; description: string }

function TabLabel({ name, count }: { name: string; count?: number }) {
  return (
    <>
      {name}
      {count ? <span className="text-muted-foreground text-xs tabular-nums">{count}</span> : null}
    </>
  )
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 gap-2 text-sm">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 wrap-anywhere">{children}</dd>
    </div>
  )
}

function Links({ links }: { links: readonly string[] }) {
  if (!links.length) return null
  return (
    <ul className="m-0 flex list-none flex-col gap-1 p-0 text-sm" data-effect-link-list={links.length}>
      {links.map((link) => (
        <li key={link} className="min-w-0">
          <a
            href={link}
            target="_blank"
            rel="noreferrer noopener"
            className="inline-flex max-w-full items-center gap-1 text-primary underline-offset-4 hover:underline"
          >
            <ExternalLink className="size-3.5 shrink-0" />
            <span className="min-w-0 truncate">{link}</span>
          </a>
        </li>
      ))}
    </ul>
  )
}

function Facts({ state, extra }: { state: EffectState; extra?: ReactNode }) {
  const copy = useCopy(effectPageCopy)

  return (
    <dl className="m-0 flex flex-col gap-1.5" data-effect-facts>
      <Fact label={copy.origin}>{originLine(state.origin)}</Fact>
      <Fact label={copy.duration}>{copy.durationPortrait(state.duration)}</Fact>
      {state.unbuildable ? <Fact label={copy.unbuildable}>{state.unbuildable}</Fact> : null}
      {extra}
    </dl>
  )
}

function Side({
  id,
  state,
  which,
  stamp,
}: {
  id: string
  state: EffectState
  which: EffectWhich
  stamp: string | number
}) {
  const copy = useCopy(effectPageCopy)

  return (
    <aside className="flex min-w-0 flex-col gap-3" data-effect-side>
      {state.demo ? (
        <DemoVideo effectId={id} which={which} stamp={stamp} />
      ) : state.cover ? (
        <img
          src={effectCoverUrl(id, which, stamp)}
          alt={copy.keyframes}
          className="aspect-[9/16] max-h-[70svh] w-full rounded-lg border bg-black object-contain"
          data-effect-frame
        />
      ) : null}
      <Facts state={state} />
    </aside>
  )
}

function DeleteEffectDialog({
  effect,
  open,
  onOpenChange,
}: {
  effect: EffectDetail
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const copy = useCopy(effectPageCopy)

  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useHostModal(open, (reason) => {
    if (reason === 'escape' && !busy) onOpenChange(false)
  })
  const confirm = () => {
    setBusy(true)
    setError(null)
    deleteEffect(effect.id, effect.version)
      .then((result) => {
        if (!result.ok) return setError(copy.deleteFailed(result.error))
        onOpenChange(false)
        toastManager.add({ type: 'success', title: copy.deleted, description: effect.state.name })
        void backToList({ force: true, gone: true })
      })
      .catch((caught: Error) => setError(copy.deleteFailed(caught.message)))
      .finally(() => setBusy(false))
  }
  return (
    <AlertDialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <AlertDialogPopup data-delete-effect>
        <AlertDialogHeader>
          <AlertDialogTitle className="text-lg leading-7">
            {copy.deleteTitle}
            {effect.state.name}
            {copy.deleteTitleEnd}
          </AlertDialogTitle>
          <AlertDialogDescription>{copy.deleteBody}</AlertDialogDescription>
          <ErrorAlert text={error} />
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogClose render={<Button variant="ghost" />}>{copy.cancel}</AlertDialogClose>
          <Button variant="destructive" loading={busy} onClick={confirm} data-confirm-delete>
            {copy.remove}
          </Button>
        </AlertDialogFooter>
      </AlertDialogPopup>
    </AlertDialog>
  )
}

function useLoaded(id: string, revision: number, attempt: number) {
  const [loaded, setLoaded] = useState<{ id: string; value: Loaded } | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  useEffect(() => {
    void revision
    void attempt
    const controller = new AbortController()
    Promise.all([fetchEffect(id, controller.signal), fetchEffectDraft(id, controller.signal)])
      .then(([effect, draft]) => {
        setFailure(null)
        setLoaded({ id, value: { effect: effect.ok ? effect.effect : null, draft: draft.ok ? draft.draft : null } })
      })
      .catch((caught: Error) => {
        if (caught.name !== 'AbortError') setFailure(caught.message)
      })
    return () => controller.abort()
  }, [id, revision, attempt])
  return { loaded: loaded?.id === id ? loaded.value : null, failure }
}

function Shell({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex h-svh min-h-0 flex-col bg-background">
      <DetailBar title={title} dirty={false} />
      {children}
    </div>
  )
}

export function EffectPage({ view, revision }: { view: EffectView; revision: number }) {
  const copy = useCopy(effectPageCopy)

  const [attempt, setAttempt] = useState(0)
  const { loaded, failure } = useLoaded(view.id, revision, attempt)
  const retry = () => setAttempt((n) => n + 1)
  if (!loaded)
    return (
      <Shell title={copy.effect}>
        {failure ? (
          <AreaFailure title={copy.loadFailed} error={failure} onRetry={retry} />
        ) : (
          <AreaWait title={copy.loading} />
        )}
      </Shell>
    )
  if (loaded.effect) return <SavedEffect view={view} effect={loaded.effect} onChanged={retry} />
  if (loaded.draft) return <NewDraft view={view} draft={loaded.draft} onChanged={retry} />
  return (
    <Shell title={copy.effect}>
      <AreaFailure title={copy.notFound} error={copy.notFoundHint} />
    </Shell>
  )
}

function ContentTabs({
  view,
  id,
  state,
  which,
  stamp,
  description,
  history,
}: {
  view: EffectView
  id: string
  state: EffectState
  which: EffectWhich
  stamp: string | number
  description: ReactNode
  history?: ReactNode
}) {
  const copy = useCopy(effectPageCopy)

  const originals = useMemo(
    () => effectFiles(id, 'originals', state.originals, which, stamp),
    [id, state, which, stamp],
  )
  const code = useMemo(() => effectFiles(id, 'files', state.files, which, stamp), [id, state, which, stamp])
  const show = (tab: EffectTab, file: string | null = null) =>
    void navigate(effectView(id, tab, file, view.version), { replace: true, force: true })
  return (
    <Tabs value={view.tab} onValueChange={(tab) => show(tab as EffectTab)} className="gap-4">
      <TabsList variant="underline" aria-label={copy.contents} className="-ms-2" data-effect-tabs>
        <TabsTab value="description" className="grow-0 gap-1.5" data-tab="description">
          <TabLabel name={copy.description} />
        </TabsTab>
        <TabsTab value="originals" className="grow-0 gap-1.5" data-tab="originals">
          <TabLabel name={copy.originals} count={state.originals.length} />
        </TabsTab>
        <TabsTab value="code" className="grow-0 gap-1.5" data-tab="code">
          <TabLabel name={copy.code} count={state.files.length} />
        </TabsTab>
        {history ? (
          <TabsTab value="history" className="grow-0 gap-1.5" data-tab="history">
            <TabLabel name={copy.history} />
          </TabsTab>
        ) : null}
      </TabsList>
      <TabsPanel value="description">{description}</TabsPanel>
      <TabsPanel value="originals">
        {view.tab === 'originals' ? (
          <div className="flex min-w-0 flex-col gap-4">
            <Links links={state.links} />
            <MaterialsTab source={originals} selected={view.file} onOpen={(path) => show('originals', path)} />
          </div>
        ) : null}
      </TabsPanel>
      <TabsPanel value="code">
        {view.tab === 'code' ? (
          state.files.length ? (
            <MaterialsTab source={code} selected={view.file} onOpen={(path) => show('code', path)} />
          ) : (
            <p className="text-muted-foreground text-sm">
              {state.unbuildable ? copy.descriptionOnly(state.unbuildable) : copy.noCode}
            </p>
          )
        ) : null}
      </TabsPanel>
      {history ? <TabsPanel value="history">{view.tab === 'history' ? history : null}</TabsPanel> : null}
    </Tabs>
  )
}

const DESCRIPTION_GRID =
  'grid grid-cols-[minmax(0,1fr)] items-start gap-6 @min-[56rem]:grid-cols-[minmax(0,1fr)_minmax(14rem,20rem)] @min-[100rem]:grid-cols-[minmax(0,1fr)_30rem]'

function NewDraft({ view, draft, onChanged }: { view: EffectView; draft: EffectDraftDetail; onChanged: () => void }) {
  const copy = useCopy(effectPageCopy)

  const state = useEffectThread(draft)
  const broken = draft.thread !== null && isCurationBroken(state)
  const which: EffectWhich = { draft: true }
  return (
    <div className="flex h-svh min-h-0 flex-col bg-background" data-effect-draft-page>
      <DetailBar title={draft.name} dirty={false} status={<CuratingBadge broken={broken} />} />
      <ScrollArea className="min-h-0 flex-1">
        <div className="@container flex flex-col gap-4 p-4">
          <div className="max-w-300">
            <EffectCuratingBanner
              draft={draft}
              state={state}
              onChanged={onChanged}
              onDiscarded={() => void backToList({ force: true, gone: true })}
            />
          </div>
          <ContentTabs
            view={view}
            id={draft.id}
            state={draft.state}
            which={which}
            stamp={draft.updatedAt}
            description={
              <div className={DESCRIPTION_GRID}>
                <div className="flex min-w-0 flex-col gap-2">
                  <h2 className="font-medium text-sm">{copy.draftDescription}</h2>
                  {draft.state.description ? (
                    <p className="whitespace-pre-wrap text-sm leading-6 wrap-anywhere" data-draft-description>
                      {draft.state.description}
                    </p>
                  ) : (
                    <p className="text-muted-foreground text-sm">{copy.notWritten}</p>
                  )}
                </div>
                <Side id={draft.id} state={draft.state} which={which} stamp={draft.updatedAt} />
              </div>
            }
          />
        </div>
      </ScrollArea>
    </div>
  )
}

function textOf(effect: EffectDetail): Text {
  return { name: effect.state.name, description: effect.state.description }
}

function SavedEffect({ view, effect, onChanged }: { view: EffectView; effect: EffectDetail; onChanged: () => void }) {
  const copy = useCopy(effectPageCopy)

  const { id } = effect
  const kept = keptKey('effect', id)
  const [text, setText] = useState<{ base: number; value: Text }>(() => {
    const restored = keptOf<{ base: number; value: Text }>(kept)
    return restored?.base === effect.version ? restored : { base: effect.version, value: textOf(effect) }
  })
  const [busy, setBusy] = useState<Busy | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [restoring, setRestoring] = useState<number | null>(null)
  const [restoreError, setRestoreError] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)
  const typed = useRef(text.value.name !== effect.state.name || text.value.description !== effect.state.description)
  const thread = useEffectThread(effect.revising)
  const revising = effect.revising && !effect.deleted ? effect.revising : null

  const saved = textOf(effect)
  const dirty = text.value.name !== saved.name || text.value.description !== saved.description
  const newer = text.base !== effect.version
  useEffect(() => {
    if (!typed.current || !dirty) {
      typed.current = false
      setText({ base: effect.version, value: textOf(effect) })
    }
  }, [effect, dirty])
  useUnsaved(dirty && !effect.deleted, { key: kept, value: text })

  const change = (value: Text) => {
    typed.current = true
    setText({ ...text, value })
  }
  const finish = (result: EffectResult, prefix: string, fail: (text: string | null) => void) => {
    if (!result.ok) {
      fail(copy.prefixError(prefix, result.error))
      return false
    }
    typed.current = false
    setText({ base: result.effect.version, value: textOf(result.effect) })
    onChanged()
    return true
  }
  const save = () => {
    setBusy('save')
    setError(null)
    saveEffect(id, { ...text.value, version: text.base })
      .then((result) => {
        if (finish(result, copy.saveFailed, setError))
          toastManager.add({ type: 'success', title: copy.savedAs(result.ok ? result.effect.version : '') })
      })
      .catch((caught: Error) => setError(copy.saveFailedWhy(caught.message)))
      .finally(() => setBusy(null))
  }
  const restore = (to: number) => {
    setBusy('restore')
    setRestoreError(null)
    restoreEffect(id, to, effect.version)
      .then((result) => {
        if (!finish(result, copy.restoreFailed, setRestoreError)) return
        setRestoring(null)
        toastManager.add({ type: 'success', title: copy.restoredTo(to) })
        void navigate(effectView(id, 'history'), { replace: true, force: true })
      })
      .catch((caught: Error) => setRestoreError(copy.restoreFailedWhy(caught.message)))
      .finally(() => setBusy(null))
  }
  const revise = () => {
    setBusy('revise')
    reviseEffect(id)
      .then((result) => {
        if (!result.ok) throw new Error(result.error)
        return handEffectToAssistant(result.draft)
      })
      .then((next) => {
        toastManager.add({ type: 'success', title: copy.handedAdjust, description: next.thread?.title })
        onChanged()
      })
      .catch((caught: Error) => {
        toastManager.add({ type: 'error', title: copy.handFailed, description: caught.message })
        onChanged()
      })
      .finally(() => setBusy(null))
  }

  const reviseReason = !embedded
    ? NOT_EMBEDDED()
    : effect.deleted
      ? copy.deleted
      : revising
        ? copy.adjusting
        : dirty
          ? copy.unsaved
          : null
  const lockReason = effect.deleted ? copy.deleted : revising ? copy.agentAdjusting : null
  const restoreReason = lockReason ?? (dirty ? copy.unsaved : null)
  const nameProblem = !text.value.name.trim() ? copy.nameEmpty : null
  const which: EffectWhich = { version: null }

  return (
    <div className="flex h-svh min-h-0 flex-col bg-background" data-effect-page={effect.version}>
      <DetailBar
        title={effect.state.name}
        dirty={dirty}
        status={revising ? <CuratingBadge broken={revising.thread !== null && isCurationBroken(thread)} /> : null}
      >
        {effect.deleted ? null : (
          <Button
            size="sm"
            loading={busy === 'save'}
            disabled={!dirty || busy !== null || nameProblem !== null || lockReason !== null}
            onClick={save}
            data-save
          >
            {copy.save}
          </Button>
        )}
        <Menu>
          <MenuTrigger render={<Button size="icon-sm" variant="ghost" aria-label={copy.more} className="-me-1.5" />}>
            <Ellipsis />
          </MenuTrigger>
          <MenuPopup align="end">
            <MenuItem
              disabled={effect.state.unbuildable !== null}
              onClick={() => openDemo({ id, name: effect.state.name, thread: revising?.thread ?? null }, false)}
              data-menu-demo
            >
              <Clapperboard />
              <span className="flex min-w-0 flex-col">
                {copy.watchDemo}
                {IN_CONVERSATION ? null : <span className="text-muted-foreground text-xs">{copy.openInPanel}</span>}
              </span>
            </MenuItem>
            {effect.deleted ? null : (
              <>
                <MenuSeparator />
                <MenuItem disabled={reviseReason !== null || busy !== null} onClick={revise} data-menu-revise>
                  <Sparkles />
                  <span className="flex min-w-0 flex-col">
                    {copy.askAdjust}
                    {reviseReason ? <span className="text-muted-foreground text-xs">{reviseReason}</span> : null}
                  </span>
                </MenuItem>
                <MenuSeparator />
                <MenuItem variant="destructive" onClick={() => setDeleting(true)} data-menu-delete>
                  <Trash2 />
                  {copy.remove}
                </MenuItem>
              </>
            )}
          </MenuPopup>
        </Menu>
      </DetailBar>
      <ScrollArea className="min-h-0 flex-1">
        <div className="@container flex flex-col gap-4 p-4">
          <div className="flex max-w-300 flex-col gap-4 empty:hidden">
            {effect.deleted ? (
              <Alert data-deleted>
                <Info />
                <AlertTitle className="font-normal">{copy.deletedReadOnly}</AlertTitle>
              </Alert>
            ) : null}
            {newer && dirty ? (
              <Alert variant="warning" data-conflict>
                <TriangleAlert />
                <AlertTitle className="font-normal">{copy.changedElsewhere}</AlertTitle>
                <AlertAction>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      typed.current = false
                      setText({ base: effect.version, value: textOf(effect) })
                    }}
                    data-load-newer
                  >
                    {copy.loadLatest}
                  </Button>
                </AlertAction>
              </Alert>
            ) : (
              <ErrorAlert text={error} />
            )}
            {revising ? (
              <EffectCuratingBanner
                draft={revising}
                state={thread}
                onChanged={onChanged}
                onDiscarded={() => {
                  toastManager.add({
                    type: 'success',
                    title: copy.adjustDiscarded,
                    description: copy.keepVersion(effect.version),
                  })
                  onChanged()
                }}
              />
            ) : null}
          </div>
          <ContentTabs
            view={view}
            id={id}
            state={effect.state}
            which={which}
            stamp={effect.version}
            description={
              <div className={DESCRIPTION_GRID}>
                <div className="flex min-w-0 flex-col gap-4">
                  <Field className="items-stretch">
                    <FieldLabel>{copy.name}</FieldLabel>
                    <Input
                      value={text.value.name}
                      readOnly={lockReason !== null || busy === 'save'}
                      maxLength={EFFECT_NAME_LIMIT}
                      aria-invalid={nameProblem ? true : undefined}
                      autoComplete="off"
                      onChange={(event) => change({ ...text.value, name: event.currentTarget.value })}
                      data-effect-name
                    />
                  </Field>
                  <Field className="items-stretch">
                    <FieldLabel>{copy.description}</FieldLabel>
                    <Textarea
                      value={text.value.description}
                      readOnly={lockReason !== null || busy === 'save'}
                      maxLength={EFFECT_DESCRIPTION_LIMIT}
                      className="[&_textarea]:min-h-96 [&_textarea]:resize-y [&_textarea]:leading-6"
                      onChange={(event) => change({ ...text.value, description: event.currentTarget.value })}
                      data-effect-description
                    />
                    {lockReason ? <FieldDescription>{lockReason}</FieldDescription> : null}
                  </Field>
                </div>
                <Side id={id} state={effect.state} which={which} stamp={effect.version} />
              </div>
            }
            history={
              <EffectHistory
                effectId={id}
                latest={effect.version}
                selected={view.version}
                restoreReason={restoreReason}
                onSelect={(version) => void navigate(effectView(id, 'history', null, version), { force: true })}
                onRestore={(version) => {
                  setRestoreError(null)
                  setRestoring(version)
                }}
              />
            }
          />
        </div>
      </ScrollArea>
      <RestoreDialog
        target={restoring}
        latest={effect.version}
        busy={busy === 'restore'}
        error={restoreError}
        onOpenChange={(open) => !open && setRestoring(null)}
        onConfirm={restore}
      />
      <DeleteEffectDialog effect={effect} open={deleting} onOpenChange={setDeleting} />
    </div>
  )
}
