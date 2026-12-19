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
import { Badge } from '@dfs/ui/components/ui/badge'
import { Button } from '@dfs/ui/components/ui/button'
import { ScrollArea } from '@dfs/ui/components/ui/scroll-area'
import { Tabs, TabsList, TabsPanel, TabsTab } from '@dfs/ui/components/ui/tabs'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { useCopy } from '@dfs/ui/lib/language'
import { MessageSquare, Sparkles, Trash2, TriangleAlert } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { abandonDraft, draftCoverUrl, fetchCurationThread, fetchDraft, setDraftThread } from '@/lib/api'
import { delegateInHost, isHostVisible, openLinkInHost, useHostModal } from '@/lib/host'
import { backToList, navigate, type StyleTab, type StyleView, styleView } from '@/lib/view-state'
import type { CurationThreadState, DraftBrief, DraftDetail } from '../../../shared/api'
import { formatBytes } from '../../../shared/bytes'
import { curatingCopy } from '../copy/library/curating'
import { AreaFailure, AreaWait } from './area'
import { curatingTitle, isCurationBroken, THREAD_POLL_MS } from './curating-state'
import { CurationList } from './curation'
import { DetailBar } from './detail-bar'
import { ErrorAlert } from './error-alert'
import { draftFiles } from './file-source'
import { curationHandoff } from './hand-off'
import { MaterialsTab } from './materials'

export const CURATING_LABEL = (): string => copyOf(curatingCopy).curating
export const CURATION_BROKEN_LABEL = (): string => copyOf(curatingCopy).broken
const DRAFT_TABS = ['originals', 'materials', 'curation'] as const
type DraftTab = (typeof DRAFT_TABS)[number]

export function useCurationThread(draft: Pick<DraftBrief, 'id' | 'thread'>) {
  const draftId = draft.id
  const key = draft.thread ? `${draftId}:${draft.thread.id}` : null
  const [checked, setChecked] = useState<{ key: string; state: CurationThreadState | null } | null>(null)
  useEffect(() => {
    if (!key) return
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    const check = () => {
      if (!isHostVisible()) {
        timer = setTimeout(check, THREAD_POLL_MS)
        return
      }
      fetchCurationThread(draftId, controller.signal)
        .then((result) => setChecked({ key, state: result.ok ? result.state : null }))
        .catch(() => undefined)
        .finally(() => {
          if (!controller.signal.aborted) timer = setTimeout(check, THREAD_POLL_MS)
        })
    }
    check()
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [draftId, key])
  return checked?.key === key ? checked.state : null
}

export async function handToAssistant(draft: DraftDetail, resume = false) {
  const thread = await delegateInHost(curationHandoff(draft, resume))
  const saved = await setDraftThread(draft.id, { id: thread.threadId, title: thread.title, link: thread.link })
  if (!saved.ok) throw new Error(saved.error)
  return saved.draft
}

export async function startCuration(draft: DraftDetail) {
  try {
    return await handToAssistant(draft)
  } catch (caught) {
    await abandonDraft(draft.id).catch(() => undefined)
    throw caught
  }
}

function AbandonDialog({
  draft,
  open,
  onOpenChange,
  onAbandoned,
}: {
  draft: DraftBrief
  open: boolean
  onOpenChange: (open: boolean) => void
  onAbandoned: () => void
}) {
  const copy = useCopy(curatingCopy)

  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useHostModal(open, (reason) => {
    if (reason === 'escape' && !busy) onOpenChange(false)
  })
  const confirm = () => {
    setBusy(true)
    setError(null)
    abandonDraft(draft.id)
      .then((result) => {
        if (!result.ok) return setError(copy.discardDone)
        onOpenChange(false)
        onAbandoned()
      })
      .catch((caught: Error) => setError(copy.discardFailed(caught.message)))
      .finally(() => setBusy(false))
  }
  return (
    <AlertDialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <AlertDialogPopup data-abandon-dialog={draft.kind}>
        <AlertDialogHeader>
          <AlertDialogTitle className="text-lg leading-7">
            {copy.discardTitle}
            {draft.name}
            {copy.discardTitleEnd}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {draft.kind === 'import' ? copy.discardNew : copy.discardPackage(draft.base)}
          </AlertDialogDescription>
          <ErrorAlert text={error} />
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogClose render={<Button variant="ghost" />}>{copy.cancel}</AlertDialogClose>
          <Button variant="destructive" loading={busy} onClick={confirm} data-confirm-abandon>
            {copy.discard}
          </Button>
        </AlertDialogFooter>
      </AlertDialogPopup>
    </AlertDialog>
  )
}

export function CuratingBanner({
  draft,
  state,
  onAbandoned,
  onChanged,
}: {
  draft: DraftBrief
  state: CurationThreadState | null
  onAbandoned: () => void
  onChanged: () => void
}) {
  const copy = useCopy(curatingCopy)

  const [busy, setBusy] = useState(false)
  const [abandoning, setAbandoning] = useState(false)
  const thread = draft.thread
  const hand = () => {
    setBusy(true)
    fetchDraft(draft.id)
      .then((result) => {
        if (!result.ok) throw new Error(result.error)
        return handToAssistant(result.draft, thread !== null)
      })
      .then((next) => {
        toastManager.add({ type: 'success', title: copy.handed(next.thread?.title ?? '') })
        onChanged()
      })
      .catch((caught: Error) =>
        toastManager.add({ type: 'error', title: copy.handFailed, description: caught.message }),
      )
      .finally(() => setBusy(false))
  }
  const open = () => {
    if (!thread) return
    openLinkInHost(thread.link).catch((caught: Error) =>
      toastManager.add({ type: 'error', title: copy.openChatFailed, description: caught.message }),
    )
  }
  const broken = thread !== null && isCurationBroken(state)
  return (
    <Alert variant={broken ? 'warning' : 'info'} data-curating={draft.kind} data-curating-broken={broken || undefined}>
      {broken ? <TriangleAlert /> : <Sparkles />}
      <AlertTitle className="font-normal wrap-anywhere">{curatingTitle(draft, state)}</AlertTitle>
      <AlertAction className="flex-wrap">
        {thread && state !== 'gone' ? (
          <Button size="sm" variant="outline" onClick={open} data-curating-open>
            <MessageSquare />
            {copy.openChat}
          </Button>
        ) : null}
        <Button size="sm" variant={broken ? 'default' : 'outline'} loading={busy} onClick={hand} data-curating-hand>
          <Sparkles />
          {thread ? copy.handAgain : copy.hand}
        </Button>
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => setAbandoning(true)} data-curating-abandon>
          <Trash2 />
          {copy.discard}
        </Button>
      </AlertAction>
      <AbandonDialog draft={draft} open={abandoning} onOpenChange={setAbandoning} onAbandoned={onAbandoned} />
    </Alert>
  )
}

export function CuratingBadge({ broken = false }: { broken?: boolean }) {
  return (
    <Badge
      variant={broken ? 'warning' : 'info'}
      className="shrink-0"
      data-curating-badge={broken ? 'broken' : 'working'}
    >
      {broken ? CURATION_BROKEN_LABEL() : CURATING_LABEL()}
    </Badge>
  )
}

function Fact({ label, children }: { label: string; children: string }) {
  return (
    <div className="flex min-w-0 gap-2 text-sm">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 wrap-anywhere">{children}</dd>
    </div>
  )
}

function tabOf(tab: StyleTab): DraftTab {
  return DRAFT_TABS.find((item) => item === tab) ?? 'originals'
}

export function DraftPage({ view, revision }: { view: StyleView; revision: number }) {
  const copy = useCopy(curatingCopy)

  const { id } = view
  const [draft, setDraft] = useState<DraftDetail | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    void revision
    void attempt
    const controller = new AbortController()
    fetchDraft(id, controller.signal)
      .then((result) => {
        if (result.ok) {
          setDraft(result.draft)
          setFailure(null)
        } else setFailure(result.error)
      })
      .catch((caught: Error) => {
        if (caught.name !== 'AbortError') setFailure(caught.message)
      })
    return () => controller.abort()
  }, [id, revision, attempt])

  const stamp = draft?.updatedAt ?? 0
  const curation = useCurationThread({ id, thread: draft?.thread ?? null })
  const originals = useMemo(() => draftFiles(id, 'originals', stamp), [id, stamp])
  const materials = useMemo(() => draftFiles(id, 'materials', stamp), [id, stamp])

  if (!draft) {
    return (
      <div className="flex h-svh min-h-0 flex-col bg-background">
        <DetailBar title={copy.style} dirty={false} />
        {failure ? (
          <AreaFailure title={copy.loadFailed} error={failure} onRetry={() => setAttempt((n) => n + 1)} />
        ) : (
          <AreaWait title={copy.loading} />
        )}
      </div>
    )
  }

  const tab = tabOf(view.tab)
  const show = (next: DraftTab, file = view.file) =>
    void navigate(styleView(id, next, file, null, null), { replace: true, force: true })
  const used = draft.usage.length
  return (
    <div className="flex h-svh min-h-0 flex-col bg-background" data-draft-page={draft.kind}>
      <DetailBar
        title={draft.name}
        dirty={false}
        status={<CuratingBadge broken={draft.thread !== null && isCurationBroken(curation)} />}
      />
      <ScrollArea className="min-h-0 flex-1">
        <div className="@container flex flex-col gap-4 p-4">
          <div className="flex max-w-300 flex-col gap-4">
            <CuratingBanner
              draft={draft}
              state={curation}
              onChanged={() => setAttempt((n) => n + 1)}
              onAbandoned={() => void backToList({ force: true, gone: true })}
            />
            <div className="grid grid-cols-[minmax(0,8rem)_minmax(0,1fr)] items-start gap-4 min-[40rem]:grid-cols-[14rem_minmax(0,1fr)]">
              <div className="flex aspect-video w-full items-center justify-center overflow-hidden rounded-xl border bg-muted">
                {draft.cover ? (
                  <img src={draftCoverUrl(id, stamp)} alt={copy.cover} className="size-full object-contain" />
                ) : (
                  <Sparkles className="size-6 text-muted-foreground/64" aria-hidden="true" />
                )}
              </div>
              <dl className="m-0 flex min-w-0 flex-col gap-1.5" data-draft-facts>
                <Fact label={copy.source}>{draft.source}</Fact>
                <Fact label={copy.originals}>
                  {copy.filesBytes(draft.originals.files, formatBytes(draft.originals.bytes))}
                </Fact>
                <Fact label={copy.draftMaterials}>
                  {copy.filesBytes(draft.materials.files, formatBytes(draft.materials.bytes))}
                </Fact>
                <Fact label={copy.usage}>{used ? copy.sectionsWritten(used) : copy.notWritten}</Fact>
                <Fact label={copy.examples}>{draft.examples ? copy.exampleCount(draft.examples) : copy.notPicked}</Fact>
              </dl>
            </div>
          </div>
          <Tabs value={tab} onValueChange={(next) => show(next as DraftTab, null)} className="gap-4">
            <TabsList variant="underline" aria-label={copy.contents} className="-ms-2" data-style-tabs>
              <TabsTab value="originals" className="grow-0 gap-1.5" data-tab="originals">
                {copy.originals}
                <span className="text-muted-foreground text-xs tabular-nums">{draft.originals.files}</span>
              </TabsTab>
              <TabsTab value="materials" className="grow-0 gap-1.5" data-tab="materials">
                {copy.draftMaterials}
                <span className="text-muted-foreground text-xs tabular-nums">{draft.materials.files}</span>
              </TabsTab>
              <TabsTab value="curation" className="grow-0 gap-1.5" data-tab="curation">
                {copy.record}
                {draft.record.entries.length ? (
                  <span className="text-muted-foreground text-xs tabular-nums">{draft.record.entries.length}</span>
                ) : null}
              </TabsTab>
            </TabsList>
            <TabsPanel value="originals">
              {tab === 'originals' ? (
                <MaterialsTab source={originals} selected={view.file} onOpen={(path) => show('originals', path)} />
              ) : null}
            </TabsPanel>
            <TabsPanel value="materials">
              {tab === 'materials' ? (
                <MaterialsTab source={materials} selected={view.file} onOpen={(path) => show('materials', path)} />
              ) : null}
            </TabsPanel>
            <TabsPanel value="curation">
              {tab === 'curation' ? (
                <CurationList
                  record={draft.record}
                  mentions={[]}
                  originals={originals}
                  materials={materials}
                  sectionName={(section) => section}
                  onShow={(side, path) => show(side, path)}
                />
              ) : null}
            </TabsPanel>
          </Tabs>
        </div>
      </ScrollArea>
    </div>
  )
}
