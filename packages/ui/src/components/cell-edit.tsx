import { Check, X } from 'lucide-react'
import { type MouseEvent, type ReactNode, useRef, useState } from 'react'
import { cellEditCopy } from '../copy/components/cell-edit'
import { useCopy } from '../lib/language'
import { cn } from '../lib/utils'
import { isMobileLayout } from '../lib/view-layout'
import { BoardDialog } from './board-dialog'
import { modified, type PickEvent } from './table-cells'
import { Button } from './ui/button'

export interface CellKey {
  id: string
  field: string
}

export interface CellTarget {
  value: string
  version: number
}

export type CellReply = { ok: true } | { ok: false; conflict: boolean; error: string }

export interface Cells<K extends CellKey = CellKey> {
  editing: K | null
  disabled: boolean
  start: (key: K) => void
  stop: (key: K) => void
  save: (key: K, text: string, version: number) => Promise<CellReply | null>
}

export function isEditing(cells: Pick<Cells, 'editing'>, id: string, field: string) {
  return cells.editing?.id === id && cells.editing.field === field
}

function Conflict({ text, onLatest, onMine }: { text: string; onLatest: () => void; onMine: () => void }) {
  const copy = useCopy(cellEditCopy)

  return (
    <div
      className="flex flex-wrap items-center gap-1.5 rounded-lg bg-warning/8 px-2 py-1 text-warning-foreground text-xs"
      role="alert"
      data-testid="cell-conflict"
    >
      <span className="min-w-0 flex-1 break-keep wrap-break-word">{text}</span>
      <Button variant="ghost" size="xs" onMouseDown={(event) => event.preventDefault()} onClick={onLatest}>
        {copy.viewLatest}
      </Button>
      <Button variant="outline" size="xs" onMouseDown={(event) => event.preventDefault()} onClick={onMine}>
        {copy.keepLocal}
      </Button>
    </div>
  )
}

export function CellEditor<K extends CellKey>({
  cell,
  cells,
  target,
  label,
  oneLine = false,
}: {
  cell: K
  cells: Cells<K>
  target: CellTarget
  label: string
  oneLine?: boolean
}) {
  const copy = useCopy(cellEditCopy)

  const [text, setText] = useState(target.value)
  const [base, setBase] = useState(target.version)
  const [conflict, setConflict] = useState<string | null>(null)
  const [mobile] = useState(() => isMobileLayout())
  const busy = useRef(false)
  const latest = useRef(target)
  latest.current = target

  const commit = async (version = base) => {
    if (busy.current) return
    if (text === latest.current.value && version === base) {
      cells.stop(cell)
      return
    }
    busy.current = true
    try {
      const response = await cells.save(cell, text, version)
      if (response?.ok) cells.stop(cell)
      else if (response?.conflict) {
        setConflict(response.error)
        setBase(version)
      }
    } finally {
      busy.current = false
    }
  }

  const field = (
    <textarea
      className={cn(
        'field-sizing-content w-full min-w-0 resize-none rounded-md border border-input bg-background px-2 py-1 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/24',
        mobile ? 'min-h-40 text-base' : 'min-h-9',
      )}
      value={text}
      rows={1}
      aria-label={label}
      ref={(element) => {
        if (element && document.activeElement !== element && !element.dataset.focused) {
          element.dataset.focused = '1'
          element.focus()
          element.setSelectionRange(element.value.length, element.value.length)
        }
      }}
      onChange={(event) => setText(oneLine ? event.target.value.replace(/\n/g, '') : event.target.value)}
      onBlur={() => {
        if (!mobile && !conflict) void commit()
      }}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return
        if (event.key === 'Escape') {
          event.preventDefault()
          event.stopPropagation()
          cells.stop(cell)
        } else if (event.key === 'Enter' && !event.shiftKey && !mobile) {
          event.preventDefault()
          if (!conflict) void commit()
        }
      }}
      onClick={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      data-testid="cell-editor"
      data-cell={cell.field}
    />
  )

  const conflictNote = conflict ? (
    <Conflict
      text={conflict}
      onLatest={() => cells.stop(cell)}
      onMine={() => {
        setConflict(null)
        void commit(latest.current.version)
      }}
    />
  ) : null

  if (mobile)
    return (
      <BoardDialog
        open
        onClose={() => {
          if (!conflict) void commit()
        }}
        title={label}
        width="sm"
        testId="cell-dialog"
        footer={
          <>
            <Button variant="outline" onClick={() => cells.stop(cell)}>
              <X />
              {copy.discard}
            </Button>
            <Button disabled={Boolean(conflict)} onClick={() => void commit()} data-testid="cell-save">
              <Check />
              {copy.save}
            </Button>
          </>
        }
      >
        {field}
        {conflictNote}
      </BoardDialog>
    )

  return (
    <div className="relative z-10 flex min-w-0 flex-col gap-1">
      {field}
      {conflictNote}
    </div>
  )
}

export function EditCell<K extends CellKey>({
  id,
  field,
  label,
  oneLine,
  value,
  version,
  cells,
  onPick,
  empty,
  fill = false,
  layered = false,
  className,
  children,
  testId,
}: {
  id: string
  field: K['field']
  label: string
  oneLine?: boolean
  value: string
  version: number
  cells: Cells<K>
  onPick: (event: PickEvent) => void
  empty: string | null
  fill?: boolean
  layered?: boolean
  className?: string
  children: ReactNode
  testId?: string
}) {
  const copy = useCopy(cellEditCopy)

  if (isEditing(cells, id, field))
    return (
      <CellEditor cell={{ id, field } as K} cells={cells} target={{ value, version }} label={label} oneLine={oneLine} />
    )
  const blank = !value
  if (blank && (cells.disabled || !empty)) return null
  const onClick = (event: MouseEvent) => {
    if (!cells.disabled && !modified(event)) cells.start({ id, field } as K)
    onPick(event)
  }
  if (layered && !blank)
    return (
      <div
        className={cn('group relative z-10 -mx-1 min-w-0 rounded-md px-1', className)}
        data-testid={testId}
        data-cell={field}
      >
        <button
          type="button"
          className={cn(
            'absolute inset-0 cursor-text rounded-md outline-none hover:bg-background/60 focus-visible:ring-2 focus-visible:ring-ring',
            cells.disabled && 'cursor-default',
          )}
          onClick={onClick}
          aria-label={copy.labelValue(label, value)}
          data-testid={testId ? `${testId}-edit` : undefined}
        />
        <span className="pointer-events-none relative block">{children}</span>
      </div>
    )
  return (
    <button
      type="button"
      className={cn(
        'group relative z-10 -mx-1 min-w-0 cursor-text rounded-md px-1 text-start outline-none hover:bg-background/60 focus-visible:ring-2 focus-visible:ring-ring',
        cells.disabled && 'cursor-default',
        blank && 'min-h-5',
        blank && fill && 'flex-1',
        className,
      )}
      onClick={onClick}
      aria-label={blank ? label : undefined}
      data-testid={testId}
      data-cell={field}
    >
      {blank ? (
        <span
          className="pointer-events-none absolute inset-x-1 top-0 truncate text-muted-foreground/72 italic opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100"
          data-testid="cell-blank-label"
        >
          {empty}
        </span>
      ) : (
        children
      )}
    </button>
  )
}
