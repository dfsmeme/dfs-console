import {
  MarqueeBox,
  NotesMark,
  ROW_STATES,
  RowNumber,
  rowState,
  toggled,
  useFocusOnClick,
  useUncoverEdited,
} from '@dfs/ui/components/board-rows'
import { MARK_CELL_ATTR, MarkTip, shownOf, TipBody, TipLine } from '@dfs/ui/components/mark-tip'
import { adding, Clamped, FullTextButton, type PickEvent, RowMenuButton } from '@dfs/ui/components/table-cells'
import { Checkbox } from '@dfs/ui/components/ui/checkbox'
import { useCopy } from '@dfs/ui/lib/language'
import { rangeOf, rowOrder, useMarquee } from '@dfs/ui/lib/marquee'
import type { RefDragProps } from '@dfs/ui/lib/ref-drag'
import { Anchor, FOLD_ROOT_ATTR, useRowFold } from '@dfs/ui/lib/row-fold'
import { type StepRow, useRowKeys, useSteady } from '@dfs/ui/lib/row-keys'
import { cn } from '@dfs/ui/lib/utils'
import { Plus, TriangleAlert } from 'lucide-react'
import { Fragment, memo, useMemo, useRef, useState } from 'react'
import type { PanelView } from '../../../shared/api'
import { browseCopy } from '../copy/board/browse'
import { panelListCopy } from '../copy/board/panel-list'
import type { Cells } from './cell-edit'
import type { Comment } from './comments'
import { missingOf, titleAt, voiceOf } from './format'
import { GroupHead } from './group-head'
import { ESTIMATED, type PanelTime, panelCode, type Timeline, timeCode, toggleGroup } from './groups'
import type { ItemDialog } from './item-dialogs'
import { MaterialStrip } from './material-thumb'
import { PANEL_MENU_ATTR } from './panel-menu-model'
import { EditCell } from './table-cells'
import { ListenButton, TakeButton } from './take-button'
import { hasTakes } from './takes'
import { UnreadMark } from './unread'

interface PanelsProps {
  panels: readonly PanelView[]
  timeline: Timeline
  read: boolean
  onGroup: (number: number) => void
  focused: string | null
  unread: ReadonlySet<string>
  selected: ReadonlySet<string>
  marked: ReadonlyMap<string, readonly Comment[]>
  disabled: boolean
  cells: Cells
  onPick: (id: string, adding: boolean) => void
  onFocus: (id: string) => void
  onStep: StepRow
  onMenu: (id: string, element: Element, keyboard: boolean) => void
  onDialog: (dialog: ItemDialog) => void
  onSelect: (id: string, checked: boolean) => void
  onSelection: (next: ReadonlySet<string>) => void
  onGroupMissing: (panels: PanelView[]) => void
  onMissing: (panel: string) => void
  onAdd: (() => void) | null
  dragOf?: ((id: string) => RefDragProps | null) | null
}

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
  onPick,
  onMissing,
}: {
  panel: PanelView
  notes: Notes
  unread: boolean
  onPick: (event: PickEvent) => void
  onMissing: () => void
}) {
  return (
    <span className="pointer-events-none flex flex-wrap items-center gap-1.5 empty:hidden">
      {unread ? <UnreadMark own={panel.unread} onPick={onPick} /> : null}
      {notes?.length ? <NotesMark notes={notes} onPick={onPick} /> : null}
      <MissingMark panel={panel} onOpen={onMissing} />
    </span>
  )
}

function editingIn(cells: Cells, id: string) {
  return cells.editing?.key.id === id ? cells.editing.key.field : ''
}

interface RowActions {
  pick: (id: string, event: PickEvent) => void
  focus: (id: string) => void
  menu: PanelsProps['onMenu']
  check: (id: string, checked: boolean) => void
  fold: (id: string) => void
  dialog: PanelsProps['onDialog']
  missing: (id: string) => void
  drag: (id: string) => RefDragProps | null
}

const PanelRow = memo(function PanelRow({
  panel,
  time,
  focused,
  unread,
  selected,
  stripe,
  full,
  notes,
  cells,
  anchor,
  draggable,
  act,
}: {
  panel: PanelView
  time: PanelTime
  focused: boolean
  unread: boolean
  selected: boolean
  stripe: boolean
  full: boolean
  notes: Notes
  cells: Cells
  anchor: Anchor
  draggable: boolean
  act: RowActions
}) {
  const copy = useCopy(panelListCopy)
  const { at } = time
  const onPick = (event: PickEvent) => act.pick(panel.id, event)
  const onDialog = act.dialog

  const title = titleAt(panel, at)
  const voice = voiceOf(panel)
  const taken = hasTakes([panel])
  const labels = useCopy(browseCopy)
  const cell = { cells, onPick, version: panel.version, id: panel.id }
  const row = useRef<HTMLLIElement>(null)
  const more = useRowFold(row, `${full}|${editingIn(cells, panel.id)}`, anchor)
  useFocusOnClick(row, panel.id, act.focus)
  const name = (
    <EditCell {...cell} field="name" value={panel.name} empty={copy.name} className="font-semibold" testId="row-name">
      <Clamped full={full} className="wrap-anywhere" lines={1}>
        {panel.name}
      </Clamped>
    </EditCell>
  )
  return (
    <li
      ref={row}
      className={cn(
        'panel-row board-row panel-columns relative min-w-0 rounded-md text-sm data-unread:before:w-[3px]',
        ROW_STATES,
      )}
      id={`panel-${panel.id}`}
      {...{ [FOLD_ROOT_ATTR]: panel.id }}
      data-testid="panel-card"
      data-panel={panel.id}
      data-row-item=""
      data-stripe={stripe || undefined}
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
      <div className="panel-mark text-muted-foreground text-xs tabular-nums" {...{ [MARK_CELL_ATTR]: '' }}>
        <span className="flex items-center gap-1.5">
          <span className="relative z-10 flex">
            <Checkbox
              checked={selected}
              onCheckedChange={(checked) => act.check(panel.id, checked === true)}
              aria-label={copy.pick(title)}
              data-testid="panel-select"
            />
          </span>
          <RowNumber drag={draggable ? act.drag(panel.id) : null} className="board-code rounded-md font-semibold">
            {panelCode(at)}
          </RowNumber>
        </span>
        {time.seconds !== null ? (
          <span className="panel-times pointer-events-none" data-testid="row-times">
            <span>{timeCode(time.start, time.approximate)}</span>
            <span>
              {time.estimated ? ESTIMATED : ''}
              {labels.seconds(time.seconds)}
            </span>
          </span>
        ) : null}
        <Marks panel={panel} notes={notes} unread={unread} onPick={onPick} onMissing={() => act.missing(panel.id)} />
        <span className="board-row-actions flex">
          {more || full ? <FullTextButton full={full} onToggle={() => act.fold(panel.id)} /> : null}
          <RowMenuButton
            label={copy.menuOf(title)}
            onMenu={(element, keyboard) => act.menu(panel.id, element, keyboard)}
          />
        </span>
      </div>
      <div className="panel-voice flex min-w-0 flex-col gap-1">
        {name}
        <EditCell {...cell} field="voice" value={voice} empty={copy.voice} fill layered={taken} testId="row-voice">
          <Clamped full={full}>
            <VoiceLines
              lines={panel.lines}
              onPlay={(line) => onDialog({ kind: 'takes', scope: { kind: 'line', panel: panel.id, line } })}
            />
          </Clamped>
        </EditCell>
        {taken && editingIn(cells, panel.id) !== 'voice' ? (
          <span className="flex text-muted-foreground text-xs">
            <ListenButton onListen={() => onDialog({ kind: 'takes', scope: { kind: 'panels', panels: [panel.id] } })} />
          </span>
        ) : null}
      </div>
      <div className="panel-visual flex min-w-0 flex-col text-foreground/85">
        <EditCell {...cell} field="visual" value={panel.visual} empty={copy.visual} fill testId="row-visual">
          <Clamped full={full}>{panel.visual}</Clamped>
        </EditCell>
      </div>
      <div className="panel-materials min-w-0">
        <MaterialStrip
          materials={panel.materials}
          onPlay={(material) => onDialog({ kind: 'play', panel: panel.id, material: material.id })}
          onAll={() => onDialog({ kind: 'materials', panel: panel.id })}
          onLink={cells.disabled ? null : () => onDialog({ kind: 'materials', panel: panel.id, choose: true })}
        />
      </div>
      <div className="panel-notes flex min-w-0 flex-col text-foreground/70">
        <EditCell {...cell} field="notes" value={panel.notes} empty={labels.addNote} fill testId="row-notes">
          <Clamped full={full}>
            {panel.notes ? <span className="panel-note-label me-2">{copy.notes2}</span> : null}
            {panel.notes}
          </Clamped>
        </EditCell>
      </div>
    </li>
  )
})

export function PanelList({
  panels,
  timeline,
  read,
  onGroup,
  focused,
  unread,
  selected,
  marked,
  disabled,
  cells,
  onPick,
  onFocus,
  onStep,
  onMenu,
  onDialog,
  onSelect,
  onSelection,
  onGroupMissing,
  onMissing,
  onAdd,
  dragOf,
}: PanelsProps) {
  const copy = useCopy(panelListCopy)

  const showing = new Set(panels)
  const sole = selected.size === 1 ? [...selected][0] : null
  const [full, setFull] = useState<ReadonlySet<string>>(new Set())
  const [anchor] = useState(() => new Anchor())
  const ref = useRef<HTMLDivElement>(null)
  const box = useMarquee(ref, selected, onSelection)
  useUncoverEdited(box ? null : sole, cells.editing?.key.id ?? null)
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
  useRowKeys(ref, focused, onStep)
  const act = useSteady({
    pick,
    focus: onFocus,
    menu: onMenu,
    check,
    fold,
    dialog: onDialog,
    missing: onMissing,
    drag: (id: string) => dragOf?.(id) ?? null,
  })
  const draft = useSteady({ start: cells.start, discard: cells.discard, save: cells.save })
  const resting = useMemo<Cells>(() => ({ editing: null, disabled, ...draft }), [disabled, draft])
  return (
    <div
      ref={ref}
      className="panel-table @container relative"
      data-read={read || undefined}
      onPointerDownCapture={(event) => anchor.setFrom(event.target)}
    >
      <ol className="flex flex-col gap-0.5" data-testid="panel-rows">
        {timeline.groups.map((group, index) => {
          const visible = group.panels.filter((panel) => showing.has(panel))
          if (!visible.length) return null
          return (
            <li key={group.number} id={`group-${group.number}`} data-testid="group">
              <GroupHead
                group={group}
                panels={visible}
                selected={selected}
                onToggle={() => onSelection(toggleGroup(selected, visible))}
                onMissing={() => onGroupMissing(visible)}
                prev={index ? () => onGroup(group.number - 1) : null}
                next={index < timeline.groups.length - 1 ? () => onGroup(group.number + 1) : null}
              />
              <ol className="flex flex-col gap-0.5">
                {visible.map((panel, order) => {
                  const time = timeline.times.get(panel.id)
                  if (!time) return null
                  return (
                    <PanelRow
                      key={panel.id}
                      panel={panel}
                      time={time}
                      focused={panel.id === focused}
                      unread={unread.has(panel.id)}
                      selected={selected.has(panel.id)}
                      stripe={order % 2 === 1}
                      full={read || full.has(panel.id)}
                      notes={marked.get(panel.id)}
                      cells={cells.editing?.key.id === panel.id ? cells : resting}
                      anchor={anchor}
                      draggable={Boolean(dragOf)}
                      act={act}
                    />
                  )
                })}
              </ol>
            </li>
          )
        })}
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
