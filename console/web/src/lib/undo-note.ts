import { copyOf } from '@dfs/contracts'
import type { PluginTurnUndone } from '../../../shared/api'
import { undoNoteCopy } from '../copy/lib/undo-note'
import { shortSummary } from './turn-summary'

const NOTE_TAG = /^\[\u5de5\u4f5c\u53f0\u8bf4\u660e\]\s*/
const UNDONE_TURNS = /\u7528\u6237\u64a4\u9500\u4e86(\u4e0a\u4e00\u8f6e|\u6700\u8fd1 \d+ \u8f6e)/

export function undoNoteText(note: string) {
  return note.replace(NOTE_TAG, '')
}

export function undoNoteSummary(note: string) {
  const turns = UNDONE_TURNS.exec(note)?.[1]
  return turns ? copyOf(undoNoteCopy).undoTurns(turns) : copyOf(undoNoteCopy).undoNote
}

const KEPT_SHOWN = 3

export function keptText(kept: readonly string[]) {
  const shown = kept.slice(0, KEPT_SHOWN).join(copyOf(undoNoteCopy).listSep)
  return kept.length > KEPT_SHOWN ? copyOf(undoNoteCopy).andMore(shown, kept.length) : shown
}

export function undoneNotice(
  files: number,
  plugins: readonly Pick<PluginTurnUndone, 'name' | 'summary'>[],
  kept: readonly string[] = [],
) {
  const data = plugins.map(shortSummary).join(copyOf(undoNoteCopy).sep)
  const parts = [
    files ? copyOf(undoNoteCopy).filesRestored(files) : '',
    data ? copyOf(undoNoteCopy).dataUndone(data) : '',
  ]
    .filter(Boolean)
    .join(copyOf(undoNoteCopy).sep)
  const keptPart = kept.length ? copyOf(undoNoteCopy).kept(keptText(kept)) : ''
  if (keptPart && parts) return copyOf(undoNoteCopy).undoneBoth(parts, keptPart)
  if (keptPart) return copyOf(undoNoteCopy).undoneKept(keptPart)
  return parts ? copyOf(undoNoteCopy).undoneParts(parts) : copyOf(undoNoteCopy).undoneNothing
}
