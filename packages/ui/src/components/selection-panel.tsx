import { FolderMinus, FolderPlus, Star, StarOff, Trash2, X } from 'lucide-react'
import { type ReactNode, useRef } from 'react'
import { libraryShellCopy } from '../copy/components/library'
import { useCopy } from '../lib/language'
import type { Selectable } from '../lib/multi-select'
import { useViewSpan, visibleRows } from '../lib/row-window'
import { IconAction } from './icon-action'
import { Button } from './ui/button'
import { ScrollArea } from './ui/scroll-area'

const ROW = 48

export interface SelectionActions {
  allFavorite: boolean
  busy: boolean
  onFavorite: () => void
  onAddTo: () => void
  onTakeOut: (() => void) | null
  onDelete: (() => void) | null
}

function PickedRows<T extends Selectable>({
  items,
  nameOf,
  renderName,
  thumb,
  onRemove,
}: {
  items: readonly T[]
  nameOf: (item: T) => string
  renderName?: (item: T) => ReactNode
  thumb: (item: T) => ReactNode
  onRemove: (item: T) => void
}) {
  const copy = useCopy(libraryShellCopy)
  const box = useRef<HTMLUListElement>(null)
  const [range = { from: 0, to: 0 }] = visibleRows(
    [{ head: 0, rows: items.length, rowHeight: ROW, tail: 0 }],
    useViewSpan(box),
  )
  return (
    <ul
      ref={box}
      className="m-0 list-none px-4"
      style={{ height: items.length * ROW, paddingTop: range.from * ROW }}
      data-picked-list
    >
      {items.slice(range.from, range.to).map((item) => (
        <li key={item.id} className="flex h-12 min-w-0 items-center gap-2.5" data-picked={item.id}>
          <span className="h-8 w-14 shrink-0 overflow-hidden rounded-md border bg-muted">{thumb(item)}</span>
          <span className="min-w-0 flex-1 truncate text-sm" title={nameOf(item)}>
            {renderName ? renderName(item) : nameOf(item)}
          </span>
          <Button
            variant="ghost"
            size="icon-xs"
            className="text-muted-foreground"
            aria-label={copy.remove(nameOf(item))}
            onClick={() => onRemove(item)}
          >
            <X />
          </Button>
        </li>
      ))}
    </ul>
  )
}

export function SelectionPanel<T extends Selectable>({
  items,
  nameOf,
  renderName,
  thumb,
  onRemove,
  all,
  onSelectAll,
  onClear,
  onExit,
  actions,
}: {
  items: readonly T[]
  nameOf: (item: T) => string
  renderName?: (item: T) => ReactNode
  thumb: (item: T) => ReactNode
  onRemove: (item: T) => void
  all: boolean
  onSelectAll: () => void
  onClear: () => void
  onExit: () => void
  actions: SelectionActions
}) {
  const copy = useCopy(libraryShellCopy)
  const none = items.length === 0 || actions.busy
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-selection-panel>
      <header className="flex h-12 shrink-0 items-center gap-1 border-b ps-4 pe-2">
        <h2 className="min-w-0 flex-1 truncate font-medium text-sm tabular-nums" aria-live="polite">
          {copy.selected(items.length)}
        </h2>
        <Button variant="ghost" size="sm" disabled={all} onClick={onSelectAll} data-select-all>
          {copy.selectAll}
        </Button>
        <Button variant="ghost" size="sm" disabled={!items.length} onClick={onClear} data-select-clear>
          {copy.clear}
        </Button>
        <IconAction label={copy.exitSelect} onClick={onExit}>
          <X />
        </IconAction>
      </header>
      <div className="grid shrink-0 grid-cols-2 gap-2 border-b p-4">
        <Button variant="outline" disabled={none} onClick={actions.onFavorite} data-batch="favorite">
          {actions.allFavorite ? <StarOff /> : <Star />}
          <span className="truncate">{actions.allFavorite ? copy.unfavorite : copy.favorite}</span>
        </Button>
        <Button disabled={none} onClick={actions.onAddTo} data-batch="add-to">
          <FolderPlus />
          <span className="truncate">{copy.addTo}</span>
        </Button>
        {actions.onTakeOut ? (
          <Button variant="outline" disabled={none} onClick={actions.onTakeOut} data-batch="take-out">
            <FolderMinus />
            <span className="truncate">{copy.takeOut}</span>
          </Button>
        ) : null}
        {actions.onDelete ? (
          <Button
            variant="destructive-outline"
            disabled={none}
            onClick={actions.onDelete}
            className={actions.onTakeOut ? undefined : 'col-span-2'}
            data-batch="delete"
          >
            <Trash2 />
            {copy.delete}
          </Button>
        ) : null}
      </div>
      <ScrollArea className="min-h-0 flex-1">
        <div className="py-2">
          <PickedRows items={items} nameOf={nameOf} renderName={renderName} thumb={thumb} onRemove={onRemove} />
        </div>
      </ScrollArea>
    </div>
  )
}

export function SelectionBar({
  count,
  all,
  onSelectAll,
  onExit,
  actions,
}: {
  count: number
  all: boolean
  onSelectAll: () => void
  onExit: () => void
  actions: SelectionActions
}) {
  const copy = useCopy(libraryShellCopy)
  const none = count === 0 || actions.busy
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-1 border-t bg-background px-3 py-2" data-selection-bar>
      <span className="me-auto shrink-0 font-medium text-sm tabular-nums" aria-live="polite">
        {copy.selected(count)}
      </span>
      <Button variant="ghost" size="sm" disabled={all} onClick={onSelectAll} data-select-all>
        {copy.selectAll}
      </Button>
      <div className="flex items-center gap-1">
        <IconAction
          label={actions.allFavorite ? copy.unfavorite : copy.favorite}
          disabled={none}
          onClick={actions.onFavorite}
          data-batch="favorite"
        >
          {actions.allFavorite ? <StarOff /> : <Star />}
        </IconAction>
        <IconAction label={copy.addTo} disabled={none} onClick={actions.onAddTo} data-batch="add-to">
          <FolderPlus />
        </IconAction>
        {actions.onTakeOut ? (
          <IconAction label={copy.takeOut} disabled={none} onClick={actions.onTakeOut} data-batch="take-out">
            <FolderMinus />
          </IconAction>
        ) : null}
        {actions.onDelete ? (
          <IconAction label={copy.delete} disabled={none} onClick={actions.onDelete} data-batch="delete">
            <Trash2 />
          </IconAction>
        ) : null}
        <IconAction label={copy.exitSelect} onClick={onExit}>
          <X />
        </IconAction>
      </div>
    </div>
  )
}
