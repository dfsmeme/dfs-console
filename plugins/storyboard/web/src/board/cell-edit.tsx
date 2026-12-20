import { bothOf, type LocalizedText, localized } from '@dfs/contracts'
import { type Cells as SharedCells, type CellKey as SharedKey, useCellDrafts } from '@dfs/ui/lib/cell-drafts'
import type { StoryboardState } from '../../../shared/api'
import { cellEditCopy } from '../copy/board/cell-edit'
import { findPanel, linesOfText, voiceOf } from './format'
import type { BoardOp, BoardWrite } from './use-board'

const PANEL_CELLS = ['name', 'voice', 'visual', 'notes'] as const
export type CellField = (typeof PANEL_CELLS)[number]

export interface CellKey extends SharedKey {
  field: CellField
}

export const CELL_LABELS: Record<CellField, LocalizedText> = {
  name: bothOf(cellEditCopy, 'name'),
  voice: bothOf(cellEditCopy, 'voice'),
  visual: bothOf(cellEditCopy, 'visual'),
  notes: bothOf(cellEditCopy, 'notes'),
}

const SAVE_LABELS: Record<CellField, LocalizedText> = {
  name: bothOf(cellEditCopy, 'editName'),
  voice: bothOf(cellEditCopy, 'editVoice'),
  visual: bothOf(cellEditCopy, 'editVisual'),
  notes: bothOf(cellEditCopy, 'editNotes'),
}

function cellTarget({ panels }: StoryboardState, key: CellKey): { value: string; version: number } | null {
  const found = findPanel(panels, key.id)
  if (!found) return null
  const { panel } = found
  return { value: key.field === 'voice' ? voiceOf(panel) : panel[key.field], version: panel.version }
}

function cellOp(key: CellKey, text: string, version: number): BoardOp {
  if (key.field === 'voice') return { op: 'update_panel', id: key.id, version, lines: linesOfText(text) }
  return { op: 'update_panel', id: key.id, version, [key.field]: key.field === 'name' ? text.trim() : text }
}

export function usePanelCells(state: StoryboardState, write: BoardWrite, side = false) {
  return useCellDrafts<CellKey, StoryboardState>({
    state,
    write,
    projectId: side ? undefined : state.projectId,
    disabled: state.readOnlyReason !== null,
    fields: PANEL_CELLS,
    target: cellTarget,
    op: cellOp,
    label: (key) => localized(SAVE_LABELS[key.field]),
  })
}

export type Cells = SharedCells<CellKey>
