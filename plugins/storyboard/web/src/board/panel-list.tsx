import { copyOf } from '@dfs/contracts'
import { ChevronDown, ChevronRight, CornerRightDown, Plus, TriangleAlert } from 'lucide-react'
import { Fragment, type ReactNode, useLayoutEffect, useRef, useState } from 'react'
import { Checkbox } from '@/components/ui/checkbox'
import type { RefDragProps } from '@/lib/ref-drag'
import { cn } from '@/lib/utils'
import { frameCellRem, type PanelView, type ShotView } from '../../../shared/api'
import { panelListCopy } from '../copy/board/panel-list'
import { useCopy } from '../lib/language'
import { StageMarks } from './build-status'
import type { Cells } from './cell-edit'
import type { Comment } from './comments'
import { missingOf, panelSeconds, shotVoice, titleAt, voiceOf } from './format'
import { FrameView } from './frame-view'
import type { ItemDialog } from './item-dialogs'
import { MARK_CELL_ATTR, MarkTip, shownOf, TipBody, TipLine } from './mark-tip'
import { ownBottom, rangeOf, rowOrder, useMarquee } from './marquee'
import { MaterialStrip } from './material-thumb'
import { PANEL_MENU_ATTR } from './panel-menu-model'
import { uncover } from './picked-bar'
import { Anchor, FOLD_ROOT_ATTR, FOLDED_ATTR, rowOf, useRowFold } from './row-fold'
import type { PickAll } from './select-all'
import { adding, Clamped, EditCell, FullTextButton, type PickEvent, RowMenuButton } from './table-cells'
import { ListenButton, TakeButton } from './take-button'
import { hasTakes } from './takes'

const THUMBS_SHOWN = 8

interface PanelsProps {
  panels: readonly PanelView[]
  all: readonly PanelView[]
  shotsOf: (panel: PanelView) => readonly ShotView[]
  width: number
  height: number
  current: string | null
  selected: ReadonlySet<string>
  pickAll: PickAll
  marked: ReadonlyMap<string, readonly Comment[]>
  highlight: string | null
  expanded: ReadonlySet<string>
  disabled: boolean
  cells: Cells
  onExpand: (panel: string, open: boolean) => void
  onPick: (id: string, adding: boolean) => void
  onMenu: (id: string, element: Element, keyboard: boolean) => void
  onDialog: (dialog: ItemDialog) => void
  onSelect: (id: string, checked: boolean) => void
  onSelection: (next: ReadonlySet<string>) => void
  onPickAll: () => void
  onMissing: (panel: string) => void
  onAdd: (() => void) | null
  dragOf?: ((id: string) => RefDragProps | null) | null
}

const COLUMNS =
  '@min-[44rem]:grid @min-[44rem]:grid-cols-[4.5rem_minmax(0,5fr)_minmax(0,5fr)_minmax(12rem,4fr)_minmax(0,3fr)] @min-[44rem]:gap-x-4'
const HEADS = (): readonly string[] => copyOf(panelListCopy).heads
const NARROW_REM = 44

function thumbWidth(width: number, height: number) {
  return `${frameCellRem('row', width, height)}rem`
}

function Cell({ label, folded, children }: { label: string; folded: boolean; children: ReactNode }) {
  return (
    <div
      className={cn('flex min-w-0 flex-col gap-1', folded && '@max-[44rem]:hidden')}
      {...(folded ? { [FOLDED_ATTR]: '' } : {})}
    >
      <span className="text-muted-foreground text-xs @min-[44rem]:hidden">{label}</span>
      {children}
    </div>
  )
}

const NOTES_SHOWN = 3
const HEAD_CHARS = 40

function VoiceLines({ lines, onPlay }: { lines: PanelView['lines']; onPlay: (line: string) => void }) {
  const copy = useCopy(panelListCopy)

  return lines.map((line, at) => {
    const chars = [...line.text]
    const tail = line.take ? chars.slice(-2).join('') : ''
    return (
      <Fragment key={line.id}>
        {at ? '\n' : ''}
        {line.take ? chars.slice(0, -2).join('') : line.text}
        {line.take ? (
          <span className="whitespace-nowrap">
            {tail}
            <TakeButton take={line.take} name={copy.line(at + 1)} onPlay={() => onPlay(line.id)} />
          </span>
        ) : null}
      </Fragment>
    )
  })
}

function headOf(text: string) {
  const flat = text.replace(/\s+/g, ' ').trim()
  const head = flat.split(/(?<=[\u3002\uff01\uff1f!?\uff1b;])/)[0] ?? flat
  return head.length > HEAD_CHARS ? `${head.slice(0, HEAD_CHARS)}…` : head
}

type Notes = readonly Comment[] | undefined

function NotesMark({ notes, onPick }: { notes: readonly Comment[]; onPick: (event: PickEvent) => void }) {
  const copy = useCopy(panelListCopy)

  const { shown, rest } = shownOf(notes, NOTES_SHOWN)
  return (
    <MarkTip
      onPick={onPick}
      tip={
        <TipBody
          title={copy.notes(notes.length)}
          lines={shown.map((note) => <TipLine key={note.id}>{headOf(note.text)}</TipLine>)}
          more={rest ? copy.more(rest) : null}
        />
      }
    >
      <span
        className="pointer-events-auto relative z-10 flex size-3 items-center justify-center"
        role="img"
        aria-label={copy.notes(notes.length)}
        data-testid="row-marked"
      >
        <span className="size-1.5 rounded-full bg-info" />
      </span>
    </MarkTip>
  )
}

function MissingMark({ panel, onOpen }: { panel: PanelView; onOpen: () => void }) {
  const copy = useCopy(panelListCopy)

  const items = missingOf(panel)
  if (items.length === 0) return null
  const { shown, rest } = shownOf(items)
  return (
    <MarkTip
      onPress={onOpen}
      tip={
        <TipBody
          title={copy.missing(items.length)}
          lines={shown.map((item) => (
            <TipLine key={item.key} tag={item.gone ? copy.gone : copy.unlinked}>
              {item.name}
            </TipLine>
          ))}
          more={rest ? copy.moreItems(rest) : null}
        />
      }
    >
      <button
        type="button"
        className="pointer-events-auto relative z-10 flex cursor-pointer items-center gap-0.5 rounded-sm text-warning-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
        aria-label={copy.missing(items.length)}
        data-testid="row-missing"
      >
        <TriangleAlert className="size-3.5" aria-hidden="true" />
        {items.length}
      </button>
    </MarkTip>
  )
}

function Marks({
  panel,
  notes,
  onPick,
  onMissing,
}: {
  panel: PanelView
  notes: Notes
  onPick: (event: PickEvent) => void
  onMissing: () => void
}) {
  return (
    <span className="flex flex-wrap items-center gap-1.5 text-muted-foreground text-xs tabular-nums">
      {notes?.length ? <NotesMark notes={notes} onPick={onPick} /> : null}
      <MissingMark panel={panel} onOpen={onMissing} />
      <StageMarks panel={panel} tips={{ level: 'panel', onPick }} />
    </span>
  )
}

function TransitionNote({ label, text, full }: { label: string; text: string; full: boolean }) {
  return (
    <span className="flex min-w-0 items-start gap-1.5 text-muted-foreground text-xs" data-testid="panel-transition">
      <CornerRightDown className="mt-px size-3.5 shrink-0" aria-hidden="true" />
      <Clamped full={full} className="min-w-0">
        <span className="font-medium text-foreground">{label}</span>
        {text}
      </Clamped>
    </span>
  )
}

function RowNumber({
  drag,
  className,
  children,
}: {
  drag: RefDragProps | null
  className?: string
  children: ReactNode
}) {
  return (
    <span
      {...drag}
      className={cn(
        'font-medium tabular-nums',
        drag ? 'relative z-10 cursor-grab rounded-sm active:cursor-grabbing' : 'pointer-events-none',
        className,
      )}
    >
      {children}
    </span>
  )
}

function editingIn(cells: Cells, id: string) {
  return cells.editing?.id === id ? cells.editing.field : ''
}

function ShotRow({
  panel,
  shot,
  width,
  height,
  current,
  selected,
  full,
  notes,
  cells,
  anchor,
  onFull,
  onPick,
  onFrame,
  onMenu,
  onSelect,
  drag,
}: {
  panel: PanelView
  shot: ShotView
  width: number
  height: number
  current: boolean
  selected: boolean
  full: boolean
  notes: Notes
  cells: Cells
  anchor: Anchor
  onFull: () => void
  onPick: (event: PickEvent) => void
  onFrame: () => void
  onMenu: (element: Element, keyboard: boolean) => void
  onSelect: (checked: boolean) => void
  drag: RefDragProps | null
}) {
  const copy = useCopy(panelListCopy)

  const voice = shotVoice(panel, shot)
  const row = useRef<HTMLLIElement>(null)
  const more = useRowFold(row, `${full}|${editingIn(cells, shot.id)}`, anchor)
  const frame = (
    <span className="block w-full" style={{ width: thumbWidth(width, height) }}>
      {shot.hasHtml ? (
        <FrameView shot={shot.id} frame={shot.frame} width={width} height={height} thumb className="rounded-md" />
      ) : (
        <span
          className="block rounded-md border border-dashed bg-muted/40"
          style={{ aspectRatio: `${width} / ${height}` }}
          title={copy.noKeyframe}
        />
      )}
    </span>
  )
  return (
    <li
      className={cn(
        'relative flex min-w-0 gap-2 rounded-lg p-1.5 pe-9 hover:bg-accent/50',
        selected && 'bg-accent/60',
        current && 'bg-accent hover:bg-accent',
      )}
      ref={row}
      id={`item-${shot.id}`}
      {...{ [FOLD_ROOT_ATTR]: '' }}
      data-testid="shot-row"
      data-shot={shot.id}
      data-selected={selected || undefined}
      {...{ [PANEL_MENU_ATTR]: shot.id }}
    >
      <button
        type="button"
        className="absolute inset-0 cursor-pointer rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring"
        onClick={onPick}
        aria-pressed={selected}
        aria-current={current || undefined}
        aria-label={copy.shot(shot.number)}
      />
      <span className="relative z-10 flex h-fit items-center gap-1.5">
        <Checkbox
          checked={selected}
          onCheckedChange={(checked) => onSelect(checked === true)}
          aria-label={copy.pickShot(shot.number)}
          data-testid="shot-select"
        />
      </span>
      <RowNumber drag={drag} className="w-8 shrink-0 text-xs leading-5">
        {shot.number}
      </RowNumber>
      {shot.hasHtml ? (
        <button
          type="button"
          className="relative z-10 h-fit shrink-0 cursor-zoom-in rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label={copy.viewShot(shot.number)}
          onClick={onFrame}
          data-testid="shot-frame"
          {...drag}
        >
          {frame}
        </button>
      ) : (
        <span className="pointer-events-none shrink-0">{frame}</span>
      )}
      <span className="flex min-w-0 flex-1 flex-col items-start gap-1">
        <span className="pointer-events-none flex flex-wrap items-center gap-1.5">
          <StageMarks panel={shot} tips={{ level: 'shot', onPick }} />
          {notes?.length ? <NotesMark notes={notes} onPick={onPick} /> : null}
        </span>
        <Clamped full={full} className="pointer-events-none" testId="shot-voice">
          {voice || <span className="text-muted-foreground">{copy.noVoice}</span>}
        </Clamped>
        <EditCell
          id={shot.id}
          field="motion"
          value={shot.motion}
          version={shot.version}
          cells={cells}
          onPick={onPick}
          empty={copy.motion}
          className="w-full text-muted-foreground text-xs"
          testId="shot-motion-cell"
        >
          <Clamped full={full}>
            {copy.motionColon}
            {shot.motion}
          </Clamped>
        </EditCell>
        <EditCell
          id={shot.id}
          field="transition"
          value={shot.transition}
          version={shot.version}
          cells={cells}
          onPick={onPick}
          empty={copy.transition}
          className="w-full text-xs"
          testId="shot-transition-cell"
        >
          <TransitionNote label={copy.transitionColon} text={shot.transition} full={full} />
        </EditCell>
      </span>
      <RowMenuButton label={copy.shotMenu(shot.number)} onMenu={onMenu} />
      {more || full ? <FullTextButton full={full} onToggle={onFull} /> : null}
    </li>
  )
}

function Shots({
  panel,
  shots,
  width,
  height,
  expanded,
  onExpand,
  children,
}: {
  panel: PanelView
  shots: readonly ShotView[]
  width: number
  height: number
  expanded: boolean
  onExpand: (open: boolean) => void
  children: ReactNode
}) {
  const copy = useCopy(panelListCopy)

  const Icon = expanded ? ChevronDown : ChevronRight
  const drawn = shots.filter((shot) => shot.hasHtml).slice(0, THUMBS_SHOWN)
  return (
    <div className="relative z-10 flex min-w-0 flex-col gap-1 @min-[44rem]:col-span-4 @min-[44rem]:col-start-2">
      <button
        type="button"
        className="flex w-fit max-w-full cursor-pointer items-center gap-1.5 rounded-md px-1 text-muted-foreground text-xs outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        aria-expanded={expanded}
        onClick={() => onExpand(!expanded)}
        data-testid="shots-toggle"
      >
        <Icon className="size-3.5 shrink-0" />
        <span className="shrink-0 tabular-nums">
          {shots.length === panel.shots.length
            ? copy.shots(shots.length)
            : copy.shotsOf(shots.length, panel.shots.length)}
        </span>
        {expanded ? null : (
          <span className="flex min-w-0 gap-1 overflow-hidden" aria-hidden="true">
            {drawn.map((shot) => (
              <span key={shot.id} className="shrink-0" style={{ width: `${frameCellRem('strip', width, height)}rem` }}>
                <FrameView
                  shot={shot.id}
                  frame={shot.frame}
                  width={width}
                  height={height}
                  thumb
                  className="rounded-sm"
                />
              </span>
            ))}
          </span>
        )}
      </button>
      {expanded ? (
        <ol className="flex flex-col gap-0.5 border-s ps-2" data-testid="shot-rows">
          {children}
        </ol>
      ) : null}
    </div>
  )
}

function PanelRow({
  panel,
  shots,
  at,
  width,
  height,
  current,
  selected,
  full,
  narrow,
  notes,
  highlighted,
  expanded,
  cells,
  anchor,
  onFull,
  onExpand,
  onPick,
  onMenu,
  onSelect,
  onDialog,
  onMissing,
  children,
  drag,
}: {
  panel: PanelView
  shots: readonly ShotView[]
  at: number
  width: number
  height: number
  current: boolean
  selected: boolean
  full: boolean
  narrow: boolean
  notes: Notes
  highlighted: boolean
  expanded: boolean
  cells: Cells
  anchor: Anchor
  onFull: () => void
  onExpand: (open: boolean) => void
  onPick: (event: PickEvent) => void
  onMenu: (element: Element, keyboard: boolean) => void
  onSelect: (checked: boolean) => void
  onDialog: PanelsProps['onDialog']
  onMissing: () => void
  children: ReactNode
  drag: RefDragProps | null
}) {
  const copy = useCopy(panelListCopy)

  const title = titleAt(panel, at)
  const voice = voiceOf(panel)
  const seconds = panelSeconds(panel)
  const taken = hasTakes([panel])
  const fills = full && !cells.disabled
  const cell = { cells, onPick, version: panel.version, id: panel.id }
  const row = useRef<HTMLLIElement>(null)
  const more = useRowFold(row, `${full}|${editingIn(cells, panel.id)}`, anchor)
  const name = (
    <EditCell
      {...cell}
      field="name"
      value={panel.name}
      empty={copy.name}
      className={cn('font-medium', narrow && 'flex-1')}
      testId="row-name"
    >
      <Clamped full={full} lines={1}>
        {panel.name}
      </Clamped>
    </EditCell>
  )
  return (
    <li
      ref={row}
      className={cn(
        'relative flex min-w-0 flex-col gap-2 rounded-xl p-2 pe-9 text-sm hover:bg-accent/50 @min-[44rem]:content-start @min-[44rem]:gap-y-1',
        COLUMNS,
        selected && 'bg-accent/60',
        (current || highlighted) && 'bg-accent hover:bg-accent',
      )}
      id={`panel-${panel.id}`}
      {...{ [FOLD_ROOT_ATTR]: '' }}
      data-testid="panel-card"
      data-panel={panel.id}
      data-selected={selected || undefined}
      {...{ [PANEL_MENU_ATTR]: panel.id }}
    >
      <button
        type="button"
        className="absolute inset-0 cursor-pointer rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring"
        onClick={onPick}
        aria-pressed={selected}
        aria-current={current || undefined}
        aria-label={title}
        data-testid="panel-pick"
      />
      <div
        className="flex min-w-0 flex-wrap items-center gap-2 @min-[44rem]:content-start @min-[44rem]:gap-y-1.5"
        {...(narrow ? {} : { [MARK_CELL_ATTR]: '' })}
      >
        <span className="flex items-center gap-2">
          <span className="relative z-10 flex">
            <Checkbox
              checked={selected}
              onCheckedChange={(checked) => onSelect(checked === true)}
              aria-label={copy.pick(title)}
              data-testid="panel-select"
            />
          </span>
          <RowNumber drag={drag}>{at + 1}</RowNumber>
        </span>
        {narrow ? name : null}
        <span className="pointer-events-none ms-auto @min-[44rem]:ms-0 @min-[44rem]:basis-full">
          <Marks panel={panel} notes={notes} onPick={onPick} onMissing={onMissing} />
        </span>
      </div>
      <Cell label={copy.voice} folded={!voice && !seconds && !fills}>
        {narrow ? null : name}
        <EditCell
          {...cell}
          field="voice"
          value={voice}
          empty={seconds ? null : copy.voice}
          fill
          layered={taken}
          testId="row-voice"
        >
          <Clamped full={full}>
            <VoiceLines
              lines={panel.lines}
              onPlay={(line) => onDialog({ kind: 'takes', scope: { kind: 'line', panel: panel.id, line } })}
            />
          </Clamped>
        </EditCell>
        {taken && editingIn(cells, panel.id) !== 'voice' ? (
          <ListenButton onListen={() => onDialog({ kind: 'takes', scope: { kind: 'panels', panels: [panel.id] } })} />
        ) : null}
        {!voice && seconds ? <span className="text-muted-foreground tabular-nums">{seconds}</span> : null}
      </Cell>
      <Cell label={copy.visual} folded={!panel.visual && !fills}>
        <EditCell {...cell} field="visual" value={panel.visual} empty={copy.visual} fill testId="row-visual">
          <Clamped full={full}>{panel.visual}</Clamped>
        </EditCell>
      </Cell>
      <Cell label={copy.materials} folded={panel.materials.length === 0 && !fills}>
        <MaterialStrip
          materials={panel.materials}
          width={width}
          height={height}
          onPlay={(material) => onDialog({ kind: 'play', panel: panel.id, material: material.id })}
          onAll={() => onDialog({ kind: 'materials', panel: panel.id })}
          onLink={cells.disabled ? null : () => onDialog({ kind: 'materials', panel: panel.id })}
        />
      </Cell>
      <Cell label={copy.notes2} folded={!panel.notes && !fills}>
        <EditCell
          {...cell}
          field="notes"
          value={panel.notes}
          empty={copy.notes2}
          fill
          className="text-muted-foreground"
          testId="row-notes"
        >
          <Clamped full={full}>{panel.notes}</Clamped>
        </EditCell>
      </Cell>
      {panel.shots.length ? (
        <Shots panel={panel} shots={shots} width={width} height={height} expanded={expanded} onExpand={onExpand}>
          {children}
        </Shots>
      ) : null}
      <RowMenuButton label={copy.menuOf(title)} onMenu={onMenu} />
      {more || full ? <FullTextButton full={full} onToggle={onFull} /> : null}
    </li>
  )
}

function PickAllBox({ state, narrow, onToggle }: { state: PickAll; narrow: boolean; onToggle: () => void }) {
  const copy = useCopy(panelListCopy)

  return (
    <span className="flex w-fit items-center gap-2">
      <Checkbox
        className="cursor-pointer after:absolute after:-inset-2.5 after:content-['']"
        checked={state === 'all'}
        indeterminate={state === 'some'}
        onCheckedChange={onToggle}
        aria-label={state === 'none' ? copy.pickAll : copy.unpickAll}
        data-testid="pick-all"
      />
      <span aria-hidden="true">{narrow ? copy.pickAll : copy.number}</span>
    </span>
  )
}

function uncoverRow(id: string | null) {
  const element = id && rowOf(id)
  if (element) uncover(element, ownBottom(element))
}

function useUncoverEdited(sole: string | null, editing: string | null) {
  useLayoutEffect(() => {
    uncoverRow(editing ?? sole)
    const element = editing && rowOf(editing)
    if (!element) return
    const observer = new ResizeObserver(() => uncoverRow(editing))
    observer.observe(element)
    return () => observer.disconnect()
  }, [sole, editing])
}

function useNarrow() {
  const ref = useRef<HTMLDivElement>(null)
  const [narrow, setNarrow] = useState(false)
  useLayoutEffect(() => {
    const element = ref.current
    if (!element) return
    const measure = () => {
      const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
      setNarrow(element.getBoundingClientRect().width < NARROW_REM * rem)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  return { ref, narrow }
}

function toggled(set: ReadonlySet<string>, id: string) {
  const next = new Set(set)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  return next
}

export function PanelList({
  panels,
  all,
  shotsOf,
  width,
  height,
  current,
  selected,
  pickAll,
  marked,
  highlight,
  expanded,
  disabled,
  cells,
  onExpand,
  onPick,
  onMenu,
  onDialog,
  onSelect,
  onSelection,
  onPickAll,
  onMissing,
  onAdd,
  dragOf,
}: PanelsProps) {
  const copy = useCopy(panelListCopy)

  const sole = selected.size === 1 ? [...selected][0] : null
  const [full, setFull] = useState<ReadonlySet<string>>(new Set())
  const [anchor] = useState(() => new Anchor())
  const { ref, narrow } = useNarrow()
  const from = useRef<string | null>(null)
  const box = useMarquee(ref, selected, onSelection)
  useUncoverEdited(box ? null : sole, cells.editing?.id ?? null)
  const pick = (id: string, event: PickEvent) => {
    anchor.set(id)
    const range =
      event.shiftKey && from.current && ref.current ? rangeOf(rowOrder(ref.current), from.current, id) : null
    if (range) {
      onSelection(new Set(adding(event) ? [...selected, ...range] : range))
      return
    }
    from.current = id
    onPick(id, adding(event))
  }
  const check = (id: string, checked: boolean) => {
    from.current = id
    onSelect(id, checked)
  }
  const fold = (id: string) => {
    anchor.set(id)
    setFull((now) => toggled(now, id))
  }
  return (
    <div ref={ref} className="@container relative -mx-2" onPointerDownCapture={(event) => anchor.setFrom(event.target)}>
      <div
        className={cn('flex items-center px-2 pe-9 pb-1.5 text-muted-foreground text-xs', COLUMNS)}
        data-testid="panel-heads"
      >
        <PickAllBox state={pickAll} narrow={narrow} onToggle={onPickAll} />
        {HEADS().map((head) => (
          <span key={head} className="@max-[44rem]:hidden" aria-hidden="true">
            {head}
          </span>
        ))}
      </div>
      <ol className="flex flex-col gap-1" data-testid="panel-rows">
        {panels.map((panel) => {
          const shots = shotsOf(panel)
          return (
            <PanelRow
              key={panel.id}
              panel={panel}
              shots={shots}
              at={all.indexOf(panel)}
              width={width}
              height={height}
              current={panel.id === current}
              selected={selected.has(panel.id)}
              full={full.has(panel.id)}
              narrow={narrow}
              notes={marked.get(panel.id)}
              highlighted={panel.id === highlight}
              expanded={expanded.has(panel.id)}
              cells={cells}
              anchor={anchor}
              onFull={() => fold(panel.id)}
              onExpand={(open) => onExpand(panel.id, open)}
              onPick={(event) => pick(panel.id, event)}
              onMenu={(element, keyboard) => onMenu(panel.id, element, keyboard)}
              onSelect={(checked) => check(panel.id, checked)}
              onDialog={onDialog}
              onMissing={() => onMissing(panel.id)}
              drag={dragOf?.(panel.id) ?? null}
            >
              {shots.map((shot) => (
                <ShotRow
                  key={shot.id}
                  panel={panel}
                  shot={shot}
                  width={width}
                  height={height}
                  current={shot.id === current || shot.id === highlight}
                  selected={selected.has(shot.id)}
                  full={full.has(shot.id)}
                  notes={marked.get(shot.id)}
                  cells={cells}
                  anchor={anchor}
                  onFull={() => fold(shot.id)}
                  onPick={(event) => pick(shot.id, event)}
                  onFrame={() => onDialog({ kind: 'frame', shot: shot.id })}
                  onMenu={(element, keyboard) => onMenu(shot.id, element, keyboard)}
                  onSelect={(checked) => check(shot.id, checked)}
                  drag={dragOf?.(shot.id) ?? null}
                />
              ))}
            </PanelRow>
          )
        })}
        {onAdd ? (
          <li className="min-w-0">
            <button
              type="button"
              disabled={disabled}
              className="flex w-full cursor-pointer items-center justify-center gap-3 rounded-xl border border-dashed p-2 text-muted-foreground text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-64"
              onClick={onAdd}
              data-testid="add-panel-tile"
            >
              <Plus className="size-4" />
              {copy.addPanel}
            </button>
          </li>
        ) : null}
      </ol>
      {box ? (
        <div
          className="pointer-events-none absolute z-20 rounded-sm border border-primary/60 bg-primary/12"
          style={{
            left: box.left,
            top: box.top,
            width: box.right - box.left,
            height: box.bottom - box.top,
          }}
          data-testid="marquee"
        />
      ) : null}
    </div>
  )
}
