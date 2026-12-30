import { SHOTLIST_PICK_PARAM, SHOTLIST_SHOT_PARAM, VIEW_LOCATE_PARAM } from '@dfs/contracts'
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
import { timeCode } from '@dfs/ui/lib/board-time'
import { useCellDrafts } from '@dfs/ui/lib/cell-drafts'
import { CAN_REFER, compose } from '@dfs/ui/lib/compose'
import { isEditableField } from '@dfs/ui/lib/context-menu'
import { embedded, onViewParams, useCitation, useSelectedRefs } from '@dfs/ui/lib/host'
import { legacyKey, parseKept } from '@dfs/ui/lib/kept-comments'
import { useCopy } from '@dfs/ui/lib/language'
import { ROW_MENU_ATTR } from '@dfs/ui/lib/marquee'
import { refDragProps, useCanDragRefs } from '@dfs/ui/lib/ref-drag'
import { saveNotes, useLegacyNotes, useReviewMarks } from '@dfs/ui/lib/review'
import { focusRow } from '@dfs/ui/lib/row-keys'
import { afterPickAll, pickAllOf, useEscapeClear } from '@dfs/ui/lib/select-all'
import { sideWidth, useSideShare } from '@dfs/ui/lib/side-share'
import { readStored, writeStored } from '@dfs/ui/lib/stored'
import { useContextMenu } from '@dfs/ui/lib/use-context-menu'
import { useUnread } from '@dfs/ui/lib/use-unread'
import { cn } from '@dfs/ui/lib/utils'
import { boardInsetStyle } from '@dfs/ui/lib/view-layout'
import { CheckCheck, CircleDot, Clapperboard, ListChecks, MessageSquarePlus, Undo2 } from 'lucide-react'
import { type CSSProperties, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { postSeen, postSent, postSnapshot, postUndo } from '@/lib/api'
import type { ShotListState } from '../../../shared/api'
import { shotTimeline } from '../../../shared/timeline'
import { browseCopy } from '../copy/board/browse'
import { pageCopy } from '../copy/board/page'
import { commentPreview, commentWhere, reviewEntry, type ShotComment } from './comments'
import { findMotion, findShot, lineMap } from './format'
import { DESIGN_ALL, designText, fillText, refCard } from './hand-off'
import { MODES, type Mode, ShotListTitle, ShotTools } from './header'
import { IssuesBar } from './issues-bar'
import { MotionSide } from './motion-side'
import { groupCard, inOrder, referInChat, referred, selectedRefs } from './refer'
import { ReviewMarks } from './review-marks'
import { RhythmBar } from './rhythm-bar'
import { ShotBar } from './shot-bar'
import { type MotionCell, ShotList } from './shot-list'
import { ShotMenu } from './shot-menu'
import { ESTIMATED } from './shot-names'
import { ShotSide } from './shot-side'
import { ShotStrip, type StripHandle, type StripView } from './shot-strip'
import { useBoard } from './use-board'

const THROUGH_KEY = 'shotlistChangesThrough'
const VIEW_KEY = 'dfs-shotlist-view'
const CAPTURE_RETRY_MS = [5000, 15_000]

const MOTION_CELLS = ['text'] as const

function storedMode(): Mode {
  const stored = readStored(VIEW_KEY)
  return MODES.find((mode) => mode === stored) ?? 'list'
}

type Opened = { kind: 'shot'; id: string } | { kind: 'motion'; id: string }

function idsOf(value: string | null | undefined) {
  return (value ?? '')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean)
}

interface Wanted {
  ids: string[]
  how: 'open' | 'locate' | 'pick'
}

function wantedOf(params: Readonly<Record<string, string | undefined>>): Wanted | null {
  const ids = idsOf(params[SHOTLIST_SHOT_PARAM])
  if (!ids.length) return null
  return { ids, how: params[SHOTLIST_PICK_PARAM] ? 'pick' : params[VIEW_LOCATE_PARAM] ? 'locate' : 'open' }
}

const WANTED_PARAMS = [SHOTLIST_SHOT_PARAM, SHOTLIST_PICK_PARAM, VIEW_LOCATE_PARAM]

function takeWanted() {
  const url = new URL(location.href)
  if (!WANTED_PARAMS.some((name) => url.searchParams.has(name))) return null
  const wanted = wantedOf(Object.fromEntries(url.searchParams))
  for (const name of WANTED_PARAMS) url.searchParams.delete(name)
  history.replaceState(history.state, '', url)
  return wanted
}

interface Kept {
  top: number
  strip: StripView | null
  current: string | null
}

export function ShotListPage() {
  const copy = useCopy(pageCopy)

  const { state, loadError, notice, setNotice, run, write, refresh } = useBoard()
  useAssistantContext(state?.owner, THROUGH_KEY, postSent)
  if (!state)
    return (
      <main className="flex h-dvh flex-col bg-background">
        {!embedded ? (
          <header className="flex h-12 shrink-0 items-center border-b px-4">
            <ShotListTitle />
          </header>
        ) : null}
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
      <Board key={state.projectId} state={state} notice={notice} setNotice={setNotice} run={run} write={write} />
    </RefPickerHost>
  )
}

type BoardProps = { state: ShotListState } & Pick<ReturnType<typeof useBoard>, 'notice' | 'setNotice' | 'run' | 'write'>

function Board({ state, notice, setNotice, run, write }: BoardProps) {
  const copy = useCopy(pageCopy)
  const labels = useCopy(browseCopy)

  const { shots } = state
  const timeline = useMemo(() => shotTimeline(shots), [shots])
  const disabled = state.readOnlyReason !== null
  const lines = useMemo(() => lineMap(state), [state])
  const [opened, setOpened] = useState<Opened | null>(null)
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [only, setOnly] = useState(false)
  const latestState = useRef(state)
  latestState.current = state
  const capture = async (recipe: string) => {
    const { shot, boxes, frame } = JSON.parse(recipe)
    for (const wait of [...CAPTURE_RETRY_MS, null]) {
      if (findShot(latestState.current, shot)?.shot.frame !== frame) return
      const result = await postSnapshot(shot, boxes)
      if (result.ok) return { data: result.data, mimeType: result.mimeType }
      if (!result.temporary || wait === null) return
      await new Promise((resolve) => setTimeout(resolve, wait))
    }
  }
  const marks = useReviewMarks('shotlist', capture)
  const comments = useMemo(() => marks.map((mark, id) => ({ ...mark, id })), [marks])
  const convert = (draft: Omit<ShotComment, 'id'>) => reviewEntry(draft, state)
  const offer = useLegacyNotes(legacyKey(), parseKept, convert)
  const keepComment = (draft: Omit<ShotComment, 'id'>) => saveNotes([convert(draft)])
  const [wanted, setWanted] = useState<Wanted | null>(takeWanted)
  const [absent, setAbsent] = useState<string | null>(null)
  const [focused, setFocused] = useState<string | null>(null)
  const [commentTarget, setCommentTarget] = useState<readonly string[] | null>(null)
  const { share, setShare, keep } = useSideShare()
  const row = useRef<HTMLDivElement>(null)
  const strip = useRef<StripHandle>(null)
  const shotMenu = useContextMenu(ROW_MENU_ATTR)
  const [mode, setMode] = useState<Mode>(storedMode)
  const [linksOpen, setLinksOpen] = useState(false)
  const scroller = useRef<HTMLDivElement>(null)
  const kept = useRef(new Map<Mode, Kept>())
  const current = timeline.shots.find((entry) => entry.shot.id === focused) ?? timeline.shots[0]
  const currentId = current?.shot.id ?? null
  const currentRef = useRef(currentId)
  currentRef.current = currentId
  const strips = mode === 'strip'
  const chooseMode = (next: Mode) => {
    if (next === mode) return
    kept.current.set(mode, {
      top: scroller.current?.scrollTop ?? 0,
      strip: strip.current?.view() ?? null,
      current: currentId,
    })
    writeStored(VIEW_KEY, next)
    setMode(next)
  }
  const stripStart = useMemo(() => {
    const before = strips ? kept.current.get('strip') : undefined
    return { view: before?.strip ?? null, reveal: before?.current === currentRef.current ? null : currentRef.current }
  }, [strips])

  const shownMode = useRef(mode)
  useLayoutEffect(() => {
    if (shownMode.current === mode) return
    shownMode.current = mode
    const node = scroller.current
    if (!node || mode === 'strip') return
    const before = kept.current.get(mode)
    if (before) node.scrollTop = before.top
    if (!before || before.current !== currentRef.current)
      document.getElementById(`shot-${currentRef.current}`)?.scrollIntoView({ block: before ? 'nearest' : 'center' })
  }, [mode])

  useEffect(
    () =>
      onViewParams((params) => {
        const next = wantedOf(params)
        if (next) setWanted(next)
      }),
    [],
  )

  const reveal = useCallback(
    (id: string, block: ScrollLogicalPosition = 'nearest') => {
      requestAnimationFrame(() => {
        if (strips) strip.current?.revealShot(id)
        else document.getElementById(`shot-${id}`)?.scrollIntoView({ block })
      })
    },
    [strips],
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
    const { ids, how } = wanted
    const motion = ids[0] ? findMotion(state, ids[0]) : null
    if (motion) {
      setAbsent(null)
      setOpened({ kind: 'motion', id: motion.id })
      const first = motion.span ? state.shots[motion.span.from] : null
      if (!first) return
      if (!selected.has(first.id)) setOnly(false)
      setFocused(first.id)
      reveal(first.id, 'center')
      return
    }
    const found = ids.filter((id) => findShot(state, id))
    setAbsent(ids.find((id) => !findShot(state, id)) ?? null)
    const [first] = found
    if (!first) return
    if (how === 'pick') setSelected(new Set(found))
    if (how === 'pick' || !selected.has(first)) setOnly(false)
    focus(first)
    setOpened((now) => (how === 'open' || now?.kind === 'shot' ? { kind: 'shot', id: first } : now))
    reveal(first, 'center')
    if (how !== 'open' && !isEditableField(document.activeElement)) focusRow(`${strips ? 'strip' : 'shot'}-${first}`)
  }, [wanted, state, reveal, focus, selected, strips])

  const pickedShots = timeline.shots.filter((entry) => selected.has(entry.shot.id))
  const order = inOrder(state, selected)
  const picked = [...order.shots, ...order.motions]
  const showingPicked = only && pickedShots.length > 0
  const pickAll = pickAllOf(shots.length, pickedShots.length, 0)
  const clearPicked = () => {
    setSelected(new Set())
    setOnly(false)
  }
  useEscapeClear(picked.length > 0, clearPicked)
  const shown = showingPicked ? pickedShots : timeline.shots
  const canDrag = useCanDragRefs(CAN_REFER)
  const refer = CAN_REFER ? (ids: readonly string[]) => void referInChat(state, ids) : null
  const subject = picked.length ? picked : currentId ? [currentId] : []
  useSelectedRefs(
    picked.length
      ? selectedRefs(order)
      : opened?.kind === 'motion' && findMotion(state, opened.id)
        ? selectedRefs({ shots: [], motions: [opened.id] })
        : selectedRefs({ shots: currentId && currentId === focused ? [currentId] : [], motions: [] }),
  )
  const referSubject = refer && subject.length ? () => refer(subject) : null
  useCitation(referSubject && ((cite) => void referInChat(state, subject, cite)))
  const dragOf = canDrag
    ? (id: string) => {
        const card = refCard(state, id)
        if (!card) return null
        const ids = referred(state, selected, id)
        const label = ids.length > 1 ? (groupCard(state, ids)?.title ?? card.title) : card.title
        return refDragProps({ kind: card.kind, id, label }, () => refer?.(ids))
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

  const locate = (id: string, block: ScrollLogicalPosition = 'center') => {
    if (showingPicked && !selected.has(id)) setOnly(false)
    setFocused(id)
    if (opened?.kind === 'shot') {
      markRead([id])
      setOpened({ kind: 'shot', id })
    }
    reveal(id, block)
  }

  const focusShot = (id: string, cell?: string) => focusRow(`${strips ? 'strip' : 'shot'}-${id}`, cell)

  const land = (id: string) => {
    locate(id)
    focusShot(id)
  }

  const step = (id: string, cell?: string) => {
    locate(id, 'nearest')
    focusShot(id, cell)
  }

  const openMotion = useCallback(
    (id: string) => {
      const motion = findMotion(state, id)
      if (!motion) return
      markRead([id])
      setOpened({ kind: 'motion', id })
      const { span } = motion
      const from = span ? state.shots[span.from] : undefined
      if (!from || !span) return
      const at = currentRef.current ? (findShot(state, currentRef.current)?.at ?? -1) : -1
      if (at < span.from || at > span.to) {
        setFocused(from.id)
        reveal(from.id)
      }
    },
    [state, reveal, markRead],
  )

  const nextUnread = () => {
    const order = entries.map((entry) => entry.id)
    const from = currentId ? order.indexOf(currentId) : -1
    const id = [...order.slice(from + 1), ...order.slice(0, from + 1)].find((candidate) => unread.has(candidate))
    if (!id) return
    if (findShot(state, id)) land(id)
    else openMotion(id)
  }

  const cells = useCellDrafts<MotionCell, ShotListState>({
    projectId: state.projectId,
    state,
    disabled,
    write,
    fields: MOTION_CELLS,
    target: (board, key) => {
      const motion = findMotion(board, key.id)
      return motion && { value: motion.text, version: motion.version }
    },
    op: (key, text, version) => ({ op: 'update_motion', id: key.id, version, text }),
    label: () => copy.editMotion,
  })
  const { editing } = cells

  const pick = (id: string, adding: boolean) =>
    setSelected((now) => {
      if (!adding) return showingPicked || !now.size ? now : new Set()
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

  const actions: BoardAction[] = [
    ...(unread.size
      ? [
          {
            key: 'unread',
            label: copy.unread(unread.size),
            icon: <CircleDot />,
            dot: true,
            onClick: nextUnread,
            testId: 'unread-next',
          },
          {
            key: 'read-all',
            label: copy.readAll,
            icon: <CheckCheck />,
            onClick: () => markRead(null),
            testId: 'read-all',
          },
        ]
      : []),
    {
      key: 'undo',
      label: labels.undo,
      icon: <Undo2 />,
      disabled: disabled || !state.owner.undo,
      note: state.owner.undo?.label,
      onClick: () => void run(postUndo),
      testId: 'undo',
    },
    {
      key: 'all',
      label: labels.selectAll,
      icon: <ListChecks />,
      disabled: !shots.length,
      onClick: () => setSelected(new Set(shots.map((shot) => shot.id))),
      testId: 'select-all',
    },
  ]

  const stripShown = strips && shots.length > 0
  const close = () => {
    setOpened(null)
    if (currentId) focusShot(currentId)
  }
  const foundShot = opened?.kind === 'shot' ? findShot(state, opened.id) : null
  const foundMotion = opened?.kind === 'motion' ? findMotion(state, opened.id) : null

  const side = foundShot ? (
    <ShotSide
      key={foundShot.shot.id}
      found={foundShot}
      state={state}
      lines={lines}
      disabled={disabled}
      write={write}
      run={run}
      sinceSeen={sinceSeen(foundShot.shot.id)}
      onOpen={openShot}
      onOpenMotion={openMotion}
      onDesign={() => design([foundShot.shot.id])}
      onClose={close}
      onComment={keepComment}
    />
  ) : foundMotion ? (
    <MotionSide
      key={foundMotion.id}
      motion={foundMotion}
      state={state}
      disabled={disabled}
      write={write}
      run={run}
      sinceSeen={sinceSeen(foundMotion.id)}
      onOpenShot={openShot}
      onNote={() => setCommentTarget([foundMotion.id])}
      onClose={close}
      onComment={keepComment}
    />
  ) : null

  const content = (
    <main
      className="@container/board flex h-dvh flex-col bg-background"
      style={boardInsetStyle() as CSSProperties}
      data-testid="shotlist"
    >
      <ShotTools
        state={state}
        lines={lines}
        shots={timeline.shots}
        counts={
          shots.length ? copy.summary(shots.length, timeCode(timeline.total, timeline.rough ? ESTIMATED : '')) : ''
        }
        mode={mode}
        onMode={chooseMode}
        onLocate={land}
        actions={actions}
      />
      <div
        ref={row}
        className="@container relative flex min-h-0 flex-1"
        style={{ '--side-width': sideWidth(share) } as CSSProperties}
      >
        <div className="@container flex min-w-0 flex-1 flex-col">
          <DraftAlerts cells={cells} where={(key) => `${key.id} · ${labels.motionText}`} />
          {current && !stripShown ? (
            <RhythmBar
              state={state}
              shots={timeline.shots}
              total={timeline.total}
              current={current}
              onLocate={locate}
            />
          ) : null}
          <div
            ref={scroller}
            className={cn('flex min-h-0 flex-1 flex-col', stripShown ? 'overflow-hidden' : 'overflow-y-auto')}
            data-testid="shot-list"
            data-view={mode}
          >
            <div className="flex w-full flex-col gap-2 px-4 pt-2 pb-1 empty:hidden">
              {state.readOnlyReason ? <Notice tone="warning" title={copy.readOnly(state.readOnlyReason)} /> : null}
              {state.storyboardProblem && !state.readOnlyReason ? (
                <Notice tone="warning" title={copy.storyboardDown} detail={state.storyboardProblem} />
              ) : null}
              {absent ? <Notice tone="warning" title={copy.absent(absent)} onDismiss={() => setAbsent(null)} /> : null}
              <IssuesBar state={state} lines={lines} disabled={disabled} onFill={() => void compose(fillText(state))} />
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
                start={stripStart}
                focused={currentId}
                selected={selected}
                unread={unread}
                openedMotion={opened?.kind === 'motion' ? opened.id : null}
                onOpenShot={openShot}
                onOpenMotion={openMotion}
              />
            ) : (
              <div className="w-full px-3 pb-3">
                <ShotList
                  shots={shown}
                  all={timeline.shots}
                  mode={mode === 'strip' ? 'list' : mode}
                  state={state}
                  lines={lines}
                  focused={currentId}
                  unread={unread}
                  selected={selected}
                  pickAll={pickAll}
                  cells={cells}
                  onPick={pick}
                  onFocus={focus}
                  onStep={step}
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
                  onZoom={openShot}
                  onOpenMotion={openMotion}
                  dragOf={dragOf}
                />
              </div>
            )}
          </div>
          {current ? (
            <ShotBar
              state={state}
              lines={lines}
              current={current}
              picked={pickedShots}
              pickedMotions={order.motions.length}
              only={showingPicked}
              onOnly={pickedShots.length && !stripShown ? () => setOnly((now) => !now) : null}
              onClear={clearPicked}
              linksOpen={linksOpen}
              onLinks={(open) => {
                setLinksOpen(open)
                if (open && currentId) reveal(currentId)
              }}
              onEdit={() => {
                const id = order.shots[0] ?? currentId
                if (id) openShot(id)
              }}
              onComment={() => setCommentTarget(subject)}
              onDesign={
                pickedShots.length || !picked.length ? () => design(order.shots.length ? order.shots : subject) : null
              }
              onRefer={referSubject}
            />
          ) : (
            <div aria-hidden className="h-(--board-inset-bottom) shrink-0" data-testid="inset-spacer" />
          )}
        </div>
        {side ? <SideSplitter row={row} onResize={setShare} onResizeEnd={keep} /> : null}
        {side}
      </div>
      <ClaimNotes offer={offer} />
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
          onRefer: refer,
        }}
      />
      <CommentDialog
        target={commentTarget}
        where={(targets) => commentWhere(state, targets)}
        preview={(id) => commentPreview(state, id)}
        onClose={() => setCommentTarget(null)}
        onKeep={keepComment}
      />
    </main>
  )
  return <ReviewMarks value={marked}>{content}</ReviewMarks>
}
