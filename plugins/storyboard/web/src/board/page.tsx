import { copyOf, localized, STORYBOARD_PANEL_PARAM, VIEW_LOCATE_PARAM } from '@dfs/contracts'
import { AreaFailure } from '@dfs/ui/components/area-failure'
import type { BoardAction } from '@dfs/ui/components/board-tools'
import { ClaimNotes } from '@dfs/ui/components/claim-notes'
import { CommentDialog } from '@dfs/ui/components/comment-dialog'
import { DraftAlerts } from '@dfs/ui/components/draft-alerts'
import { EmptyArea, EmptyIntro, LoadingArea } from '@dfs/ui/components/empty-area'
import { Notice } from '@dfs/ui/components/notice'
import { RefPickerHost } from '@dfs/ui/components/ref-picker'
import { SideSplitter } from '@dfs/ui/components/splitter'
import { Button } from '@dfs/ui/components/ui/button'
import { EmptyContent } from '@dfs/ui/components/ui/empty'
import { useAssistantContext } from '@dfs/ui/lib/assistant-context'
import { compose } from '@dfs/ui/lib/compose'
import { isEditableField } from '@dfs/ui/lib/context-menu'
import { embedded, onViewParams, postViewParams, useCitation, useSelectedRefs } from '@dfs/ui/lib/host'
import { legacyKey, parseKept } from '@dfs/ui/lib/kept-comments'
import { useCopy } from '@dfs/ui/lib/language'
import { refDragProps, useCanDragRefs } from '@dfs/ui/lib/ref-drag'
import { saveNotes, useLegacyNotes, useReviewMarks } from '@dfs/ui/lib/review'
import { focusRow } from '@dfs/ui/lib/row-keys'
import { scrollerOf } from '@dfs/ui/lib/scroller'
import { useEscapeClear } from '@dfs/ui/lib/select-all'
import { sideWidth, useSideShare } from '@dfs/ui/lib/side-share'
import { useContextMenu } from '@dfs/ui/lib/use-context-menu'
import { useUnread } from '@dfs/ui/lib/use-unread'
import { cn } from '@dfs/ui/lib/utils'
import { boardInsetStyle } from '@dfs/ui/lib/view-layout'
import {
  CheckCheck,
  CircleDot,
  ClipboardCheck,
  FileText,
  Headphones,
  LayoutList,
  ListChecks,
  MessageSquarePlus,
  Mountain,
  PackageSearch,
  Plus,
  SlidersHorizontal,
  Undo2,
} from 'lucide-react'
import { type CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { postSeen, postSent, postUndo } from '@/lib/api'
import { BOARD_COLUMN } from '@/lib/columns'
import type { PanelView, StoryboardState } from '../../../shared/api'
import { CLIMB_PARAM } from '../../../shared/climb'
import { refCard } from '../../../shared/ref-card'
import { pageAgentText } from '../agent-text/board/page'
import { boardSideCopy } from '../copy/board/board-side'
import { browseCopy } from '../copy/board/browse'
import { pageCopy } from '../copy/board/page'
import { BoardSide, MissingSide } from './board-side'
import { CELL_LABELS, usePanelCells } from './cell-edit'
import { ClimbSide } from './climb-side'
import { climbScope, climbText } from './climb-text'
import { type Comment, commentPreview, commentWhere, reviewEntry } from './comments'
import { designText } from './design'
import { FeedbackBar } from './feedback-bar'
import { emptyPanels, findPanel, missingItems, panelCode, panelTitle } from './format'
import { groupPanels } from './groups'
import { BoardTitle, StoryTools } from './header'
import { type ItemDialog, ItemDialogs } from './item-dialogs'
import { PanelList } from './panel-list'
import { PanelMenu } from './panel-menu'
import { PANEL_MENU_ATTR } from './panel-menu-model'
import { PanelSide } from './panel-side'
import { PickedBar } from './picked-bar'
import { CAN_REFER, referInChat } from './refer'
import { SaveStyleDialog, type StyleDraft } from './save-style-dialog'
import { placeUnplaced, ScriptSide, SPLIT_SCRIPT, UnplacedList } from './script-side'
import { panelShots, useShotRanges } from './shot-ranges'
import { useStyles } from './style-fields'
import { hasTakes, NO_TAKES, type TakeScope, takeCommentText } from './takes'
import { useBoard } from './use-board'
import { useClimbs } from './use-climbs'
import { givenParams, paramsShown } from './view-params'
import { VisualCards } from './visual-cards'

const THROUGH_KEY = 'storyboardChangesThrough'

type Opened =
  | { kind: 'panel'; id: string }
  | { kind: 'board' }
  | { kind: 'missing'; panel: string | null; scope?: string[] }
  | { kind: 'script' }
  | { kind: 'climb'; climb: string | null }

const UNPLACED_SHOWN = 6

interface Wanted {
  id: string
  locate: boolean
}

function wantedOf(params: Readonly<Record<string, string | undefined>>): Wanted | null {
  const id = params[STORYBOARD_PANEL_PARAM]
  return id ? { id, locate: Boolean(params[VIEW_LOCATE_PARAM]) } : null
}

function takeParam(name: string) {
  const url = new URL(location.href)
  const value = url.searchParams.get(name) || null
  if (value === null) return null
  url.searchParams.delete(name)
  history.replaceState(history.state, '', url)
  return value
}

function takeWanted() {
  const locate = takeParam(VIEW_LOCATE_PARAM)
  const id = takeParam(STORYBOARD_PANEL_PARAM)
  return id ? { id, locate: locate !== null } : null
}

const HOLD_MS = 400

function holdRow(row: Element, scroller: Element) {
  const top = row.getBoundingClientRect().top
  const until = performance.now() + HOLD_MS
  const keep = () => {
    if (!row.isConnected) return
    scroller.scrollTop += row.getBoundingClientRect().top - top
    if (performance.now() < until) requestAnimationFrame(keep)
  }
  requestAnimationFrame(keep)
}

function openedAtStart(): Opened | null {
  const section = takeParam('section')
  const climb = takeParam(CLIMB_PARAM)
  if (section === 'style' && !new URL(location.href).searchParams.has(STORYBOARD_PANEL_PARAM)) return { kind: 'board' }
  return climb ? { kind: 'climb', climb } : null
}

const WRITE_FOR_ME = {
  ok: true as const,
  get title() {
    return copyOf(pageCopy).writeTitle
  },
  get text() {
    return copyOf(pageAgentText).writeText
  },
}

export const RETRO = {
  ok: true as const,
  get title() {
    return copyOf(pageCopy).retroTitle
  },
  get text() {
    return copyOf(pageAgentText).retroText
  },
}

export function BoardPage() {
  const copy = useCopy(pageCopy)

  const { state, loadError, notice, setNotice, run, write, refresh } = useBoard()
  useAssistantContext(state?.owner, THROUGH_KEY, postSent)
  if (!state)
    return (
      <main className="flex h-dvh flex-col bg-background">
        {!embedded ? (
          <header className="flex h-12 shrink-0 items-center border-b px-4">
            <BoardTitle />
          </header>
        ) : null}
        {loadError ? (
          <AreaFailure
            title={copy.loadFailed}
            message={loadError}
            onRetry={() => void refresh()}
            testId="storyboard-error"
          />
        ) : (
          <LoadingArea title={copy.loading} testId="storyboard-loading" />
        )}
      </main>
    )
  return (
    <RefPickerHost projectId={state.projectId}>
      <Board key={state.projectId} state={state} notice={notice} setNotice={setNotice} run={run} write={write} />
    </RefPickerHost>
  )
}

type BoardProps = { state: StoryboardState } & Pick<
  ReturnType<typeof useBoard>,
  'notice' | 'setNotice' | 'run' | 'write'
>

function Board({ state, notice, setNotice, run, write }: BoardProps) {
  const copy = useCopy(pageCopy)

  const { panels } = state
  const labels = useCopy(browseCopy)
  const [read, setRead] = useState(false)
  const timeline = useMemo(() => groupPanels(panels), [panels])
  const disabled = state.readOnlyReason !== null
  const styles = useStyles()
  const [given, setGiven] = useState(() => givenParams(location.search))
  const [opened, setOpened] = useState<Opened | null>(openedAtStart)
  const styleOpen = opened?.kind === 'board'
  const climbs = useClimbs()
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [only, setOnly] = useState(false)
  const marks = useReviewMarks('storyboard')
  const comments = useMemo(() => marks.map((mark, id) => ({ ...mark, id })), [marks])
  const convert = (draft: Omit<Comment, 'id'>) => reviewEntry(draft, panels)
  const offer = useLegacyNotes(legacyKey(), parseKept, convert)
  const keepComment = (draft: Omit<Comment, 'id'>) => saveNotes([convert(draft)])
  const [wanted, setWanted] = useState<Wanted | null>(takeWanted)
  const [absent, setAbsent] = useState<string | null>(null)
  const [focused, setFocused] = useState<string | null>(null)
  const [styleDraft, setStyleDraft] = useState<StyleDraft | null>(null)
  const [commentTarget, setCommentTarget] = useState<readonly string[] | null>(null)
  const [commentPrefill, setCommentPrefill] = useState('')
  const [dialog, setDialog] = useState<ItemDialog | null>(null)
  const [linksOpen, setLinksOpen] = useState(false)
  const { share, setShare, keep } = useSideShare()
  const row = useRef<HTMLDivElement>(null)
  const panelMenu = useContextMenu(PANEL_MENU_ATTR)

  useEffect(
    () =>
      onViewParams((params) => {
        setGiven(params)
        setWanted(wantedOf(params))
        const climb = params[CLIMB_PARAM]
        if (params.section === 'style' && !wantedOf(params)) setOpened({ kind: 'board' })
        else if (climb) setOpened({ kind: 'climb', climb })
      }),
    [],
  )

  useEffect(() => postViewParams(paramsShown(given, styleOpen)), [given, styleOpen])

  const openMissing = (panel: string) => {
    const row = document.getElementById(`panel-${panel}`)
    const scroller = row && scrollerOf(row)
    setOpened({ kind: 'missing', panel })
    if (row && scroller) holdRow(row, scroller)
  }

  const reveal = useCallback((id: string, block: ScrollLogicalPosition = 'nearest') => {
    requestAnimationFrame(() =>
      (document.getElementById(`item-${id}`) ?? document.getElementById(`panel-${id}`))?.scrollIntoView({ block }),
    )
  }, [])

  const { unread, sinceSeen, markRead } = useUnread(panels, (ids) => run(() => postSeen(ids)))

  const focus = useCallback(
    (id: string) => {
      setFocused(id)
      markRead([id])
    },
    [markRead],
  )

  useEffect(() => {
    if (!wanted) return
    setWanted(null)
    const { id, locate } = wanted
    if (!findPanel(panels, id)) {
      if (!locate) setOpened(null)
      setAbsent(id)
      return
    }
    setAbsent(null)
    if (!locate || !selected.has(id)) setOnly(false)
    focus(id)
    setOpened((now) => (locate && now?.kind !== 'panel' ? now : { kind: 'panel', id }))
    reveal(id, locate ? 'center' : 'nearest')
    if (locate && !isEditableField(document.activeElement)) focusRow(`panel-${id}`)
  }, [wanted, panels, reveal, focus, selected])

  const picked = panels.filter((panel) => selected.has(panel.id))
  const pickedCount = picked.length
  const showingPicked = only && pickedCount > 0

  const clearPicked = () => {
    setSelected(new Set())
    setOnly(false)
  }
  useEscapeClear(pickedCount > 0, clearPicked)
  const shown = showingPicked ? picked : panels
  const active = panels.find((p) => p.id === focused) ?? panels[0]
  const current = picked[0] ?? active
  useSelectedRefs(
    (pickedCount ? picked : active && active.id === focused ? [active] : []).map(({ id }) => ({ kind: 'panel', id })),
  )
  const currentTime = current ? timeline.times.get(current.id) : null
  const land = (id: string, block: ScrollLogicalPosition, cell?: string) => {
    setFocused(id)
    reveal(id, block)
    focusRow(`panel-${id}`, cell)
  }
  const locate = (id: string) => {
    setOpened(null)
    setOnly(false)
    land(id, 'center')
  }
  const step = (id: string, cell?: string) => {
    land(id, 'nearest', cell)
    if (opened?.kind !== 'panel') return
    markRead([id])
    setOpened({ kind: 'panel', id })
  }
  const goGroup = (number: number) => {
    const group = timeline.groups[number - 1]
    if (!group) return
    const first = group.panels.find((p) => shown.includes(p)) ?? group.panels[0]
    if (!first) return
    if (!shown.includes(first)) setOnly(false)
    setOpened(null)
    setFocused(first.id)
    requestAnimationFrame(() => document.getElementById(`group-${number}`)?.scrollIntoView({ block: 'start' }))
    focusRow(`panel-${first.id}`)
  }
  const canDrag = useCanDragRefs(CAN_REFER)
  const dragOf = canDrag
    ? (id: string) => {
        const card = refCard(panels, id)
        return card
          ? refDragProps({ kind: card.kind, id, label: card.title }, () => void referInChat(panels, id))
          : null
      }
    : null
  const ranges = useShotRanges(state.revision)
  const shotsOf = (panel: PanelView) => (ranges ? panelShots(ranges, panel.id) : null)
  const sideCopy = useCopy(boardSideCopy)
  const allMissingOpen = opened?.kind === 'missing' && opened.panel === null && !opened.scope
  const missing = missingItems(state).length + emptyPanels(panels).length
  const marked = useMemo(() => {
    const notes = new Map<string, Comment[]>()
    for (const comment of comments)
      for (const target of comment.targets) notes.set(target, [...(notes.get(target) ?? []), comment])
    return notes
  }, [comments])
  const found = opened?.kind === 'panel' ? findPanel(panels, opened.id) : null

  const openItem = useCallback(
    (id: string) => {
      if (!findPanel(panels, id)) return
      focus(id)
      setOpened({ kind: 'panel', id })
      reveal(id)
    },
    [panels, reveal, focus],
  )

  const nextUnread = () => {
    setOpened(null)
    const order = panels.map((panel) => panel.id)
    const from = active ? order.indexOf(active.id) : -1
    const id = [...order.slice(from + 1), ...order.slice(0, from + 1)].find((candidate) => unread.has(candidate))
    if (!id) return
    setOnly(false)
    land(id, 'center')
  }

  const cells = usePanelCells(state, write)
  const { editing } = cells

  const pick = (id: string, adding: boolean) => {
    if (!adding && !showingPicked) setOnly(false)
    setSelected((now) => {
      if (!adding) return showingPicked || !now.size ? now : new Set()
      const next = new Set(now)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const editVoice = (id: string, version: number) => {
    clearPicked()
    focus(id)
    cells.start({ id, field: 'voice' }, { value: '', version })
    reveal(id)
  }

  const toggle = (next: Opened) => setOpened((now) => (now?.kind === next.kind ? null : next))
  const design = (ids: readonly string[]) =>
    void compose(
      designText(
        panels.filter((panel) => ids.includes(panel.id)),
        panels,
      ),
    )
  const pickedPanels = pickedCount ? picked : current ? [current] : []
  const pickedIds = pickedPanels.map((panel) => panel.id)
  const citable = CAN_REFER && pickedIds.length > 0
  const referPicked = citable ? () => void referInChat(panels, pickedIds) : null
  useCitation(citable ? (cite) => void referInChat(panels, pickedIds, cite) : null)
  const listen = (scope: TakeScope) => setDialog({ kind: 'takes', scope })
  const select = (id: string, checked: boolean) =>
    setSelected((now) => {
      const next = new Set(now)
      if (checked) next.add(id)
      else next.delete(id)
      return next
    })

  const addPanel = async (after?: string) => {
    const known = new Set(panels.map((panel) => panel.id))
    const response = await write(
      [{ op: 'add_panels', panels: [{}], ...(after === undefined ? {} : { after }) }],
      copy.addPanel,
    )
    const added = response?.state.panels.find((panel) => !known.has(panel.id))
    if (!added) return
    editVoice(added.id, added.version)
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.shiftKey || event.key.toLowerCase() !== 'z') return
      if (dialog || editing || disabled || !state.owner.undo) return
      if (isEditableField(event.target instanceof Element ? event.target : null)) return
      event.preventDefault()
      void run(postUndo)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [dialog, editing, disabled, state.owner.undo, run])

  const scriptAction: BoardAction = {
    key: 'script',
    label: labels.script,
    icon: <FileText />,
    onClick: () => toggle({ kind: 'script' }),
    testId: 'script-open',
  }

  const climbAction: BoardAction[] =
    climbs.pending || opened?.kind === 'climb'
      ? [
          {
            key: 'proposals',
            label: climbs.pending ? copy.proposalsCount(climbs.pending) : copy.proposals,
            icon: <ListChecks />,
            dot: true,
            onClick: () => toggle({ kind: 'climb', climb: null }),
            testId: 'climb-open',
          },
        ]
      : []

  const climb = (ids: readonly string[]) => void compose(climbText(panels, climbScope(panels, ids)))

  const unreadAction: BoardAction[] = unread.size
    ? [
        {
          key: 'unread',
          label: copy.unread(unread.size),
          icon: <CircleDot />,
          dot: true,
          onClick: nextUnread,
          testId: 'unread-next',
        },
      ]
    : []

  const headerActions: BoardAction[] = panels.length
    ? [
        scriptAction,
        ...unreadAction,
        ...climbAction,
        {
          key: 'missing',
          label: sideCopy.missing(missing),
          icon: <PackageSearch />,
          onClick: () => setOpened(allMissingOpen ? null : { kind: 'missing', panel: null }),
          testId: 'missing',
        },
        {
          key: 'board',
          label: copy.board,
          icon: <SlidersHorizontal />,
          onClick: () => toggle({ kind: 'board' }),
          testId: 'board-open',
        },
        {
          key: 'add',
          label: copy.addPanel,
          icon: <Plus />,
          disabled,
          onClick: () => void addPanel(pickedCount === 1 ? picked[0]?.id : found?.panel.id),
          testId: 'add-panel',
        },
      ]
    : [scriptAction]

  const headerMenu: BoardAction[] = [
    ...(unread.size
      ? [
          {
            key: 'read-all',
            label: copy.readAll,
            icon: <CheckCheck />,
            onClick: () => markRead(null),
            testId: 'read-all',
          },
        ]
      : []),
    ...(panels.length
      ? [
          {
            key: 'takes',
            label: copy.listen,
            icon: <Headphones />,
            disabled: !hasTakes(panels),
            note: hasTakes(panels) ? undefined : NO_TAKES(),
            onClick: () => listen({ kind: 'panels', panels: panels.map((panel) => panel.id) }),
            testId: 'takes-board',
          },
          { key: 'climb', label: copy.climb, icon: <Mountain />, onClick: () => climb([]), testId: 'climb-board' },
        ]
      : []),
    { key: 'retro', label: copy.retro, icon: <ClipboardCheck />, onClick: () => void compose(RETRO), testId: 'retro' },
  ]

  const saveStyle = (look: string) => setStyleDraft({ name: '', look })
  const close = () => {
    setOpened(null)
    if (active) focusRow(`panel-${active.id}`)
  }

  const side = found ? (
    <PanelSide
      key={found.panel.id}
      found={found}
      state={state}
      shots={shotsOf(found.panel)}
      disabled={disabled}
      write={write}
      run={run}
      onOpen={openItem}
      onAdd={(after) => void addPanel(after)}
      onDesign={() => design([found.panel.id])}
      onClose={close}
      onComment={keepComment}
      onTakes={listen}
      sinceSeen={sinceSeen(found.panel.id)}
    />
  ) : opened?.kind === 'board' ? (
    <BoardSide
      state={state}
      styles={styles}
      disabled={disabled}
      write={write}
      onClose={close}
      onSaveStyle={saveStyle}
    />
  ) : opened?.kind === 'missing' ? (
    <MissingSide
      state={state}
      panel={opened.panel}
      scope={opened.scope}
      onAdd={(panel) => setDialog({ kind: 'materials', panel, choose: true })}
      disabled={disabled}
      write={write}
      onAll={() => setOpened({ kind: 'missing', panel: null })}
      onClose={close}
      onPanel={(id) => {
        if (showingPicked && !selected.has(id)) setOnly(false)
        openItem(id)
      }}
    />
  ) : opened?.kind === 'climb' ? (
    <ClimbSide
      climbs={climbs.climbs}
      climbId={opened.climb}
      state={state}
      disabled={disabled}
      onPick={(id) => setOpened({ kind: 'climb', climb: id })}
      onClose={close}
      onWritten={(response) => void run(async () => response)}
      onNotice={setNotice}
      onChanged={() => void climbs.reload()}
    />
  ) : opened?.kind === 'script' ? (
    <ScriptSide
      state={state}
      disabled={disabled}
      write={write}
      onClose={close}
      onCompose={(composed) => void compose(composed)}
    />
  ) : null

  return (
    <main
      className="@container/board flex h-dvh flex-col bg-background"
      style={boardInsetStyle() as CSSProperties}
      data-testid="storyboard"
    >
      <StoryTools
        timeline={timeline}
        counts={panels.length ? [copy.summary(panels.length), timeline.duration].filter(Boolean).join(' · ') : ''}
        read={read}
        onRead={(value) => {
          setRead(value)
          setOpened(null)
          if (current) reveal(current.id, 'center')
        }}
        onLocate={locate}
        onGroup={goGroup}
        actions={[
          ...headerActions,
          {
            key: 'undo',
            label: labels.undo,
            icon: <Undo2 />,
            disabled: disabled || !state.owner.undo,
            onClick: () => void run(postUndo),
            testId: 'undo',
          },
          {
            key: 'all',
            label: labels.selectAll,
            icon: <ListChecks />,
            disabled: !panels.length,
            onClick: () => setSelected(new Set(panels.map((panel) => panel.id))),
            testId: 'select-all',
          },
          ...headerMenu,
        ]}
      />
      <div
        ref={row}
        className="@container relative flex min-h-0 flex-1"
        style={{ '--side-width': sideWidth(share) } as CSSProperties}
      >
        <div className="flex min-w-0 flex-1 flex-col">
          <DraftAlerts
            cells={cells}
            where={(key) => `${panelTitle(panels, key.id)} · ${localized(CELL_LABELS[key.field])}`}
          />
          {absent ? <Notice tone="warning" title={copy.absent(absent)} onDismiss={() => setAbsent(null)} /> : null}
          <div
            className={cn('min-h-0 flex-1 overflow-y-auto', panels.length === 0 && 'flex flex-col')}
            data-testid="panel-list"
          >
            <div className={cn('flex flex-col gap-2 pt-4 empty:hidden', BOARD_COLUMN)}>
              <VisualCards panels={panels} onOpenPanel={openItem} />
              {state.readOnlyReason ? <Notice tone="warning" title={copy.readOnly(state.readOnlyReason)} /> : null}
              {panels.length && state.unplaced.length ? (
                <Notice tone="warning" title={copy.unplaced(state.unplaced.length)} testId="unplaced-notice">
                  <UnplacedList sentences={state.unplaced.slice(0, UNPLACED_SHOWN)} />
                  {state.unplaced.length > UNPLACED_SHOWN ? (
                    <p className="text-sm">{copy.moreSentences(state.unplaced.length - UNPLACED_SHOWN)}</p>
                  ) : null}
                  <span className="mt-1 flex flex-wrap gap-1.5">
                    <Button variant="outline" size="xs" onClick={() => setOpened({ kind: 'script' })}>
                      <FileText />
                      {copy.viewScript}
                    </Button>
                    <Button
                      variant="outline"
                      size="xs"
                      disabled={disabled}
                      onClick={() => void compose(placeUnplaced(state.unplaced))}
                      data-testid="unplaced-place"
                    >
                      <MessageSquarePlus />
                      {copy.handFill}
                    </Button>
                  </span>
                </Notice>
              ) : null}
              {notice ? (
                <Notice
                  tone={notice.tone}
                  title={notice.text}
                  detail={notice.detail}
                  onDismiss={() => setNotice(null)}
                  testId="write-notice"
                />
              ) : null}
            </div>
            {panels.length === 0 ? (
              <EmptyArea data-testid="no-panels">
                <EmptyIntro icon={<LayoutList />} title={copy.empty} />
                <EmptyContent className="flex-row flex-wrap justify-center">
                  {state.script.trim() ? (
                    <Button
                      size="lg"
                      disabled={disabled}
                      onClick={() => void compose(SPLIT_SCRIPT)}
                      data-testid="split-script"
                    >
                      <MessageSquarePlus />
                      {copy.handSplit}
                    </Button>
                  ) : (
                    <>
                      <Button
                        size="lg"
                        disabled={disabled}
                        onClick={() => setOpened({ kind: 'script' })}
                        data-testid="paste-script"
                      >
                        <FileText />
                        {copy.paste}
                      </Button>
                      <Button
                        size="lg"
                        variant="outline"
                        disabled={disabled}
                        onClick={() => void compose(WRITE_FOR_ME)}
                        data-testid="write-for-me"
                      >
                        <MessageSquarePlus />
                        {copy.hand}
                      </Button>
                    </>
                  )}
                  <Button
                    size="lg"
                    variant="outline"
                    disabled={disabled}
                    onClick={() => void addPanel()}
                    data-testid="add-first-panel"
                  >
                    <Plus />
                    {copy.manual}
                  </Button>
                </EmptyContent>
              </EmptyArea>
            ) : (
              <div className="px-3 pb-3">
                <PanelList
                  panels={shown}
                  timeline={timeline}
                  read={read}
                  onGroup={goGroup}
                  onGroupMissing={(members) =>
                    setOpened({ kind: 'missing', panel: null, scope: members.map((p) => p.id) })
                  }
                  focused={active?.id ?? null}
                  unread={unread}
                  selected={selected}
                  marked={marked}
                  disabled={disabled}
                  cells={cells}
                  onPick={pick}
                  onFocus={focus}
                  onStep={step}
                  onMenu={(id, element, keyboard) => panelMenu.openAt(id, element, keyboard ? 'keyboard' : 'mouse')}
                  onDialog={setDialog}
                  onSelect={select}
                  onSelection={setSelected}
                  onMissing={openMissing}
                  onAdd={showingPicked || disabled ? null : () => void addPanel()}
                  dragOf={dragOf}
                />
              </div>
            )}
          </div>
          {current && currentTime ? (
            <FeedbackBar
              picked={picked.map((panel) => panel.id)}
              current={{ id: current.id, code: panelCode(currentTime.at) }}
              onKeep={keepComment}
            />
          ) : null}
          {current && currentTime ? (
            <PickedBar
              current={current}
              time={currentTime}
              picked={picked}
              panels={panels}
              shots={ranges}
              linksOpen={linksOpen}
              onLinks={(open) => {
                setLinksOpen(open)
                if (open) reveal(current.id)
              }}
              onEdit={() => openItem(current.id)}
              onMedia={() => setDialog({ kind: 'materials', panel: current.id })}
              onRefer={referPicked}
              only={showingPicked}
              onOnly={() => setOnly((now) => !now)}
              onComment={() => setCommentTarget(pickedIds)}
              onTakes={
                hasTakes(pickedPanels)
                  ? () => listen({ kind: 'panels', panels: pickedPanels.map((panel) => panel.id) })
                  : null
              }
              onDesign={() => design(pickedIds)}
              onClimb={() => climb(pickedIds)}
              onClear={clearPicked}
            />
          ) : (
            <div aria-hidden className="h-(--board-inset-bottom) shrink-0" data-testid="inset-spacer" />
          )}
        </div>
        {side ? <SideSplitter row={row} onResize={setShare} onResizeEnd={keep} /> : null}
        {side}
      </div>
      <ClaimNotes offer={offer} />
      <PanelMenu
        menu={panelMenu}
        deps={{
          panels,
          selected,
          showingPicked,
          readOnlyReason: state.readOnlyReason,
          write,
          onOpen: openItem,
          onDialog: setDialog,
          onComment: setCommentTarget,
          onDesign: design,
          onAdd: (after) => void addPanel(after),
          onSelect: select,
          onOnly: () => setOnly(true),
          onClear: clearPicked,
          onRefer: CAN_REFER ? (id) => void referInChat(panels, id) : null,
          onRemoved: (id) => {
            select(id, false)
            setOpened((now) => (now && 'id' in now && now.id === id ? null : now))
          },
        }}
      />
      <CommentDialog
        target={commentTarget}
        prefill={commentPrefill}
        where={(targets) => commentWhere(panels, targets)}
        preview={(id) => commentPreview(panels, id)}
        onClose={() => {
          setCommentTarget(null)
          setCommentPrefill('')
        }}
        onKeep={keepComment}
      />
      <ItemDialogs
        dialog={dialog}
        state={state}
        disabled={disabled}
        write={write}
        run={run}
        onDialog={setDialog}
        onTakeComment={(stop) => {
          setCommentPrefill(takeCommentText(stop))
          setCommentTarget([stop.panel])
        }}
      />
      <SaveStyleDialog draft={styleDraft} onDraft={setStyleDraft} onSaved={styles.reload} />
    </main>
  )
}
