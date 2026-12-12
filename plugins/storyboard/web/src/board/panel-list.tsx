import { copyOf } from '@dfs/contracts'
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
import { MARK_CELL_ATTR, MarkTip, shownOf, TipBody, TipLine } from '@dfs/ui/components/mark-tip'
import { adding, Clamped, FullTextButton, type PickEvent, RowMenuButton } from '@dfs/ui/components/table-cells'
import { Checkbox } from '@dfs/ui/components/ui/checkbox'
import { useCopy } from '@dfs/ui/lib/language'
import { rangeOf, rowOrder, useMarquee } from '@dfs/ui/lib/marquee'
import type { RefDragProps } from '@dfs/ui/lib/ref-drag'
import { Anchor, FOLD_ROOT_ATTR, useRowFold } from '@dfs/ui/lib/row-fold'
import type { PickAll } from '@dfs/ui/lib/select-all'
import { cn } from '@dfs/ui/lib/utils'
import { Plus, TriangleAlert } from 'lucide-react'
import { Fragment, useRef, useState } from 'react'
import type { PanelView } from '../../../shared/api'
import { panelListCopy } from '../copy/board/panel-list'
import type { Cells } from './cell-edit'
import type { Comment } from './comments'
import { missingOf, titleAt, voiceOf } from './format'
import type { ItemDialog } from './item-dialogs'
import { MaterialStrip } from './material-thumb'
import { PANEL_MENU_ATTR } from './panel-menu-model'
import type { PanelShots } from './shot-ranges'
import { ShotsLink } from './shots-link'
import { EditCell } from './table-cells'
import { ListenButton, TakeButton } from './take-button'
import { hasTakes } from './takes'
import { UnreadMark } from './unread'

interface PanelsProps {
  panels: readonly PanelView[]
  all: readonly PanelView[]
  shotsOf: (panel: PanelView) => PanelShots | null
  width: number
  height: number
  focused: string | null
  unread: ReadonlySet<string>
  selected: ReadonlySet<string>
  pickAll: PickAll
  marked: ReadonlyMap<string, readonly Comment[]>
  disabled: boolean
  cells: Cells
  onPick: (id: string, adding: boolean) => void
  onFocus: (id: string) => void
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

type Notes = readonly Comment[] | undefined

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
  unread,
  shots,
  onPick,
  onMissing,
}: {
  panel: PanelView
  notes: Notes
  unread: boolean
  shots: PanelShots | null
  onPick: (event: PickEvent) => void
  onMissing: () => void
}) {
  return (
    <span className="flex flex-wrap items-center gap-1.5 text-muted-foreground text-xs tabular-nums">
      {unread ? <UnreadMark own={panel.unread} onPick={onPick} /> : null}
      {notes?.length ? <NotesMark notes={notes} onPick={onPick} /> : null}
      <MissingMark panel={panel} onOpen={onMissing} />
      <ShotsLink shots={shots} />
    </span>
  )
}

function editingIn(cells: Cells, id: string) {
  return cells.editing?.id === id ? cells.editing.field : ''
}

function PanelRow({
  panel,
  shots,
  at,
  width,
  height,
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
  onDialog,
  onMissing,
  drag,
}: {
  panel: PanelView
  shots: PanelShots | null
  at: number
  width: number
  height: number
  focused: boolean
  unread: boolean
  selected: boolean
  full: boolean
  narrow: boolean
  notes: Notes
  cells: Cells
  anchor: Anchor
  onFull: () => void
  onPick: (event: PickEvent) => void
  onFocus: (id: string) => void
  onMenu: (element: Element, keyboard: boolean) => void
  onSelect: (checked: boolean) => void
  onDialog: PanelsProps['onDialog']
  onMissing: () => void
  drag: RefDragProps | null
}) {
  const copy = useCopy(panelListCopy)

  const title = titleAt(panel, at)
  const voice = voiceOf(panel)
  const taken = hasTakes([panel])
  const fills = full && !cells.disabled
  const cell = { cells, onPick, version: panel.version, id: panel.id }
  const row = useRef<HTMLLIElement>(null)
  const more = useRowFold(row, `${full}|${editingIn(cells, panel.id)}`, anchor)
  useFocusOnClick(row, panel.id, onFocus)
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
        'relative flex min-w-0 flex-col gap-2 border-b p-2 pe-9 text-sm data-unread:before:w-[3px] @min-[44rem]:content-start @min-[44rem]:gap-y-1',
        COLUMNS,
        ROW_STATES,
      )}
      id={`panel-${panel.id}`}
      {...{ [FOLD_ROOT_ATTR]: panel.id }}
      data-testid="panel-card"
      data-panel={panel.id}
      data-row-item=""
      {...rowState(selected, focused, unread)}
      {...{ [PANEL_MENU_ATTR]: panel.id }}
    >
      <button
        type="button"
        className="absolute inset-0 cursor-pointer outline-none"
        onClick={onPick}
        aria-pressed={selected}
        aria-current={focused || undefined}
        aria-label={title}
        data-testid="panel-pick"
        data-row-pick=""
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
          <Marks panel={panel} notes={notes} unread={unread} shots={shots} onPick={onPick} onMissing={onMissing} />
        </span>
      </div>
      <RowCell label={copy.voice} folded={!voice && !fills}>
        {narrow ? null : name}
        <EditCell {...cell} field="voice" value={voice} empty={copy.voice} fill layered={taken} testId="row-voice">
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
      </RowCell>
      <RowCell label={copy.visual} folded={!panel.visual && !fills}>
        <EditCell {...cell} field="visual" value={panel.visual} empty={copy.visual} fill testId="row-visual">
          <Clamped full={full}>{panel.visual}</Clamped>
        </EditCell>
      </RowCell>
      <RowCell label={copy.materials} folded={panel.materials.length === 0 && !fills}>
        <MaterialStrip
          materials={panel.materials}
          width={width}
          height={height}
          onPlay={(material) => onDialog({ kind: 'play', panel: panel.id, material: material.id })}
          onAll={() => onDialog({ kind: 'materials', panel: panel.id })}
          onLink={cells.disabled ? null : () => onDialog({ kind: 'materials', panel: panel.id })}
        />
      </RowCell>
      <RowCell label={copy.notes2} folded={!panel.notes && !fills}>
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
      </RowCell>
      <RowMenuButton label={copy.menuOf(title)} onMenu={onMenu} />
      {more || full ? <FullTextButton full={full} onToggle={onFull} /> : null}
    </li>
  )
}

export function PanelList({
  panels,
  all,
  shotsOf,
  width,
  height,
  focused,
  unread,
  selected,
  pickAll,
  marked,
  disabled,
  cells,
  onPick,
  onFocus,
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
  const box = useMarquee(ref, selected, onSelection)
  useUncoverEdited(box ? null : sole, cells.editing?.id ?? null)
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
  const check = (id: string, checked: boolean) => {
    onFocus(id)
    onSelect(id, checked)
  }
  const fold = (id: string) => {
    anchor.set(id)
    setFull((now) => toggled(now, id))
  }
  return (
    <div ref={ref} className="@container relative -mx-2" onPointerDownCapture={(event) => anchor.setFrom(event.target)}>
      <div
        className={cn('flex h-10 items-center border-b px-2 pe-9 text-muted-foreground text-xs', COLUMNS)}
        data-testid="panel-heads"
      >
        <PickAllBox state={pickAll} narrow={narrow} onToggle={onPickAll} />
        {HEADS().map((head) => (
          <span key={head} className="@max-[44rem]:hidden" aria-hidden="true">
            {head}
          </span>
        ))}
      </div>
      <ol className="flex flex-col" data-testid="panel-rows">
        {panels.map((panel) => (
          <PanelRow
            key={panel.id}
            panel={panel}
            shots={shotsOf(panel)}
            at={all.indexOf(panel)}
            width={width}
            height={height}
            focused={panel.id === focused}
            unread={unread.has(panel.id)}
            selected={selected.has(panel.id)}
            full={full.has(panel.id)}
            narrow={narrow}
            notes={marked.get(panel.id)}
            cells={cells}
            anchor={anchor}
            onFull={() => fold(panel.id)}
            onPick={(event) => pick(panel.id, event)}
            onFocus={onFocus}
            onMenu={(element, keyboard) => onMenu(panel.id, element, keyboard)}
            onSelect={(checked) => check(panel.id, checked)}
            onDialog={onDialog}
            onMissing={() => onMissing(panel.id)}
            drag={dragOf?.(panel.id) ?? null}
          />
        ))}
        {onAdd ? (
          <li className="min-w-0 pt-2">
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
      <MarqueeBox box={box} />
    </div>
  )
}
