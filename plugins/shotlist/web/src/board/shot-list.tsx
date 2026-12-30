import { listSeparator } from '@dfs/contracts'
import {
  MarqueeBox,
  ROW_STATES,
  RowNumber,
  rowState,
  toggled,
  useFocusOnClick,
  useUncoverEdited,
} from '@dfs/ui/components/board-rows'
import { EditCell } from '@dfs/ui/components/cell-edit'
import { MARK_CELL_ATTR, MarkTip, TipBody, TipLine } from '@dfs/ui/components/mark-tip'
import { adding, Clamped, FullTextButton, type PickEvent, RowMenuButton } from '@dfs/ui/components/table-cells'
import { Button } from '@dfs/ui/components/ui/button'
import { Checkbox } from '@dfs/ui/components/ui/checkbox'
import { timeRange } from '@dfs/ui/lib/board-time'
import type { Cells } from '@dfs/ui/lib/cell-drafts'
import { useCopy } from '@dfs/ui/lib/language'
import { ROW_MENU_ATTR, rangeOf, rowOrder, useMarquee } from '@dfs/ui/lib/marquee'
import type { RefDragProps } from '@dfs/ui/lib/ref-drag'
import { Anchor, FOLD_ROOT_ATTR, FOLDED_ATTR, useRowFold } from '@dfs/ui/lib/row-fold'
import { type StepRow, useRowKeys, useSteady } from '@dfs/ui/lib/row-keys'
import type { PickAll } from '@dfs/ui/lib/select-all'
import { cn } from '@dfs/ui/lib/utils'
import { Maximize2, Sparkles, TriangleAlert, Unlink } from 'lucide-react'
import { type CSSProperties, Fragment, memo, useMemo, useRef, useState } from 'react'
import {
  frameCellRem,
  type MotionView,
  type ScriptLineView,
  type ShotListState,
  type ShotView,
} from '../../../shared/api'
import type { TimedShot } from '../../../shared/timeline'
import { shotListCopy } from '../copy/board/shot-list'
import { lineIssue, openSeam, panelStarts, shotLines, shotMotions, shotPanels } from './format'
import { FrameView } from './frame-view'
import type { Mode } from './header'
import { type PanelOverlap, panelOverlaps } from './panel-links'
import { TargetNotes } from './review-marks'
import { ESTIMATED, panelCode, secondsOf, shotCode, startText } from './shot-names'
import { UnreadMark } from './unread'

export interface MotionCell {
  id: string
  field: 'text'
}

const MOTIONS_SHOWN = 4

const CARD_WIDTHS = { portrait: 'clamp(8.5rem, 13cqi, 13rem)', landscape: 'clamp(13rem, 24cqi, 22rem)' }

function frameSizes(width: number, height: number) {
  return {
    '--frame-row': `${frameCellRem('row', width, height)}rem`,
    '--frame-compact': `${frameCellRem('compact', width, height)}rem`,
    '--card-width': width > height ? CARD_WIDTHS.landscape : CARD_WIDTHS.portrait,
  } as CSSProperties
}

function LineMark({ shot, onPick }: { shot: ShotView; onPick: (event: PickEvent) => void }) {
  const copy = useCopy(shotListCopy)

  const state = shot.lineState
  if (!state || !lineIssue(shot)) return null
  const lines = [
    state.lost.length ? copy.lost(state.lost.length) : '',
    state.broken === 'panel' ? copy.missingPanel : state.broken ? copy[state.broken] : '',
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

  const span = motion.span ? copy.span(shotCode(motion.span.from), shotCode(motion.span.to)) : copy.spanLost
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
      <TargetNotes id={motion.id} />
      <span className="max-w-full truncate font-medium text-foreground" title={motion.id}>
        {motion.id}
      </span>
      <span className="truncate">{starts ? span : copy.goesOn(shotCode(motion.span?.to ?? 0))}</span>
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
  const lead = motions.find((motion) => motion.span?.from === at) ?? motions[0]
  return (
    <ul className="flex min-w-0 flex-col gap-1.5" data-testid="row-motions">
      {motions.map((motion, index) => {
        const starts = (motion.span?.from ?? -1) === at
        return (
          <li
            key={motion.id}
            className="flex min-w-0 flex-col gap-0.5"
            data-testid="row-motion"
            data-starts={starts || undefined}
            data-lead={motion === lead || undefined}
            {...(motion === lead ? {} : { [FOLDED_ATTR]: '' })}
          >
            <span className="motion-meta flex min-w-0 shrink-0 flex-wrap items-center gap-1">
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
                    'shot-effect inline-flex min-w-0 items-center gap-1 truncate text-xs',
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
            {motion === lead && motions.length > 1 ? (
              <span className="shot-more shrink-0 text-muted-foreground text-xs tabular-nums">
                {copy.moreMotions(motions.length - 1)}
              </span>
            ) : null}
            {index === MOTIONS_SHOWN - 1 && motions.length > MOTIONS_SHOWN ? (
              <span className="shot-rest shrink-0 text-muted-foreground text-xs tabular-nums">
                {copy.moreMotions(motions.length - MOTIONS_SHOWN)}
              </span>
            ) : null}
          </li>
        )
      })}
    </ul>
  )
}

const NONE: ReadonlySet<string> = new Set()

function within(ids: ReadonlySet<string>, shot: ShotView) {
  return ids.has(shot.id) || shot.motions.some((id) => ids.has(id)) ? ids : NONE
}

interface RowActions {
  pick: (id: string, event: PickEvent) => void
  pickMotion: (id: string, event: PickEvent) => void
  focus: (id: string) => void
  menu: ShotListProps['onMenu']
  check: (id: string, checked: boolean) => void
  fold: (id: string) => void
  zoom: (id: string) => void
  openMotion: (id: string) => void
  drag: (id: string) => RefDragProps | null
}

const ShotRow = memo(function ShotRow({
  entry,
  state,
  lines,
  focused,
  segment,
  gap,
  unread,
  selected,
  full,
  cells,
  anchor,
  draggable,
  act,
}: {
  entry: TimedShot<ShotView>
  state: ShotListState
  lines: ReadonlyMap<string, ScriptLineView>
  focused: boolean
  segment: boolean
  gap: string | null
  unread: ReadonlySet<string>
  selected: ReadonlySet<string>
  full: boolean
  cells: Cells<MotionCell>
  anchor: Anchor
  draggable: boolean
  act: RowActions
}) {
  const copy = useCopy(shotListCopy)

  const { shot, at } = entry
  const panels = shotPanels(state, shot)
  const onPick = (event: PickEvent) => act.pick(shot.id, event)
  const title = shotCode(shot.number - 1)
  const picked = selected.has(shot.id)
  const row = useRef<HTMLLIElement>(null)
  const editing = cells.editing && shot.motions.includes(cells.editing.key.id) ? cells.editing.key.id : ''
  const more = useRowFold(row, `${full}|${editing}`, anchor)
  useFocusOnClick(row, shot.id, act.focus)
  const codes = panels.map((panel) => panelCode(panel.number - 1)).join(listSeparator())
  return (
    <li
      ref={row}
      className={cn(
        'shot-row board-row shot-columns relative min-w-0 rounded-md text-sm data-unread:before:w-[3px]',
        ROW_STATES,
      )}
      id={`shot-${shot.id}`}
      {...{ [FOLD_ROOT_ATTR]: shot.id }}
      data-testid="shot-row"
      data-shot={shot.id}
      data-row-item=""
      data-full={full || undefined}
      data-segment={segment || undefined}
      {...rowState(picked, focused, unread.has(shot.id))}
      {...{ [ROW_MENU_ATTR]: shot.id }}
    >
      <button
        type="button"
        className="absolute inset-0 cursor-pointer rounded-md outline-none"
        onClick={onPick}
        aria-pressed={picked}
        aria-current={focused || undefined}
        aria-label={title}
        data-testid="shot-pick"
        data-row-pick=""
      />
      <div
        className="shot-mark flex min-w-0 flex-col gap-0.5 text-muted-foreground text-xs tabular-nums"
        {...{ [MARK_CELL_ATTR]: '' }}
      >
        <span className="flex items-center gap-1.5">
          <span className="relative z-10 flex">
            <Checkbox
              checked={picked}
              onCheckedChange={(checked) => act.check(shot.id, checked === true)}
              aria-label={copy.pick(title)}
              data-testid="shot-select"
            />
          </span>
          <RowNumber drag={draggable ? act.drag(shot.id) : null} className="board-code rounded-md font-semibold">
            {shotCode(at)}
          </RowNumber>
        </span>
        <span className="shot-start pointer-events-none whitespace-nowrap">{startText(entry)}</span>
        <span className="shot-flags pointer-events-none flex flex-wrap items-center gap-1.5 empty:hidden">
          {unread.has(shot.id) ? <UnreadMark own={shot.unread} onPick={onPick} /> : null}
          <TargetNotes id={shot.id} onPick={onPick} />
          <LineMark shot={shot} onPick={onPick} />
          {gap ? (
            <span className="shot-gap items-center text-warning-foreground" title={gap} data-testid="card-seam-open">
              <TriangleAlert className="size-3.5" aria-hidden="true" />
              <span className="sr-only">{gap}</span>
            </span>
          ) : null}
        </span>
        <span className="board-row-actions flex">
          {more || full ? <FullTextButton full={full} onToggle={() => act.fold(shot.id)} /> : null}
          <RowMenuButton
            label={copy.menuOf(title)}
            onMenu={(element, keyboard) => act.menu(shot.id, element, keyboard)}
          />
        </span>
      </div>
      <div className="shot-frame min-w-0">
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
        <Button
          variant="secondary"
          size="icon-xs"
          className="shot-zoom bg-background shadow-sm hover:bg-accent"
          aria-label={copy.zoom(title)}
          title={copy.zoom(title)}
          onClick={(event) => {
            event.stopPropagation()
            act.zoom(shot.id)
          }}
          data-testid="shot-zoom"
        >
          <Maximize2 />
        </Button>
      </div>
      <div className="shot-voice min-w-0 whitespace-pre-line wrap-anywhere" data-testid="row-voice">
        <Clamped full={full}>
          <Voice lines={shotLines(lines, shot)} shot={shot} />
        </Clamped>
        {panels.length > 1 ? (
          <span className="shot-crosses block text-muted-foreground text-xs" data-testid="row-crosses">
            {copy.crosses(codes)}
          </span>
        ) : null}
      </div>
      <div className="shot-motions min-w-0 text-foreground/85">
        <Motions
          shot={shot}
          at={at}
          state={state}
          cells={cells}
          full={full}
          selected={selected}
          unread={unread}
          onOpen={act.openMotion}
          onPick={act.pickMotion}
        />
      </div>
      <span
        className="shot-seconds whitespace-nowrap text-muted-foreground text-xs tabular-nums"
        data-testid="row-seconds"
      >
        {copy.seconds(secondsOf(entry), entry.estimated ? ESTIMATED : '')}
      </span>
      <span className="shot-panel truncate text-muted-foreground text-xs" data-testid="card-panel">
        {panels.length === 1 ? `${codes} ${panels[0]?.name ?? ''}` : codes}
      </span>
    </li>
  )
})

function PanelStart({ overlap }: { overlap: PanelOverlap }) {
  const { panel, start, end, estimated } = overlap
  return (
    <li
      className="panel-start flex min-w-0 items-center gap-2 border-border/60 border-t px-3 py-1.5 text-sm"
      data-testid="panel-start"
      data-panel={panel.id}
    >
      <span className="shrink-0 rounded-md bg-muted px-1.5 font-semibold text-muted-foreground text-xs tabular-nums leading-5">
        {panelCode(panel.number - 1)}
      </span>
      <span className="truncate font-semibold" title={panel.name}>
        {panel.name}
      </span>
      <span className="shrink-0 text-muted-foreground text-xs tabular-nums">
        {timeRange(start, end, estimated ? ESTIMATED : '')}
      </span>
    </li>
  )
}

function SeamGap({ text }: { text: string }) {
  return (
    <li
      className="seam-open flex min-w-0 items-center gap-1.5 px-3 py-0.5 text-warning-foreground text-xs"
      data-testid="seam-open"
    >
      <TriangleAlert className="size-3.5 shrink-0" aria-hidden="true" />
      <span className="min-w-0 truncate">{text}</span>
    </li>
  )
}

export interface ShotListProps {
  shots: readonly TimedShot<ShotView>[]
  all: readonly TimedShot<ShotView>[]
  mode: Exclude<Mode, 'strip'>
  state: ShotListState
  lines: ReadonlyMap<string, ScriptLineView>
  focused: string | null
  unread: ReadonlySet<string>
  selected: ReadonlySet<string>
  pickAll: PickAll
  cells: Cells<MotionCell>
  onPick: (id: string, adding: boolean) => void
  onFocus: (id: string) => void
  onStep: StepRow
  onMenu: (id: string, element: Element, keyboard: boolean) => void
  onSelect: (id: string, checked: boolean) => void
  onSelection: (next: ReadonlySet<string>) => void
  onPickAll: () => void
  onZoom: (id: string) => void
  onOpenMotion: (id: string) => void
  dragOf?: ((id: string) => RefDragProps | null) | null
}

export function ShotList({
  shots,
  all,
  mode,
  state,
  lines,
  focused,
  unread,
  selected,
  pickAll,
  cells,
  onPick,
  onFocus,
  onStep,
  onMenu,
  onSelect,
  onSelection,
  onPickAll,
  onZoom,
  onOpenMotion,
  dragOf,
}: ShotListProps) {
  const copy = useCopy(shotListCopy)

  const sole = selected.size === 1 ? [...selected][0] : null
  const [full, setFull] = useState<ReadonlySet<string>>(new Set())
  const [anchor] = useState(() => new Anchor())
  const ref = useRef<HTMLDivElement>(null)
  const rows = useRef<HTMLOListElement>(null)
  const box = useMarquee(ref, selected, onSelection)
  useUncoverEdited(box ? null : (sole ?? null), cells.editing?.key.id ?? null)
  const starts = useMemo(() => panelStarts(state), [state])
  const overlaps = useMemo(
    () => new Map(panelOverlaps(state, lines, all).map((overlap) => [overlap.panel.id, overlap])),
    [state, lines, all],
  )
  const whole = shots.length === state.shots.length
  const here = new Set(all.find((entry) => entry.shot.id === focused)?.shot.panels)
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
  useRowKeys(rows, focused, onStep, () =>
    mode === 'grid' && rows.current ? getComputedStyle(rows.current).gridTemplateColumns.split(' ').length : 1,
  )
  const act = useSteady({
    pick,
    pickMotion: (id: string, event: PickEvent) => {
      if (adding(event)) onPick(id, true)
    },
    focus: onFocus,
    menu: onMenu,
    check: (id: string, checked: boolean) => {
      onFocus(id)
      onSelect(id, checked)
    },
    fold,
    zoom: onZoom,
    openMotion: onOpenMotion,
    drag: (id: string) => dragOf?.(id) ?? null,
  })
  const { disabled } = cells
  const draft = useSteady({ start: cells.start, discard: cells.discard, save: cells.save })
  const resting = useMemo<Cells<MotionCell>>(() => ({ editing: null, disabled, ...draft }), [disabled, draft])
  const edited = cells.editing?.key.id
  return (
    <div
      ref={ref}
      className="@container relative"
      data-mode={mode}
      style={frameSizes(state.width, state.height)}
      onPointerDownCapture={(event) => anchor.setFrom(event.target)}
    >
      <div className="shot-columns shot-head board-head text-muted-foreground text-xs" data-testid="shot-heads">
        <span className="flex items-center gap-1.5">
          <Checkbox
            checked={pickAll === 'all'}
            indeterminate={pickAll === 'some'}
            onCheckedChange={onPickAll}
            aria-label={copy.pickAll}
            data-testid="pick-all"
          />
          {copy.number}
        </span>
        {copy.heads.map((head, index) => (
          <span key={head} className={cn('whitespace-nowrap', index === copy.heads.length - 1 && 'text-end')}>
            {head}
          </span>
        ))}
      </div>
      <ol ref={rows} className="shot-rows" data-testid="shot-rows">
        {shots.map((entry) => {
          const { shot, at } = entry
          const start = whole ? starts.get(shot.id) : undefined
          const overlap = start && overlaps.get(start.id)
          const before = state.shots[at - 1]
          const next = state.shots[at + 1]
          const gapBefore = whole && before && openSeam(state, before.id)
          const gapAfter = whole && next && openSeam(state, shot.id)
          return (
            <Fragment key={shot.id}>
              {overlap ? <PanelStart overlap={overlap} /> : null}
              <ShotRow
                entry={entry}
                state={state}
                lines={lines}
                focused={shot.id === focused}
                segment={shot.panels.some((panel) => here.has(panel))}
                gap={gapBefore ? copy.seam(shotCode(at - 1), shotCode(at)) : null}
                unread={within(unread, shot)}
                selected={within(selected, shot)}
                full={full.has(shot.id)}
                cells={edited && shot.motions.includes(edited) ? cells : resting}
                anchor={anchor}
                draggable={Boolean(dragOf)}
                act={act}
              />
              {gapAfter ? <SeamGap text={copy.seam(shotCode(at), shotCode(at + 1))} /> : null}
            </Fragment>
          )
        })}
      </ol>
      <MarqueeBox box={box} />
    </div>
  )
}
