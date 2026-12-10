import { bothOf, type LocalizedText, localized } from '@dfs/contracts'
import { Check, X } from 'lucide-react'
import { useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { isMobileLayout } from '@/lib/view-layout'
import type { PanelView, WriteResponse } from '../../../shared/api'
import { cellEditCopy } from '../copy/board/cell-edit'
import { useCopy } from '../lib/language'
import { BoardDialog } from './board-dialog'
import { findPanel, findShot, linesOfText, voiceOf } from './format'
import type { BoardOp, BoardWrite } from './use-board'

export const PANEL_CELLS = ['name', 'voice', 'visual', 'notes'] as const
export const SHOT_CELLS = ['motion', 'transition'] as const

export type CellField = (typeof PANEL_CELLS)[number] | (typeof SHOT_CELLS)[number]

export interface CellKey {
  id: string
  field: CellField
}

export const CELL_LABELS: Record<CellField, LocalizedText> = {
  name: bothOf(cellEditCopy, 'name'),
  voice: bothOf(cellEditCopy, 'voice'),
  visual: bothOf(cellEditCopy, 'visual'),
  notes: bothOf(cellEditCopy, 'notes'),
  motion: bothOf(cellEditCopy, 'motion'),
  transition: bothOf(cellEditCopy, 'transition'),
}

const SAVE_LABELS: Record<CellField, LocalizedText> = {
  name: bothOf(cellEditCopy, 'editName'),
  voice: bothOf(cellEditCopy, 'editVoice'),
  visual: bothOf(cellEditCopy, 'editVisual'),
  notes: bothOf(cellEditCopy, 'editNotes'),
  motion: bothOf(cellEditCopy, 'editMotion'),
  transition: bothOf(cellEditCopy, 'editTransition'),
}

export interface CellTarget {
  value: string
  version: number
}

export function cellTarget(panels: readonly PanelView[], key: CellKey): CellTarget | null {
  if (key.field === 'motion' || key.field === 'transition') {
    const found = findShot(panels, key.id)
    return found ? { value: found.shot[key.field], version: found.shot.version } : null
  }
  const found = findPanel(panels, key.id)
  if (!found) return null
  const { panel } = found
  return { value: key.field === 'voice' ? voiceOf(panel) : panel[key.field], version: panel.version }
}

export function cellOp(key: CellKey, text: string, version: number): BoardOp {
  if (key.field === 'motion' || key.field === 'transition')
    return { op: 'update_shot', id: key.id, version, [key.field]: text }
  if (key.field === 'voice') return { op: 'update_panel', id: key.id, version, lines: linesOfText(text) }
  return { op: 'update_panel', id: key.id, version, [key.field]: key.field === 'name' ? text.trim() : text }
}

export function saveCell(write: BoardWrite, key: CellKey, text: string, version: number) {
  return write([cellOp(key, text, version)], localized(SAVE_LABELS[key.field]), { quietConflict: true })
}

export interface Cells {
  editing: CellKey | null
  disabled: boolean
  start: (key: CellKey) => void
  stop: (key: CellKey) => void
  save: (key: CellKey, text: string, version: number) => Promise<WriteResponse | null>
}

export function isEditing(cells: Cells, id: string, field: CellField) {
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

export function CellEditor({ cell, cells, target }: { cell: CellKey; cells: Cells; target: CellTarget }) {
  const copy = useCopy(cellEditCopy)

  const [text, setText] = useState(target.value)
  const [base, setBase] = useState(target.version)
  const [conflict, setConflict] = useState<string | null>(null)
  const [mobile] = useState(() => isMobileLayout())
  const busy = useRef(false)
  const latest = useRef(target)
  latest.current = target
  const oneLine = cell.field === 'name'
  const label = localized(CELL_LABELS[cell.field])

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
        title={localized(label)}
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
