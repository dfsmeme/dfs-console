import { SHOTLIST_SHOT_PARAM } from '@dfs/contracts'
import { AreaFailure } from '@dfs/ui/components/area-failure'
import { BoardHeader, BoardTitle, type HeaderAction } from '@dfs/ui/components/board-header'
import type { Cells } from '@dfs/ui/components/cell-edit'
import { CommentDialog } from '@dfs/ui/components/comment-dialog'
import { CommentTray } from '@dfs/ui/components/comment-tray'
import { EmptyArea, EmptyIntro, LoadingArea } from '@dfs/ui/components/empty-area'
import { Notice } from '@dfs/ui/components/notice'
import { PickedBar } from '@dfs/ui/components/picked-bar'
import { RefPickerHost } from '@dfs/ui/components/ref-picker'
import { SegmentedChoice } from '@dfs/ui/components/segmented-choice'
import { SideSplitter } from '@dfs/ui/components/splitter'
import { Button } from '@dfs/ui/components/ui/button'
import { EmptyContent } from '@dfs/ui/components/ui/empty'
import { useAssistantContext } from '@dfs/ui/lib/assistant-context'
import { CAN_REFER, compose } from '@dfs/ui/lib/compose'
import { isEditableField } from '@dfs/ui/lib/context-menu'
import { onViewParams } from '@dfs/ui/lib/host'
import { type CommentDraft, nextCommentId, readKept, writeKept } from '@dfs/ui/lib/kept-comments'
import { useCopy } from '@dfs/ui/lib/language'
import { ROW_MENU_ATTR } from '@dfs/ui/lib/marquee'
import { refDragProps, useCanDragRefs } from '@dfs/ui/lib/ref-drag'
import { afterPickAll, pickAllOf, useEscapeClear } from '@dfs/ui/lib/select-all'
import { sideWidth, useSideShare } from '@dfs/ui/lib/side-share'
import { readStored, writeStored } from '@dfs/ui/lib/stored'
import { useContextMenu } from '@dfs/ui/lib/use-context-menu'
import { useUnread } from '@dfs/ui/lib/use-unread'
import { cn } from '@dfs/ui/lib/utils'
import { boardInsetStyle } from '@dfs/ui/lib/view-layout'
import {
  CheckCheck,
  CircleDot,
  Clapperboard,
  MessageSquarePlus,
  MessageSquareText,
  PencilRuler,
  Unlink,
} from 'lucide-react'
import { type CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { postSeen, postSent, postUndo } from '@/lib/api'
import type { ShotListState } from '../../../shared/api'
import { pageCopy } from '../copy/board/page'
import { commentPreview, commentWhere, type ShotComment } from './comments'
import { composeComments } from './compose'
import { findMotion, findShot, issueCount, lineIssue, lineMap } from './format'
import { DESIGN_ALL, designText, fillText, refCard } from './hand-off'
import { MotionSide } from './motion-side'
import { type MotionCell, ShotList } from './shot-list'
import { ShotMenu } from './shot-menu'
import { ShotSide } from './shot-side'
import { ShotStrip, type StripHandle } from './shot-strip'
import { relayCounts, untimedShots } from './strip-layout'
import { useBoard } from './use-board'

const THROUGH_KEY = 'shotlistChangesThrough'
const VIEW_KEY = 'dfs-shotlist-view'

type View = 'strip' | 'table'

function storedView(): View {
  return readStored(VIEW_KEY) === 'table' ? 'table' : 'strip'
}

type Opened = { kind: 'shot'; id: string } | { kind: 'motion'; id: string }

function idsOf(value: string | null | undefined) {
  return (value ?? '')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean)
}

function takeWanted() {
  const url = new URL(location.href)
  const value = url.searchParams.get(SHOTLIST_SHOT_PARAM)
  if (value === null) return null
  url.searchParams.delete(SHOTLIST_SHOT_PARAM)
  history.replaceState(history.state, '', url)
  const ids = idsOf(value)
  return ids.length ? ids : null
}

function ShotListTitle() {
  const copy = useCopy(pageCopy)

  return <BoardTitle icon={<Clapperboard />} name={copy.title} />
}

export function ShotListPage() {
  const copy = useCopy(pageCopy)

  const { state, loadError, notice, setNotice, run, write, refresh } = useBoard()
  useAssistantContext(state?.owner, THROUGH_KEY, postSent)
  if (!state)
    return (
      <main className="flex h-dvh flex-col bg-background">
        <header className="flex h-12 shrink-0 items-center border-b px-4">
          <ShotListTitle />
        </header>
        {loadError ? (
          <AreaFailure
            title={copy.loadFailed}
            message={loadError}
            onRetry={() => void refresh()}
            testId="shotlist-error"
          />
        ) : (
          <LoadingArea title={copy.loading} testId="shotlist-loading" />
        )}
      </main>
    )
  return (
    <RefPickerHost projectId={state.projectId}>
      <Board state={state} notice={notice} setNotice={setNotice} run={run} write={write} />
    </RefPickerHost>
  )
}

type BoardProps = { state: ShotListState } & Pick<ReturnType<typeof useBoard>, 'notice' | 'setNotice' | 'run' | 'write'>

function Board({ state, notice, setNotice, run, write }: BoardProps) {
  const copy = useCopy(pageCopy)

  const { shots } = state
  const disabled = state.readOnlyReason !== null
  const lines = useMemo(() => lineMap(state), [state])
  const [opened, setOpened] = useState<Opened | null>(null)
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [only, setOnly] = useState(false)
  const [comments, setComments] = useState<readonly ShotComment[]>(readKept)
  const [composing, setComposing] = useState(false)
  const [wanted, setWanted] = useState<string[] | null>(takeWanted)
  const [absent, setAbsent] = useState<string | null>(null)
  const [focused, setFocused] = useState<string | null>(null)
  const [commentTarget, setCommentTarget] = useState<readonly string[] | null>(null)
  const [editing, setEditing] = useState<MotionCell | null>(null)
  const nextComment = useRef(nextCommentId(comments))
  const { share, setShare, keep } = useSideShare()
  const row = useRef<HTMLDivElement>(null)
  const strip = useRef<StripHandle>(null)
  const shotMenu = useContextMenu(ROW_MENU_ATTR)
  const [view, setView] = useState<View>(storedView)
  const unrelayedAt = useRef(-1)
  const chooseView = (next: View) => {
    writeStored(VIEW_KEY, next)
    setView(next)
  }

  useEffect(
    () =>
      onViewParams((params) => {
        const ids = idsOf(params[SHOTLIST_SHOT_PARAM])
        if (ids.length) setWanted(ids)
      }),
    [],
  )

  const reveal = useCallback(
    (id: string, block: ScrollLogicalPosition = 'nearest') => {
      requestAnimationFrame(() => {
        if (view === 'strip') strip.current?.revealShot(id)
        else document.getElementById(`shot-${id}`)?.scrollIntoView({ block })
      })
    },
    [view],
  )

  const entries = useMemo(() => [...state.shots, ...state.motions], [state.shots, state.motions])
  const { unread, sinceSeen, markRead } = useUnread(entries, (ids) => run(() => postSeen(ids)))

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
    const found = wanted.filter((id) => findShot(state, id))
    const missing = wanted.find((id) => !findShot(state, id))
    setAbsent(missing ?? null)
    const [first] = found
    if (!first) return
    setOnly(false)
    setSelected(new Set(found))
    focus(first)
    setOpened({ kind: 'shot', id: first })
    reveal(first, 'center')
  }, [wanted, state, reveal, focus])

  const pickedShots = shots.filter((shot) => selected.has(shot.id))
  const picked = [...selected].filter((id) => findShot(state, id) || findMotion(state, id))
  const showingPicked = only && pickedShots.length > 0
  const pickAll = pickAllOf(shots.length, pickedShots.length, 0)
  const clearPicked = () => {
    setSelected(new Set())
    setOnly(false)
    setFocused(null)
  }
  useEscapeClear(picked.length > 0, clearPicked)
  const shown = showingPicked ? pickedShots : shots
  const canDrag = useCanDragRefs(CAN_REFER)
  const referInChat = (id: string) => {
    const card = refCard(state, id)
    if (card) void compose({ ok: true, title: card.title, text: card.text }, { handoff: card.handoff })
  }
  const dragOf = canDrag
    ? (id: string) => {
        const card = refCard(state, id)
        return card ? refDragProps({ kind: card.kind, id, label: card.title }, () => referInChat(id)) : null
      }
    : null
  const marked = useMemo(() => {
    const notes = new Map<string, ShotComment[]>()
    for (const comment of comments)
      for (const target of comment.targets) notes.set(target, [...(notes.get(target) ?? []), comment])
    return notes
  }, [comments])

  const openShot = useCallback(
    (id: string) => {
      if (!findShot(state, id)) return
      focus(id)
      setOpened({ kind: 'shot', id })
      reveal(id)
    },
    [state, reveal, focus],
  )

  const openMotion = useCallback(
    (id: string) => {
      const motion = findMotion(state, id)
      if (!motion) return
      markRead([id])
      setOpened({ kind: 'motion', id })
      const from = motion.span ? state.shots[motion.span.from] : undefined
      if (from) reveal(from.id)
    },
    [state, reveal, markRead],
  )

  const nextUnread = () => {
    const order = entries.map((entry) => entry.id)
    const from = focused ? order.indexOf(focused) : -1
    const id = [...order.slice(from + 1), ...order.slice(0, from + 1)].find((candidate) => unread.has(candidate))
    if (!id) return
    setOnly(false)
    if (findShot(state, id)) {
      setFocused(id)
      reveal(id, 'center')
    } else openMotion(id)
  }

  const cells: Cells<MotionCell> = {
    editing,
    disabled,
    start: setEditing,
    stop: (key) => setEditing((now) => (now?.id === key.id ? null : now)),
    save: (key, text, version) =>
      write([{ op: 'update_motion', id: key.id, version, text }], copy.editMotion, { quietConflict: true }),
  }

  const pick = (id: string, adding: boolean) =>
    setSelected((now) => {
      if (!adding) return now.size === 1 && now.has(id) ? now : new Set([id])
      const next = new Set(now)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  const select = (id: string, checked: boolean) =>
    setSelected((now) => {
      const next = new Set(now)
      if (checked) next.add(id)
      else next.delete(id)
      return next
    })

  const design = (ids: readonly string[]) => void compose(designText(state, ids))

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.shiftKey || event.key.toLowerCase() !== 'z') return
      if (commentTarget || editing || disabled || !state.owner.undo) return
      if (isEditableField(event.target instanceof Element ? event.target : null)) return
      event.preventDefault()
      void run(postUndo)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [commentTarget, editing, disabled, state.owner.undo, run])

  useEffect(() => writeKept(comments), [comments])

  const keepComment = (comment: CommentDraft | Omit<ShotComment, 'id'>) => {
    const id = nextComment.current++
    setComments((now) => [...now, { ...comment, id }])
  }

  const send = async (list: readonly ShotComment[]) => {
    setComposing(true)
    try {
      return await composeComments(list, state)
    } finally {
      setComposing(false)
    }
  }

  const issues = issueCount(state)
  const relays = relayCounts(state.seams)
  const unrelayed = state.seams.filter((seam) => seam.relay.kind === 'unrelayed')
  const nextUnrelayed = () => {
    const seam = unrelayed[(unrelayedAt.current + 1) % unrelayed.length]
    if (!seam) return
    unrelayedAt.current = unrelayed.indexOf(seam)
    strip.current?.revealSeam(seam.after)
  }
  const relayAction: HeaderAction[] =
    view === 'strip' && shots.length > 1 && state.relayProblem === null
      ? [
          {
            key: 'relay',
            label: copy.relays(relays.linked, relays.unrelayed),
            icon: <Unlink />,
            plain: true,
            disabled: unrelayed.length === 0,
            onClick: nextUnrelayed,
            testId: 'relay-next',
          },
        ]
      : []
  const headerActions: HeaderAction[] = unread.size
    ? [
        {
          key: 'unread',
          label: copy.unread(unread.size),
          icon: <CircleDot />,
          onClick: nextUnread,
          testId: 'unread-next',
        },
        ...relayAction,
      ]
    : relayAction
  const headerMenu: HeaderAction[] = unread.size
    ? [
        {
          key: 'read-all',
          label: copy.readAll,
          icon: <CheckCheck />,
          onClick: () => markRead(null),
          testId: 'read-all',
        },
      ]
    : []

  const stripShown = view === 'strip' && shots.length > 0
  const close = () => setOpened(null)
  const foundShot = opened?.kind === 'shot' ? findShot(state, opened.id) : null
  const foundMotion = opened?.kind === 'motion' ? findMotion(state, opened.id) : null

  const side = foundShot ? (
    <ShotSide
      key={foundShot.shot.id}
      found={foundShot}
      state={state}
      lines={lines}
      disabled={disabled}
      composing={composing}
      write={write}
      run={run}
      sinceSeen={sinceSeen(foundShot.shot.id)}
      onOpen={openShot}
      onOpenMotion={openMotion}
      onDesign={() => design([foundShot.shot.id])}
      onClose={close}
      onComment={keepComment}
      onSend={(comment) => send([{ ...comment, id: 0 }])}
    />
  ) : foundMotion ? (
    <MotionSide
      key={foundMotion.id}
      motion={foundMotion}
      state={state}
      disabled={disabled}
      composing={composing}
      write={write}
      run={run}
      sinceSeen={sinceSeen(foundMotion.id)}
      onOpenShot={openShot}
      onNote={() => setCommentTarget([foundMotion.id])}
      onClose={close}
      onComment={keepComment}
      onSend={(comment) => send([{ ...comment, id: 0 }])}
    />
  ) : null

  const problems = [
    state.uncovered.length ? copy.uncovered(state.uncovered.length) : '',
    state.shots.some(lineIssue) ? copy.lines(state.shots.filter(lineIssue).length) : '',
    state.seams.some((seam) => seam.motions.length === 0)
      ? copy.seams(state.seams.filter((seam) => seam.motions.length === 0).length)
      : '',
    state.motions.some((motion) => !motion.span)
      ? copy.spans(state.motions.filter((motion) => !motion.span).length)
      : '',
    untimedShots(state).length ? copy.untimed(untimedShots(state).length) : '',
  ].filter(Boolean)

  return (
    <main
      className="@container flex h-dvh flex-col bg-background"
      style={boardInsetStyle(comments.length > 0) as CSSProperties}
      data-testid="shotlist"
    >
      <BoardHeader
        title={<ShotListTitle />}
        counts={shots.length ? copy.summary(shots.length, state.motions.length) : ''}
        view={
          shots.length ? (
            <SegmentedChoice<View>
              value={view}
              label={copy.viewLabel}
              options={[
                { value: 'strip', label: copy.strip, testId: 'view-strip' },
                { value: 'table', label: copy.table, testId: 'view-table' },
              ]}
              onChange={chooseView}
              testId="view-choice"
            />
          ) : null
        }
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
        <div
          className={cn('flex min-w-0 flex-1 flex-col', stripShown ? 'overflow-hidden' : 'overflow-y-auto')}
          data-testid="shot-list"
          data-view={stripShown ? 'strip' : 'table'}
        >
          <div className="flex w-full flex-col gap-2 px-4 pt-4 empty:hidden">
            {state.readOnlyReason ? <Notice tone="warning" title={copy.readOnly(state.readOnlyReason)} /> : null}
            {state.storyboardProblem && !state.readOnlyReason ? (
              <Notice tone="warning" title={copy.storyboardDown} detail={state.storyboardProblem} />
            ) : null}
            {absent ? <Notice tone="warning" title={copy.absent(absent)} onDismiss={() => setAbsent(null)} /> : null}
            {issues && problems.length ? (
              <Notice tone="warning" title={copy.issues(issues)} testId="issues-notice">
                <ul className="flex flex-col text-sm">
                  {problems.map((problem) => (
                    <li key={problem}>{problem}</li>
                  ))}
                </ul>
                <span className="mt-1 flex flex-wrap gap-1.5">
                  <Button
                    variant="outline"
                    size="xs"
                    disabled={disabled}
                    onClick={() => void compose(fillText(state))}
                    data-testid="issues-fill"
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
          {shots.length === 0 ? (
            <EmptyArea data-testid="no-shots">
              <EmptyIntro icon={<Clapperboard />} title={copy.empty} description={copy.emptyHint} />
              <EmptyContent className="flex-row flex-wrap justify-center">
                <Button
                  size="lg"
                  disabled={disabled || state.script.length === 0}
                  onClick={() => void compose(DESIGN_ALL)}
                  data-testid="design-all"
                >
                  <MessageSquarePlus />
                  {copy.handDesign}
                </Button>
              </EmptyContent>
            </EmptyArea>
          ) : stripShown ? (
            <ShotStrip
              handle={strip}
              state={state}
              focused={focused}
              selected={selected}
              unread={unread}
              openedMotion={opened?.kind === 'motion' ? opened.id : null}
              onOpenShot={openShot}
              onOpenMotion={openMotion}
            />
          ) : (
            <div className="w-full px-4 py-4">
              <ShotList
                shots={shown}
                state={state}
                lines={lines}
                focused={focused}
                unread={unread}
                selected={selected}
                pickAll={pickAll}
                marked={marked}
                cells={cells}
                onPick={pick}
                onFocus={focus}
                onMenu={(id, element, keyboard) => shotMenu.openAt(id, element, keyboard ? 'keyboard' : 'mouse')}
                onSelect={select}
                onSelection={setSelected}
                onPickAll={() => {
                  const next = afterPickAll(
                    pickAll,
                    shots.map((shot) => shot.id),
                  )
                  if (next.size) setSelected(next)
                  else clearPicked()
                }}
                onOpenMotion={openMotion}
                dragOf={dragOf}
              />
            </div>
          )}
          {picked.length && !stripShown ? (
            <PickedBar
              count={copy.picked(picked.length)}
              only={showingPicked}
              onOnly={() => setOnly((now) => !now)}
              onClear={clearPicked}
            >
              <Button variant="outline" size="sm" onClick={() => setCommentTarget(picked)} data-testid="picked-comment">
                <MessageSquareText />
                {copy.note}
              </Button>
              {pickedShots.length ? (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => design(pickedShots.map((shot) => shot.id))}
                  data-testid="picked-design"
                >
                  <PencilRuler />
                  {copy.redraw}
                </Button>
              ) : null}
            </PickedBar>
          ) : (
            <div aria-hidden className="h-(--board-inset-bottom) shrink-0" data-testid="inset-spacer" />
          )}
        </div>
        {side ? <SideSplitter row={row} onResize={setShare} onResizeEnd={keep} /> : null}
        {side}
      </div>
      <CommentTray
        comments={comments}
        where={(targets) => commentWhere(state, targets)}
        composing={composing}
        onRemove={(id) => setComments((now) => now.filter((comment) => comment.id !== id))}
        onOpen={(id) => (findMotion(state, id) ? openMotion(id) : openShot(id))}
        onSend={() =>
          void send(comments).then((sent) => {
            if (sent) setComments([])
          })
        }
      />
      <ShotMenu
        menu={shotMenu}
        deps={{
          state,
          selected,
          showingPicked,
          onOpen: openShot,
          onComment: setCommentTarget,
          onDesign: design,
          onSelect: select,
          onOnly: () => setOnly(true),
          onClear: clearPicked,
          onRefer: CAN_REFER ? referInChat : null,
        }}
      />
      <CommentDialog
        target={commentTarget}
        where={(targets) => commentWhere(state, targets)}
        preview={(id) => commentPreview(state, id)}
        composing={composing}
        onClose={() => setCommentTarget(null)}
        onKeep={keepComment}
        onSend={(draft) => send([{ ...draft, id: 0 }])}
      />
    </main>
  )
}
