import { copyOf, STORYBOARD_PANEL_PARAM } from '@dfs/contracts'
import { AreaFailure } from '@dfs/ui/components/area-failure'
import { BoardHeader, type HeaderAction } from '@dfs/ui/components/board-header'
import { CommentDialog } from '@dfs/ui/components/comment-dialog'
import { CommentTray } from '@dfs/ui/components/comment-tray'
import { EmptyArea, EmptyIntro, LoadingArea } from '@dfs/ui/components/empty-area'
import { Notice } from '@dfs/ui/components/notice'
import { RefPickerHost } from '@dfs/ui/components/ref-picker'
import { SideSplitter } from '@dfs/ui/components/splitter'
import { Button } from '@dfs/ui/components/ui/button'
import { EmptyContent } from '@dfs/ui/components/ui/empty'
import { useAssistantContext } from '@dfs/ui/lib/assistant-context'
import { isEditableField } from '@dfs/ui/lib/context-menu'
import { onViewParams } from '@dfs/ui/lib/host'
import { type CommentDraft, nextCommentId, readKept, writeKept } from '@dfs/ui/lib/kept-comments'
import { useCopy } from '@dfs/ui/lib/language'
import { refDragProps, useCanDragRefs } from '@dfs/ui/lib/ref-drag'
import { scrollerOf } from '@dfs/ui/lib/scroller'
import { afterPickAll, pickAllOf, useEscapeClear } from '@dfs/ui/lib/select-all'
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
} from 'lucide-react'
import { type CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { postSeen, postSent, postUndo } from '@/lib/api'
import { BOARD_COLUMN } from '@/lib/columns'
import type { PanelView, StoryboardState } from '../../../shared/api'
import { CLIMB_PARAM } from '../../../shared/climb'
import { pageAgentText } from '../agent-text/board/page'
import { pageCopy } from '../copy/board/page'
import { BoardSide, MissingSide } from './board-side'
import { type CellKey, type Cells, saveCell } from './cell-edit'
import { ClimbSide } from './climb-side'
import { climbScope, climbText } from './climb-text'
import { type Comment, commentPreview, commentWhere } from './comments'
import { compose, composeComments } from './compose'
import { designText } from './design'
import { findPanel, missingItems } from './format'
import { BoardTitle } from './header'
import { type ItemDialog, ItemDialogs } from './item-dialogs'
import { PanelList } from './panel-list'
import { PanelMenu } from './panel-menu'
import { PANEL_MENU_ATTR } from './panel-menu-model'
import { PanelSide } from './panel-side'
import { PickedBar, pickedLabel } from './picked-bar'
import { refCard } from './ref-card'
import { CAN_REFER, referInChat } from './refer'
import { SaveStyleDialog, type StyleDraft } from './save-style-dialog'
import { placeUnplaced, ScriptSide, SPLIT_SCRIPT, UnplacedList } from './script-side'
import { panelShots, useShotRanges } from './shot-ranges'
import { useStyles } from './style-fields'
import { hasTakes, NO_TAKES, type TakeScope, takeCommentText } from './takes'
import { useBoard } from './use-board'
import { useClimbs } from './use-climbs'

const THROUGH_KEY = 'storyboardChangesThrough'

type Opened =
  | { kind: 'panel'; id: string }
  | { kind: 'board' }
  | { kind: 'missing'; panel: string | null }
  | { kind: 'script' }
  | { kind: 'climb'; climb: string | null }

const UNPLACED_SHOWN = 6

function wantedOf(params: Readonly<Record<string, string | undefined>>): string | null {
  return params[STORYBOARD_PANEL_PARAM] || null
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
  return takeParam(STORYBOARD_PANEL_PARAM)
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
  const climb = takeParam(CLIMB_PARAM)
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
        <header className="flex h-12 shrink-0 items-center border-b px-4">
          <BoardTitle />
        </header>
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
      <Board state={state} notice={notice} setNotice={setNotice} run={run} write={write} />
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
  const disabled = state.readOnlyReason !== null
  const styles = useStyles()
  const [opened, setOpened] = useState<Opened | null>(openedAtStart)
  const climbs = useClimbs()
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [only, setOnly] = useState(false)
  const [comments, setComments] = useState<readonly Comment[]>(readKept)
  const [composing, setComposing] = useState(false)
  const [wanted, setWanted] = useState<string | null>(takeWanted)
  const [absent, setAbsent] = useState<string | null>(null)
  const [focused, setFocused] = useState<string | null>(null)
  const [styleDraft, setStyleDraft] = useState<StyleDraft | null>(null)
  const [commentTarget, setCommentTarget] = useState<readonly string[] | null>(null)
  const [commentPrefill, setCommentPrefill] = useState('')
  const [dialog, setDialog] = useState<ItemDialog | null>(null)
  const [editing, setEditing] = useState<CellKey | null>(null)
  const nextComment = useRef(nextCommentId(comments))
  const { share, setShare, keep } = useSideShare()
  const row = useRef<HTMLDivElement>(null)
  const panelMenu = useContextMenu(PANEL_MENU_ATTR)

  useEffect(
    () =>
      onViewParams((params) => {
        setWanted(wantedOf(params))
        const climb = params[CLIMB_PARAM]
        if (climb) setOpened({ kind: 'climb', climb })
      }),
    [],
  )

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
    if (!findPanel(panels, wanted)) {
      setAbsent(wanted)
      return
    }
    setAbsent(null)
    setOnly(false)
    focus(wanted)
    setOpened({ kind: 'panel', id: wanted })
    reveal(wanted)
  }, [wanted, panels, reveal, focus])

  const picked = panels.filter((panel) => selected.has(panel.id))
  const pickedCount = picked.length
  const showingPicked = only && pickedCount > 0
  const pickAll = pickAllOf(panels.length, picked.length, 0)
  const clearPicked = () => {
    setSelected(new Set())
    setOnly(false)
    setFocused(null)
  }
  useEscapeClear(pickedCount > 0, clearPicked)
  const shown = showingPicked ? picked : panels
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
  const missing = missingItems(state).length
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
    const order = panels.map((panel) => panel.id)
    const from = focused ? order.indexOf(focused) : -1
    const id = [...order.slice(from + 1), ...order.slice(0, from + 1)].find((candidate) => unread.has(candidate))
    if (!id) return
    setOnly(false)
    setFocused(id)
    reveal(id, 'center')
  }

  const cells: Cells = {
    editing,
    disabled,
    start: setEditing,
    stop: (key) => setEditing((now) => (now?.id === key.id && now.field === key.field ? null : now)),
    save: (key, text, version) => saveCell(write, key, text, version),
  }

  const pick = (id: string, adding: boolean) =>
    setSelected((now) => {
      if (!adding) return now.size === 1 && now.has(id) ? now : new Set([id])
      const next = new Set(now)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  const editVoice = (id: string) => {
    if (showingPicked) select(id, true)
    else setSelected(new Set([id]))
    focus(id)
    setEditing({ id, field: 'voice' })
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
  const pickedIds = picked.map((panel) => panel.id)
  const pickedPanels = picked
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
    editVoice(added.id)
  }

  const sole = selected.size === 1 ? [...selected][0] : undefined
  const solePanel = sole ? findPanel(panels, sole)?.panel.id : undefined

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

  useEffect(() => writeKept(comments), [comments])

  const keepComment = (comment: CommentDraft) => {
    const id = nextComment.current++
    setComments((now) => [...now, { ...comment, id }])
  }

  const send = async (list: readonly Comment[]) => {
    setComposing(true)
    try {
      return await composeComments(list, panels)
    } finally {
      setComposing(false)
    }
  }

  const scriptAction: HeaderAction = {
    key: 'script',
    label: copy.script,
    icon: <FileText />,
    pressed: opened?.kind === 'script',
    plain: true,
    onClick: () => toggle({ kind: 'script' }),
    testId: 'script-open',
  }

  const climbAction: HeaderAction[] =
    climbs.pending || opened?.kind === 'climb'
      ? [
          {
            key: 'climb',
            label: climbs.pending ? copy.proposalsCount(climbs.pending) : copy.proposals,
            icon: <ListChecks />,
            pressed: opened?.kind === 'climb',
            onClick: () => toggle({ kind: 'climb', climb: null }),
            testId: 'climb-open',
          },
        ]
      : []

  const climb = (ids: readonly string[]) => void compose(climbText(panels, climbScope(panels, ids)))

  const unreadAction: HeaderAction[] = unread.size
    ? [
        {
          key: 'unread',
          label: copy.unread(unread.size),
          icon: <CircleDot />,
          onClick: nextUnread,
          testId: 'unread-next',
        },
      ]
    : []

  const headerActions: HeaderAction[] = panels.length
    ? [
        scriptAction,
        ...unreadAction,
        ...climbAction,
        {
          key: 'missing',
          label: copy.missing(missing),
          icon: <PackageSearch />,
          pressed: opened?.kind === 'missing' && opened.panel === null,
          onClick: () =>
            setOpened((now) =>
              now?.kind === 'missing' && now.panel === null ? null : { kind: 'missing', panel: null },
            ),
          testId: 'missing',
        },
        {
          key: 'board',
          label: copy.board,
          icon: <SlidersHorizontal />,
          pressed: opened?.kind === 'board',
          onClick: () => toggle({ kind: 'board' }),
          testId: 'board-open',
        },
        {
          key: 'add',
          label: copy.addPanel,
          icon: <Plus />,
          disabled,
          onClick: () => void addPanel(solePanel ?? found?.panel.id),
          testId: 'add-panel',
        },
      ]
    : [scriptAction]

  const headerMenu: HeaderAction[] = [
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
  const close = () => setOpened(null)

  const side = found ? (
    <PanelSide
      key={found.panel.id}
      found={found}
      state={state}
      shots={shotsOf(found.panel)}
      disabled={disabled}
      composing={composing}
      write={write}
      run={run}
      onOpen={openItem}
      onAdd={(after) => void addPanel(after)}
      onDesign={() => design([found.panel.id])}
      onClose={close}
      onComment={keepComment}
      onSend={(comment) => send([{ ...comment, id: 0 }])}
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
      disabled={disabled}
      write={write}
      onAll={() => setOpened({ kind: 'missing', panel: null })}
      onClose={close}
      onPanel={openItem}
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
      className="@container flex h-dvh flex-col bg-background"
      style={boardInsetStyle(comments.length > 0) as CSSProperties}
      data-testid="storyboard"
    >
      <BoardHeader
        title={<BoardTitle />}
        counts={panels.length ? copy.summary(panels.length) : ''}
        actions={headerActions}
        menu={headerMenu}
        undo={state.owner.undo}
        disabled={disabled}
        onUndo={() => void run(postUndo)}
      />
      <div
        ref={row}
        className="relative flex min-h-0 flex-1"
        style={{ '--side-width': sideWidth(share) } as CSSProperties}
      >
        <div className="flex min-w-0 flex-1 flex-col overflow-y-auto" data-testid="panel-list">
          <div className={cn('flex flex-col gap-2 pt-4 empty:hidden', BOARD_COLUMN)}>
            {state.readOnlyReason ? <Notice tone="warning" title={copy.readOnly(state.readOnlyReason)} /> : null}
            {absent ? <Notice tone="warning" title={copy.absent(absent)} onDismiss={() => setAbsent(null)} /> : null}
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
            <div className={cn('py-4', BOARD_COLUMN)}>
              <PanelList
                panels={shown}
                all={panels}
                shotsOf={shotsOf}
                width={state.width}
                height={state.height}
                focused={focused}
                unread={unread}
                selected={selected}
                pickAll={pickAll}
                marked={marked}
                disabled={disabled}
                cells={cells}
                onPick={pick}
                onFocus={focus}
                onMenu={(id, element, keyboard) => panelMenu.openAt(id, element, keyboard ? 'keyboard' : 'mouse')}
                onDialog={setDialog}
                onSelect={select}
                onSelection={setSelected}
                onPickAll={() => {
                  const next = afterPickAll(
                    pickAll,
                    panels.map((panel) => panel.id),
                  )
                  if (next.size) setSelected(next)
                  else clearPicked()
                }}
                onMissing={openMissing}
                onAdd={showingPicked || disabled ? null : () => void addPanel()}
                dragOf={dragOf}
              />
            </div>
          )}
          {pickedCount ? (
            <PickedBar
              count={pickedLabel(picked.length)}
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
      <CommentTray
        comments={comments}
        where={(targets) => commentWhere(panels, targets)}
        composing={composing}
        onRemove={(id) => setComments((now) => now.filter((comment) => comment.id !== id))}
        onOpen={openItem}
        onSend={() =>
          void send(comments).then((sent) => {
            if (sent) setComments([])
          })
        }
      />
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
        composing={composing}
        onClose={() => {
          setCommentTarget(null)
          setCommentPrefill('')
        }}
        onKeep={keepComment}
        onSend={(draft) => send([{ ...draft, id: 0 }])}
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
