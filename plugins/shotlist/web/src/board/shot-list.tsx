import { copyOf, listSeparator } from '@dfs/contracts'
import {
  MarqueeBox,
  NotesMark,
  PickAllBox,
  ROW_STATES,
  RowCell,
  RowNumber,
  rowState,
  toggled,
  useFocusOnClick,
  useNarrow,
  useUncoverEdited,
} from '@dfs/ui/components/board-rows'
import { type Cells, EditCell } from '@dfs/ui/components/cell-edit'
import { MARK_CELL_ATTR, MarkTip, TipBody, TipLine } from '@dfs/ui/components/mark-tip'
import { adding, Clamped, FullTextButton, type PickEvent, RowMenuButton } from '@dfs/ui/components/table-cells'
import { Checkbox } from '@dfs/ui/components/ui/checkbox'
import type { Comment } from '@dfs/ui/lib/kept-comments'
import { useCopy } from '@dfs/ui/lib/language'
import { ROW_MENU_ATTR, rangeOf, rowOrder, useMarquee } from '@dfs/ui/lib/marquee'
import type { RefDragProps } from '@dfs/ui/lib/ref-drag'
import { Anchor, FOLD_ROOT_ATTR, useRowFold } from '@dfs/ui/lib/row-fold'
import type { PickAll } from '@dfs/ui/lib/select-all'
import { cn } from '@dfs/ui/lib/utils'
import { Sparkles, TriangleAlert, Unlink } from 'lucide-react'
import { type CSSProperties, Fragment, useRef, useState } from 'react'
import {
  frameCellRem,
  type MotionView,
  type PanelMark,
  type ScriptLineView,
  type ShotListState,
  type ShotView,
} from '../../../shared/api'
import { shotListCopy } from '../copy/board/shot-list'
import { lineIssue, openSeam, panelStarts, shotLines, shotMotions, shotPanels } from './format'
import { FrameView } from './frame-view'
import { UnreadMark } from './unread'

export interface MotionCell {
  id: string
  field: 'text'
}

const COLUMNS =
  '@min-[44rem]:grid @min-[44rem]:grid-cols-[4.5rem_var(--frame-width)_minmax(0,5fr)_minmax(0,6fr)] @min-[44rem]:gap-x-4'
const HEADS = (): readonly string[] => copyOf(shotListCopy).heads

function frameWidth(width: number, height: number) {
  return `${frameCellRem('row', width, height)}rem`
}

function LineMark({ shot, onPick }: { shot: ShotView; onPick: (event: PickEvent) => void }) {
  const copy = useCopy(shotListCopy)

  const state = shot.lineState
  if (!state || !lineIssue(shot)) return null
  const lines = [
    state.lost.length ? copy.lost(state.lost.length) : '',
    state.broken === 'gap' ? copy.gap : state.broken === 'order' ? copy.order : '',
  ].filter(Boolean)
  return (
    <MarkTip
      onPick={onPick}
      tip={<TipBody title={copy.lineIssue} lines={lines.map((line) => <TipLine key={line}>{line}</TipLine>)} />}
    >
      <span
        className="pointer-events-auto relative z-10 flex items-center text-warning-foreground"
        role="img"
        aria-label={copy.lineIssue}
        data-testid="row-lines-issue"
      >
        <TriangleAlert className="size-3.5" aria-hidden="true" />
      </span>
    </MarkTip>
  )
}

function Voice({ lines, shot }: { lines: readonly ScriptLineView[]; shot: ShotView }) {
  const copy = useCopy(shotListCopy)

  if (!shot.lines.length)
    return (
      <span className="text-muted-foreground">
        {shot.seconds === null ? copy.noVoice : copy.noVoiceSeconds(shot.seconds)}
      </span>
    )
  return lines.map((line, at) => (
    <Fragment key={line.id}>
      {at ? '\n' : ''}
      {line.text}
    </Fragment>
  ))
}

function MotionChip({
  motion,
  starts,
  selected,
  unread,
  onOpen,
  onPick,
}: {
  motion: MotionView
  starts: boolean
  selected: boolean
  unread: boolean
  onOpen: () => void
  onPick: (event: PickEvent) => void
}) {
  const copy = useCopy(shotListCopy)

  const span = motion.span ? copy.span(motion.span.from + 1, motion.span.to + 1) : copy.spanLost
  return (
    <button
      type="button"
      className={cn(
        'pointer-events-auto relative z-10 inline-flex max-w-full shrink-0 cursor-pointer items-center gap-1 rounded-sm px-1 text-muted-foreground text-xs tabular-nums outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring',
        selected && 'bg-primary/12 text-foreground',
        !motion.span && 'text-warning-foreground',
      )}
      aria-label={copy.openMotion(motion.id)}
      aria-pressed={selected}
      onClick={(event) => {
        event.stopPropagation()
        if (adding(event)) onPick(event)
        else onOpen()
      }}
      data-testid="motion-chip"
      data-motion={motion.id}
    >
      {unread ? <span className="size-1.5 shrink-0 rounded-full bg-info" /> : null}
      <span className="font-medium text-foreground">{motion.id}</span>
      <span className="truncate">{starts ? span : copy.goesOn((motion.span?.to ?? 0) + 1)}</span>
      {!motion.span ? <Unlink className="size-3" aria-hidden="true" /> : null}
    </button>
  )
}

function Motions({
  shot,
  at,
  state,
  cells,
  full,
  selected,
  unread,
  onOpen,
  onPick,
}: {
  shot: ShotView
  at: number
  state: ShotListState
  cells: Cells<MotionCell>
  full: boolean
  selected: ReadonlySet<string>
  unread: ReadonlySet<string>
  onOpen: (id: string) => void
  onPick: (id: string, event: PickEvent) => void
}) {
  const copy = useCopy(shotListCopy)

  const motions = shotMotions(state, shot)
  return (
    <ul className="flex min-w-0 flex-col gap-1.5" data-testid="row-motions">
      {motions.map((motion) => {
        const starts = (motion.span?.from ?? -1) === at
        return (
          <li key={motion.id} className="flex min-w-0 flex-col gap-0.5" data-testid="row-motion">
            <span className="flex min-w-0 flex-wrap items-center gap-1">
              <MotionChip
                motion={motion}
                starts={starts}
                selected={selected.has(motion.id)}
                unread={unread.has(motion.id)}
                onOpen={() => onOpen(motion.id)}
                onPick={(event) => onPick(motion.id, event)}
              />
              {starts && motion.effect ? (
                <span
                  className={cn(
                    'inline-flex min-w-0 items-center gap-1 truncate text-xs',
                    motion.effect.missing ? 'text-warning-foreground' : 'text-muted-foreground',
                  )}
                  data-testid="row-motion-effect"
                >
                  <Sparkles className="size-3 shrink-0" aria-hidden="true" />
                  <span className="truncate">{copy.effect(motion.effect.name ?? motion.effect.id)}</span>
                </span>
              ) : null}
            </span>
            {starts ? (
              <EditCell<MotionCell>
                id={motion.id}
                field="text"
                label={copy.motionText}
                value={motion.text}
                version={motion.version}
                cells={cells}
                onPick={(event) => onPick(motion.id, event)}
                empty={copy.motionText}
                testId="row-motion-text"
              >
                <Clamped full={full} lines={3}>
                  {motion.text}
                </Clamped>
              </EditCell>
            ) : null}
          </li>
        )
      })}
    </ul>
  )
}

function ShotRow({
  shot,
  at,
  state,
  lines,
  panels,
  focused,
  unread,
  selected,
  full,
  narrow,
  notes,
  cells,
  anchor,
  onFull,
  onPick,
  onFocus,
  onMenu,
  onSelect,
  onOpenMotion,
  onPickMotion,
  drag,
}: {
  shot: ShotView
  at: number
  state: ShotListState
  lines: ReadonlyMap<string, ScriptLineView>
  panels: readonly PanelMark[]
  focused: boolean
  unread: ReadonlySet<string>
  selected: ReadonlySet<string>
  full: boolean
  narrow: boolean
  notes: readonly Comment[] | undefined
  cells: Cells<MotionCell>
  anchor: Anchor
  onFull: () => void
  onPick: (event: PickEvent) => void
  onFocus: (id: string) => void
  onMenu: (element: Element, keyboard: boolean) => void
  onSelect: (checked: boolean) => void
  onOpenMotion: (id: string) => void
  onPickMotion: (id: string, event: PickEvent) => void
  drag: RefDragProps | null
}) {
  const copy = useCopy(shotListCopy)

  const title = copy.shot(shot.number)
  const picked = selected.has(shot.id)
  const row = useRef<HTMLLIElement>(null)
  const editing = cells.editing && shot.motions.includes(cells.editing.id) ? cells.editing.id : ''
  const more = useRowFold(row, `${full}|${editing}`, anchor)
  useFocusOnClick(row, shot.id, onFocus)
  const crossed = panels.length > 1 ? copy.crosses(panels.map((panel) => panel.number).join(listSeparator())) : null
  return (
    <li
      ref={row}
      className={cn(
        'relative flex min-w-0 flex-col gap-2 border-b p-2 pe-9 text-sm data-unread:before:w-[3px] @min-[44rem]:content-start @min-[44rem]:gap-y-1',
        COLUMNS,
        ROW_STATES,
      )}
      id={`shot-${shot.id}`}
      {...{ [FOLD_ROOT_ATTR]: shot.id }}
      data-testid="shot-row"
      data-shot={shot.id}
      data-row-item=""
      {...rowState(picked, focused, unread.has(shot.id))}
      {...{ [ROW_MENU_ATTR]: shot.id }}
    >
      <button
        type="button"
        className="absolute inset-0 cursor-pointer outline-none"
        onClick={onPick}
        aria-pressed={picked}
        aria-current={focused || undefined}
        aria-label={title}
        data-testid="shot-pick"
        data-row-pick=""
      />
      <div
        className="flex min-w-0 flex-wrap items-center gap-2 @min-[44rem]:content-start @min-[44rem]:gap-y-1.5"
        {...(narrow ? {} : { [MARK_CELL_ATTR]: '' })}
      >
        <span className="flex items-center gap-2">
          <span className="relative z-10 flex">
            <Checkbox
              checked={picked}
              onCheckedChange={(checked) => onSelect(checked === true)}
              aria-label={copy.pick(title)}
              data-testid="shot-select"
            />
          </span>
          <RowNumber drag={drag}>{shot.number}</RowNumber>
        </span>
        <span className="pointer-events-none ms-auto flex flex-wrap items-center gap-1.5 text-muted-foreground text-xs @min-[44rem]:ms-0 @min-[44rem]:basis-full">
          {unread.has(shot.id) ? <UnreadMark own={shot.unread} onPick={onPick} /> : null}
          {notes?.length ? <NotesMark notes={notes} onPick={onPick} /> : null}
          <LineMark shot={shot} onPick={onPick} />
          {crossed ? <span data-testid="row-crosses">{crossed}</span> : null}
        </span>
      </div>
      <div className="flex min-w-0 gap-3 @min-[44rem]:contents">
        <span className="block w-(--frame-width) shrink-0">
          {shot.hasHtml ? (
            <FrameView
              shot={shot.id}
              frame={shot.frame}
              width={state.width}
              height={state.height}
              thumb
              className="rounded-md"
            />
          ) : (
            <span
              className="block rounded-md border border-dashed bg-muted/40"
              style={{ aspectRatio: `${state.width} / ${state.height}` }}
              title={copy.noKeyframe}
              data-testid="row-no-keyframe"
            />
          )}
        </span>
        <span className="min-w-0 flex-1 whitespace-pre-line wrap-anywhere" data-testid="row-voice">
          <Clamped full={full}>
            <Voice lines={shotLines(lines, shot)} shot={shot} />
          </Clamped>
        </span>
      </div>
      <RowCell label={copy.motions} folded={shot.motions.length === 0}>
        <Motions
          shot={shot}
          at={at}
          state={state}
          cells={cells}
          full={full}
          selected={selected}
          unread={unread}
          onOpen={onOpenMotion}
          onPick={onPickMotion}
        />
      </RowCell>
      <RowMenuButton label={copy.menuOf(title)} onMenu={onMenu} />
      {more || full ? <FullTextButton full={full} onToggle={onFull} /> : null}
    </li>
  )
}

function PanelStart({ panel }: { panel: PanelMark }) {
  const copy = useCopy(shotListCopy)

  return (
    <li
      className="flex min-w-0 items-center gap-2 border-b bg-muted/40 px-2 pt-3 pb-1 font-medium text-muted-foreground text-xs"
      data-testid="panel-start"
      data-panel={panel.id}
    >
      <span className="truncate">{copy.panel(panel.number, panel.name)}</span>
    </li>
  )
}

function SeamGap({ from, to }: { from: number; to: number }) {
  const copy = useCopy(shotListCopy)

  return (
    <li
      className="flex min-w-0 items-center gap-1.5 border-b border-dashed bg-warning/6 px-2 py-1 text-warning-foreground text-xs"
      data-testid="seam-open"
    >
      <TriangleAlert className="size-3.5 shrink-0" aria-hidden="true" />
      <span className="min-w-0 truncate">{copy.seam(from, to)}</span>
    </li>
  )
}

export interface ShotListProps {
  shots: readonly ShotView[]
  state: ShotListState
  lines: ReadonlyMap<string, ScriptLineView>
  focused: string | null
  unread: ReadonlySet<string>
  selected: ReadonlySet<string>
  pickAll: PickAll
  marked: ReadonlyMap<string, readonly Comment[]>
  cells: Cells<MotionCell>
  onPick: (id: string, adding: boolean) => void
  onFocus: (id: string) => void
  onMenu: (id: string, element: Element, keyboard: boolean) => void
  onSelect: (id: string, checked: boolean) => void
  onSelection: (next: ReadonlySet<string>) => void
  onPickAll: () => void
  onOpenMotion: (id: string) => void
  dragOf?: ((id: string) => RefDragProps | null) | null
}

export function ShotList({
  shots,
  state,
  lines,
  focused,
  unread,
  selected,
  pickAll,
  marked,
  cells,
  onPick,
  onFocus,
  onMenu,
  onSelect,
  onSelection,
  onPickAll,
  onOpenMotion,
  dragOf,
}: ShotListProps) {
  const sole = selected.size === 1 ? [...selected][0] : null
  const [full, setFull] = useState<ReadonlySet<string>>(new Set())
  const [anchor] = useState(() => new Anchor())
  const { ref, narrow } = useNarrow()
  const box = useMarquee(ref, selected, onSelection)
  useUncoverEdited(box ? null : (sole ?? null), cells.editing?.id ?? null)
  const starts = panelStarts(state)
  const whole = shots.length === state.shots.length
  const pick = (id: string, event: PickEvent) => {
    anchor.set(id)
    const range = event.shiftKey && focused && ref.current ? rangeOf(rowOrder(ref.current), focused, id) : null
    if (range) {
      onSelection(new Set(adding(event) ? [...selected, ...range] : range))
      return
    }
    onFocus(id)
    onPick(id, adding(event))
  }
  const fold = (id: string) => {
    anchor.set(id)
    setFull((now) => toggled(now, id))
  }
  return (
    <div
      ref={ref}
      className="@container relative -mx-2"
      style={{ '--frame-width': frameWidth(state.width, state.height) } as CSSProperties}
      onPointerDownCapture={(event) => anchor.setFrom(event.target)}
    >
      <div
        className={cn('flex h-10 items-center border-b px-2 pe-9 text-muted-foreground text-xs', COLUMNS)}
        data-testid="shot-heads"
      >
        <PickAllBox state={pickAll} narrow={narrow} onToggle={onPickAll} />
        {HEADS().map((head) => (
          <span key={head} className="@max-[44rem]:hidden" aria-hidden="true">
            {head}
          </span>
        ))}
      </div>
      <ol className="flex flex-col" data-testid="shot-rows">
        {shots.map((shot) => {
          const at = shot.number - 1
          const start = whole ? starts.get(shot.id) : undefined
          const next = state.shots[at + 1]
          const gap = whole && next && openSeam(state, shot.id)
          return (
            <Fragment key={shot.id}>
              {start ? <PanelStart panel={start} /> : null}
              <ShotRow
                shot={shot}
                at={at}
                state={state}
                lines={lines}
                panels={shotPanels(state, shot)}
                focused={shot.id === focused}
                unread={unread}
                selected={selected}
                full={full.has(shot.id)}
                narrow={narrow}
                notes={marked.get(shot.id)}
                cells={cells}
                anchor={anchor}
                onFull={() => fold(shot.id)}
                onPick={(event) => pick(shot.id, event)}
                onFocus={onFocus}
                onMenu={(element, keyboard) => onMenu(shot.id, element, keyboard)}
                onSelect={(checked) => {
                  onFocus(shot.id)
                  onSelect(shot.id, checked)
                }}
                onOpenMotion={onOpenMotion}
                onPickMotion={(id, event) => {
                  if (adding(event)) onPick(id, true)
                }}
                drag={dragOf?.(shot.id) ?? null}
              />
              {gap && next ? <SeamGap from={shot.number} to={next.number} /> : null}
            </Fragment>
          )
        })}
      </ol>
      <MarqueeBox box={box} />
    </div>
  )
}
