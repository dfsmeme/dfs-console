import { copyOf, localized, STYLE_NAME_LIMIT } from '@dfs/contracts'
import { Alert, AlertAction, AlertTitle } from '@dfs/ui/components/ui/alert'
import { Button } from '@dfs/ui/components/ui/button'
import { Field, FieldDescription, FieldLabel } from '@dfs/ui/components/ui/field'
import { Input } from '@dfs/ui/components/ui/input'
import { Menu, MenuItem, MenuLinkItem, MenuPopup, MenuSeparator, MenuTrigger } from '@dfs/ui/components/ui/menu'
import { ScrollArea } from '@dfs/ui/components/ui/scroll-area'
import { Switch } from '@dfs/ui/components/ui/switch'
import { Tabs, TabsList, TabsPanel, TabsTab } from '@dfs/ui/components/ui/tabs'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { Tooltip, TooltipPopup, TooltipTrigger } from '@dfs/ui/components/ui/tooltip'
import { useCopy } from '@dfs/ui/lib/language'
import { ClipboardCopy, Copy, Download, Ellipsis, FileUp, Info, Sparkles, Trash2, TriangleAlert } from 'lucide-react'
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  addExample,
  coverUrl,
  dropCover,
  dropExample,
  exportUrl,
  fetchStyle,
  restoreVersion,
  revertEntry,
  saveCover,
  saveStyle,
} from '@/lib/api'
import { composeInHost, embedded } from '@/lib/host'
import { backToList, navigate, opensAsPage, type StyleTab, type StyleView, styleView } from '@/lib/view-state'
import { type CurationEntry, type CurationMention, EXAMPLE_BYTES_LIMIT, type StyleResult } from '../../../shared/api'
import { sectionList } from '../../../shared/sections'
import { stylePageCopy } from '../copy/library/style-page'
import { AreaFailure, AreaWait } from './area'
import { CoverField, fileProblem } from './cover-field'
import { CuratingBadge, CuratingBanner, DraftPage, useCurationThread } from './curating'
import { isCurationBroken } from './curating-state'
import { RevertDialog, StyleCuration } from './curation'
import { DeleteItemsDialog } from './delete-items-dialog'
import { DetailBar } from './detail-bar'
import { RestoreDialog } from './dialogs'
import { canSave, type Draft, draftOf, type Loaded, lookOf, nameProblem, receive, sameDraft, updateBody } from './draft'
import { ErrorAlert } from './error-alert'
import { ExampleRail } from './example-rail'
import { ExamplesTab } from './examples'
import { styleFiles } from './file-source'
import { CHECK_LABEL, checkHandoff, DRAFT_LABEL, HANDED_OFF_TITLE, usageHandoff } from './hand-off'
import { HistoryTab } from './history'
import { copyAsNew, copyLook } from './item-actions'
import { MaterialsTab } from './materials'
import { PackageDialog } from './package-dialog'
import { ProposalsTab, useProposals } from './proposals'
import { SHOWN_COVER_NOTES, ShownCover } from './shown-cover'
import { UsageTab } from './usage'
import { useStages } from './use-stages'
import { keptKey, keptOf, useUnsaved } from './use-unsaved'

const IN_CONVERSATION = embedded && !opensAsPage(embedded, window.location.search)
const NOT_IN_CONVERSATION = (): string => copyOf(stylePageCopy).needPanel
const EXAMPLE_NOT_MEDIA = (): string => copyOf(stylePageCopy).exampleNotMedia
const EXAMPLE_TOO_BIG = (): string => copyOf(stylePageCopy).exampleTooBig(EXAMPLE_BYTES_LIMIT / 1_000_000)

type Busy = 'save' | 'cover' | 'examples' | 'copy' | 'draft' | 'restore' | 'revert'
type Reverting = { entry: CurationEntry; mention: CurationMention | undefined }
export function exampleFileProblem(file: { type: string; size: number }) {
  if (!/^(image|video|audio)\//.test(file.type)) return EXAMPLE_NOT_MEDIA()
  return file.size > EXAMPLE_BYTES_LIMIT ? EXAMPLE_TOO_BIG() : null
}

function TabLabel({ name, count }: { name: string; count?: number }) {
  return (
    <>
      {name}
      {count ? <span className="text-muted-foreground text-xs tabular-nums">{count}</span> : null}
    </>
  )
}

function Header({
  cover,
  draft,
  readOnly,
  onChange,
}: {
  cover: ReactNode
  draft: Draft
  readOnly: boolean
  onChange: (draft: Draft) => void
}) {
  const tx = useCopy(stylePageCopy)

  const problem = nameProblem(draft.name)
  return (
    <div className="grid grid-cols-[minmax(0,8rem)_minmax(0,1fr)] items-start gap-4 min-[40rem]:grid-cols-[14rem_minmax(0,1fr)]">
      {cover}
      <div className="flex min-w-0 max-w-xl flex-col gap-3">
        <Field className="items-stretch">
          <FieldLabel>{tx.name}</FieldLabel>
          <Input
            value={draft.name}
            readOnly={readOnly}
            maxLength={STYLE_NAME_LIMIT}
            aria-invalid={problem || !draft.name.trim() ? true : undefined}
            autoComplete="off"
            onChange={(event) => onChange({ ...draft, name: event.currentTarget.value })}
            data-style-name
          />
          {problem ? <FieldDescription className="text-destructive-foreground">{problem}</FieldDescription> : null}
        </Field>
        <Field>
          <FieldLabel>
            <Switch
              checked={draft.brand}
              disabled={readOnly}
              onCheckedChange={(brand) => onChange({ ...draft, brand })}
              data-style-brand
            />
            {tx.brand}
          </FieldLabel>
        </Field>
      </div>
    </div>
  )
}

interface KeptStyle {
  version: number
  draft: Loaded['draft']
}

function withKept(current: Loaded | null, next: Loaded, kept: KeptStyle | null): Loaded {
  return !current && kept?.version === next.base.version ? { ...next, draft: kept.draft } : next
}

export function StylePage({ view, revision }: { view: StyleView; revision: number }) {
  const tx = useCopy(stylePageCopy)

  const { id } = view
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [missing, setMissing] = useState(false)
  const [curating, setCurating] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [busy, setBusy] = useState<Busy | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [coverError, setCoverError] = useState<string | null>(null)
  const [examplesError, setExamplesError] = useState<string | null>(null)
  const [progress, setProgress] = useState<number | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [packaging, setPackaging] = useState(false)
  const [restoring, setRestoring] = useState<number | null>(null)
  const [restoreError, setRestoreError] = useState<string | null>(null)
  const [reverting, setReverting] = useState<Reverting | null>(null)
  const [focused, setFocused] = useState<string | null>(null)
  const [revertError, setRevertError] = useState<string | null>(null)
  const stages = useStages()
  const proposals = useProposals({ style: id }, revision)
  const working = useRef(false)
  const kept = keptKey('style', id)
  const keptStyle = useRef<KeptStyle | null>(null)

  useEffect(() => {
    void revision
    void attempt
    keptStyle.current ??= keptOf<KeptStyle>(kept)
    const controller = new AbortController()
    fetchStyle(id, controller.signal)
      .then((result) => {
        setFailure(null)
        setMissing(!result.ok && result.reason !== 'curating')
        setCurating(!result.ok && result.reason === 'curating')
        if (result.ok && !working.current)
          setLoaded((current) => withKept(current, receive(current, result.style), keptStyle.current))
      })
      .catch((caught: Error) => {
        if (caught.name !== 'AbortError') setFailure(caught.message)
      })
    return () => controller.abort()
  }, [id, kept, revision, attempt])

  const stamp = loaded?.base.version ?? 0
  const originals = useMemo(() => styleFiles(id, 'originals', stamp), [id, stamp])
  const materials = useMemo(() => styleFiles(id, 'materials', stamp), [id, stamp])
  const deleted = loaded?.base.deleted || loaded?.newer?.deleted || false
  const dirty = Boolean(loaded && !deleted && !sameDraft(loaded.draft, draftOf(loaded.base)))
  useUnsaved(dirty, loaded ? { key: kept, value: { version: loaded.base.version, draft: loaded.draft } } : undefined)
  const packageDraft = loaded && !deleted ? loaded.base.draft : null
  const curation = useCurationThread({ id, thread: packageDraft?.thread ?? null })
  const curationBroken = packageDraft?.thread ? isCurationBroken(curation) : false

  const run = useCallback(
    async (kind: Busy, send: () => Promise<StyleResult>, fail: (text: string | null) => void, prefix: string) => {
      working.current = true
      setBusy(kind)
      fail(null)
      try {
        const result = await send()
        if (result.ok) setLoaded((current) => receive(current, result.style))
        else if (result.reason === 'stale') setLoaded((current) => receive(current, result.current))
        if (!result.ok) fail(tx.prefixError(prefix, result.error))
        return result.ok
      } catch (caught) {
        fail((caught as Error).message)
        return false
      } finally {
        working.current = false
        setBusy(null)
        setProgress(null)
        setAttempt((n) => n + 1)
      }
    },
    [tx.prefixError],
  )

  if (!loaded && curating) return <DraftPage view={view} revision={revision + attempt} />
  if (!loaded) {
    return (
      <div className="flex h-svh min-h-0 flex-col bg-background">
        <DetailBar title={tx.style} dirty={false} />
        {missing ? (
          <AreaFailure title={tx.notFound} error={tx.badId} />
        ) : failure ? (
          <AreaFailure title={tx.loadFailed} error={failure} onRetry={() => setAttempt((n) => n + 1)} />
        ) : (
          <AreaWait title={tx.loading} />
        )}
      </div>
    )
  }

  const { base, draft, newer } = loaded
  const conflict = newer !== null && !deleted
  const locked = deleted || conflict
  const lockReason = deleted ? tx.deleted : conflict ? tx.changedElsewhere : null
  const present = [
    ...Object.keys(base.sections),
    ...Object.keys(draft.sections),
    ...base.examples.flatMap((example) => (example.section ? [example.section] : [])),
  ]
  const sections = sectionList(stages?.stages ?? [], present)
  const sectionName = (section: string) => localized(sections.find((item) => item.id === section)?.name ?? section)
  const waiting = proposals.proposals?.filter((proposal) => proposal.status === 'pending').length ?? 0
  const exampleCounts: Record<string, number> = {}
  for (const example of base.examples) {
    const section = draft.examples[example.id]?.section ?? example.section
    if (section) exampleCounts[section] = (exampleCounts[section] ?? 0) + 1
  }
  const draftReason = !IN_CONVERSATION
    ? NOT_IN_CONVERSATION()
    : dirty
      ? tx.unsaved
      : conflict
        ? tx.changedElsewhere
        : null

  const latest = (newer ?? base).version
  const change = (next: Draft) => setLoaded((current) => current && { ...current, draft: next })
  const show = (tab: StyleTab, file = view.file) =>
    void navigate(styleView(id, tab, file, view.version, view.against), { replace: true, force: true })
  const showVersion = (version: number | null, against: number | null) =>
    void navigate(styleView(id, 'history', view.file, version, against), { force: true })
  const save = () => run('save', () => saveStyle(id, updateBody(draft, base)), setError, tx.saveFailed)

  const pickCover = (file: File) => {
    const problem = fileProblem(file)
    if (problem) return setCoverError(problem)
    void run('cover', () => saveCover(id, file, base.version), setCoverError, tx.changeFailed)
  }

  const addExamples = (files: File[]) => {
    const problem = files.map(exampleFileProblem).find(Boolean)
    if (problem) return setExamplesError(problem)
    const send = async (): Promise<StyleResult> => {
      let version = base.version
      let last: StyleResult = { ok: false, reason: 'invalid', error: EXAMPLE_NOT_MEDIA() }
      for (const [at, file] of files.entries()) {
        last = await addExample(id, file, version, (share) => setProgress((at + share) / files.length))
        if (!last.ok) return last
        version = last.style.version
      }
      return last
    }
    setProgress(0)
    void run('examples', send, setExamplesError, tx.addFailed)
  }

  const handOff = (card: ReturnType<typeof usageHandoff>) => {
    setBusy('draft')
    composeInHost(card)
      .then(() => toastManager.add({ type: 'success', title: HANDED_OFF_TITLE() }))
      .catch((caught: Error) => toastManager.add({ type: 'error', title: tx.handFailed, description: caught.message }))
      .finally(() => setBusy(null))
  }
  const askDraft = () => handOff(usageHandoff(base, sections))
  const askCheck = (style = base) => handOff(checkHandoff(style, sections))

  const revert = ({ entry }: Reverting) =>
    void run('revert', () => revertEntry(id, entry.id, base.version), setRevertError, tx.restoreFailed).then((ok) => {
      if (!ok) return
      setReverting(null)
      toastManager.add({ type: 'success', title: tx.restored, description: tx.savedAs(latest + 1) })
    })
  const packageReason = base.draft ? tx.curatingNew : null
  const revertReason = locked ? lockReason : dirty ? tx.unsaved : base.draft ? tx.curatingNew : null

  const restore = (version: number) =>
    void run(
      'restore',
      () => restoreVersion(id, { to: version, version: base.version }),
      setRestoreError,
      tx.revertFailed,
    ).then((ok) => {
      if (!ok) return
      setRestoring(null)
      toastManager.add({ type: 'success', title: tx.revertedTo(version) })
      showVersion(null, null)
    })

  const notice = (
    <>
      {deleted ? (
        <Alert data-deleted>
          <Info />
          <AlertTitle className="font-normal">{tx.deletedReadOnly}</AlertTitle>
        </Alert>
      ) : null}
      {conflict ? (
        <Alert variant="warning" data-conflict>
          <TriangleAlert />
          <AlertTitle className="font-normal">{tx.cantSave}</AlertTitle>
          <AlertAction>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setError(null)
                setLoaded({ base: newer, draft: draftOf(newer), newer: null })
              }}
              data-load-newer
            >
              {tx.loadLatest}
            </Button>
          </AlertAction>
        </Alert>
      ) : (
        <ErrorAlert text={error} />
      )}
    </>
  )

  return (
    <div className="flex h-svh min-h-0 flex-col bg-background" data-style-page={base.version}>
      <DetailBar
        title={base.name}
        dirty={dirty}
        status={base.draft && !deleted ? <CuratingBadge broken={curationBroken} /> : null}
      >
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={tx.copyLook}
                onClick={() => copyLook(base.name, lookOf(draft))}
                data-copy-look
              />
            }
          >
            <ClipboardCopy />
          </TooltipTrigger>
          <TooltipPopup>{tx.copyLook}</TooltipPopup>
        </Tooltip>
        {deleted ? null : (
          <Button
            size="sm"
            loading={busy === 'save'}
            disabled={!dirty || conflict || busy !== null || !canSave(draft)}
            onClick={() => void save()}
            data-save
          >
            {tx.save}
          </Button>
        )}
        <Menu>
          <MenuTrigger render={<Button size="icon-sm" variant="ghost" aria-label={tx.more} className="-me-1.5" />}>
            <Ellipsis />
          </MenuTrigger>
          <MenuPopup align="end">
            <MenuItem disabled={busy !== null} onClick={() => copyAsNew(id)} data-menu-copy>
              <Copy />
              {tx.duplicate}
            </MenuItem>
            <MenuLinkItem href={exportUrl(id)} download="" data-menu-export>
              <Download />
              {tx.export}
            </MenuLinkItem>
            {deleted ? null : (
              <>
                <MenuItem
                  disabled={conflict || busy !== null || packageReason !== null}
                  onClick={() => setPackaging(true)}
                  data-menu-package
                >
                  <FileUp />
                  <span className="flex min-w-0 flex-col">
                    {tx.importVersion}
                    {packageReason ? <span className="text-muted-foreground text-xs">{packageReason}</span> : null}
                  </span>
                </MenuItem>
                <MenuSeparator />
                <MenuItem disabled={draftReason !== null || busy !== null} onClick={askDraft} data-menu-draft>
                  <Sparkles />
                  <span className="flex min-w-0 flex-col">
                    {DRAFT_LABEL()}
                    {draftReason ? <span className="text-muted-foreground text-xs">{draftReason}</span> : null}
                  </span>
                </MenuItem>
                {base.materialsChange ? (
                  <MenuItem disabled={draftReason !== null || busy !== null} onClick={() => askCheck()} data-menu-check>
                    <Sparkles />
                    <span className="flex min-w-0 flex-col">
                      {CHECK_LABEL()}
                      {draftReason ? <span className="text-muted-foreground text-xs">{draftReason}</span> : null}
                    </span>
                  </MenuItem>
                ) : null}
                <MenuSeparator />
                <MenuItem variant="destructive" onClick={() => setDeleting(true)} data-menu-delete>
                  <Trash2 />
                  {tx.remove}
                </MenuItem>
              </>
            )}
          </MenuPopup>
        </Menu>
      </DetailBar>
      <ScrollArea className="min-h-0 flex-1">
        <div className="@container flex flex-col gap-4 p-4">
          <div className="flex max-w-300 flex-col gap-4 empty:hidden">
            {notice}
            {base.draft && !deleted ? (
              <CuratingBanner
                draft={base.draft}
                state={curation}
                onChanged={() => setAttempt((n) => n + 1)}
                onAbandoned={() => setAttempt((n) => n + 1)}
              />
            ) : null}
          </div>
          <Header
            draft={draft}
            readOnly={deleted || busy === 'save'}
            onChange={change}
            cover={
              <CoverField
                url={base.cover ? coverUrl(base) : null}
                fallback={<ShownCover style={base} alt={tx.shownCover} />}
                fallbackNote={localized(SHOWN_COVER_NOTES[base.shownCover ?? 'cover'])}
                busy={busy === 'cover'}
                readOnly={locked}
                error={coverError}
                onPick={pickCover}
                onDrop={() => void run('cover', () => dropCover(id, base.version), setCoverError, tx.removeFailed)}
              />
            }
          />
          <Tabs value={view.tab} onValueChange={(tab) => show(tab as StyleTab)} className="gap-4">
            <TabsList variant="underline" aria-label={tx.contents} className="-ms-2" data-style-tabs>
              <TabsTab value="usage" className="grow-0 gap-1.5" data-tab="usage">
                <TabLabel name={tx.usage} />
              </TabsTab>
              <TabsTab value="materials" className="grow-0 gap-1.5" data-tab="materials">
                <TabLabel name={tx.materials} count={base.materials.files} />
              </TabsTab>
              <TabsTab value="originals" className="grow-0 gap-1.5" data-tab="originals">
                <TabLabel name={tx.originals} count={base.originals.files} />
              </TabsTab>
              <TabsTab value="curation" className="grow-0 gap-1.5" data-tab="curation">
                <TabLabel name={tx.record} count={base.curation} />
              </TabsTab>
              <TabsTab value="examples" className="grow-0 gap-1.5" data-tab="examples">
                <TabLabel name={tx.examples} count={base.examples.length} />
              </TabsTab>
              <TabsTab value="proposals" className="grow-0 gap-1.5" data-tab="proposals">
                <TabLabel name={tx.proposals} count={waiting} />
              </TabsTab>
              <TabsTab value="history" className="grow-0 gap-1.5" data-tab="history">
                <TabLabel name={tx.history} />
              </TabsTab>
            </TabsList>
            <TabsPanel value="usage">
              {stages ? (
                <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-6 @min-[70rem]:grid-cols-[45rem_minmax(0,1fr)]">
                  <UsageTab
                    sections={sections}
                    draft={draft}
                    readOnly={deleted || busy === 'save'}
                    stagesError={stages.error}
                    exampleCounts={exampleCounts}
                    draftReason={draftReason}
                    drafting={busy === 'draft'}
                    stale={base.staleUsage}
                    onChange={(section, text) => change({ ...draft, sections: { ...draft.sections, [section]: text } })}
                    onDraft={askDraft}
                    onCheck={() => askCheck()}
                    onShowExamples={() => show('examples')}
                    onFocusSection={setFocused}
                  />
                  <div className="hidden self-stretch @min-[70rem]:block">
                    <ExampleRail
                      styleId={id}
                      examples={base.examples}
                      draft={draft}
                      sections={sections}
                      focused={focused}
                      onOpen={(example) => show('examples', example)}
                    />
                  </div>
                </div>
              ) : (
                <AreaWait title={tx.loadingStages} />
              )}
            </TabsPanel>
            <TabsPanel value="materials">
              {view.tab === 'materials' ? (
                <MaterialsTab source={materials} selected={view.file} onOpen={(path) => show('materials', path)} />
              ) : null}
            </TabsPanel>
            <TabsPanel value="originals">
              {view.tab === 'originals' ? (
                <MaterialsTab source={originals} selected={view.file} onOpen={(path) => show('originals', path)} />
              ) : null}
            </TabsPanel>
            <TabsPanel value="curation">
              {view.tab === 'curation' ? (
                <StyleCuration
                  styleId={id}
                  version={base.version}
                  originals={originals}
                  materials={materials}
                  sectionName={sectionName}
                  revertReason={revertReason}
                  onShow={(side, path) => show(side, path)}
                  onRevert={(entry, mention) => {
                    setRevertError(null)
                    setReverting({ entry, mention })
                  }}
                />
              ) : null}
            </TabsPanel>
            <TabsPanel value="examples">
              <ExamplesTab
                styleId={id}
                selected={view.tab === 'examples' ? view.file : null}
                examples={base.examples}
                draft={draft}
                sections={sections}
                lockReason={lockReason}
                busy={busy === 'examples'}
                progress={progress}
                error={examplesError}
                onMeta={(example, meta) => change({ ...draft, examples: { ...draft.examples, [example]: meta } })}
                onAdd={addExamples}
                onDrop={(example) =>
                  void run('examples', () => dropExample(id, example, base.version), setExamplesError, tx.deleteFailed)
                }
              />
            </TabsPanel>
            <TabsPanel value="proposals">
              <ProposalsTab
                proposals={proposals.proposals}
                failure={proposals.failure}
                sectionName={sectionName}
                onRetry={proposals.retry}
                onDone={(proposal) => {
                  proposals.replace(proposal)
                  setAttempt((n) => n + 1)
                }}
              />
            </TabsPanel>
            <TabsPanel value="history">
              {view.tab === 'history' ? (
                <HistoryTab
                  styleId={id}
                  latest={latest}
                  sections={sections}
                  selected={view.version}
                  against={view.against}
                  canRestore={!deleted}
                  restoreReason={dirty ? tx.unsaved : conflict ? tx.changedElsewhere : null}
                  onShow={showVersion}
                  onRestore={(version) => {
                    setRestoreError(null)
                    setRestoring(version)
                  }}
                />
              ) : null}
            </TabsPanel>
          </Tabs>
        </div>
      </ScrollArea>
      <DeleteItemsDialog
        items={[{ ...(newer ?? base), type: 'style' }]}
        open={deleting}
        onOpenChange={setDeleting}
        onDeleted={() => void backToList({ force: true, gone: true })}
      />
      <RestoreDialog
        target={restoring}
        latest={latest}
        busy={busy === 'restore'}
        error={restoreError}
        onOpenChange={(open) => !open && setRestoring(null)}
        onConfirm={restore}
      />
      <RevertDialog
        entry={reverting?.entry ?? null}
        mention={reverting?.mention}
        latest={latest}
        sectionName={sectionName}
        busy={busy === 'revert'}
        error={revertError}
        onOpenChange={(open) => !open && setReverting(null)}
        onConfirm={() => reverting && revert(reverting)}
      />
      {deleted ? null : (
        <PackageDialog
          style={base}
          open={packaging}
          onOpenChange={setPackaging}
          onStarted={() => setAttempt((n) => n + 1)}
        />
      )}
    </div>
  )
}
