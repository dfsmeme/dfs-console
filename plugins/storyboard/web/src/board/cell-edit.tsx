import { bothOf, type LocalizedText, localized } from '@dfs/contracts'
import { isEditing, type Cells as SharedCells, type CellKey as SharedKey } from '@dfs/ui/components/cell-edit'
import type { PanelView } from '../../../shared/api'
import { cellEditCopy } from '../copy/board/cell-edit'
import { findPanel, linesOfText, voiceOf } from './format'
import type { BoardOp, BoardWrite } from './use-board'

export const PANEL_CELLS = ['name', 'voice', 'visual', 'notes'] as const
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

export function cellTarget(panels: readonly PanelView[], key: CellKey): { value: string; version: number } | null {
  const found = findPanel(panels, key.id)
  if (!found) return null
  const { panel } = found
  return { value: key.field === 'voice' ? voiceOf(panel) : panel[key.field], version: panel.version }
}

export function cellOp(key: CellKey, text: string, version: number): BoardOp {
  if (key.field === 'voice') return { op: 'update_panel', id: key.id, version, lines: linesOfText(text) }
  return { op: 'update_panel', id: key.id, version, [key.field]: key.field === 'name' ? text.trim() : text }
}

export function saveCell(write: BoardWrite, key: CellKey, text: string, version: number) {
  return write([cellOp(key, text, version)], localized(SAVE_LABELS[key.field]), { quietConflict: true })
}

export type Cells = SharedCells<CellKey>

export { isEditing }
