import { isViewOwner } from '@dfs/contracts'
import { type Diff, isEmptyDiff, mergeDiff } from './records.ts'

export const DEFAULT_OWNER = ''

export function ownerParam(value: string | null | undefined) {
  return isViewOwner(value) ? value : DEFAULT_OWNER
}

interface ChangeEntry {
  seq: number
  diff: Diff
  note: string | null
}

interface UndoEntry {
  label: string
  diff: Diff
  undone: (() => void) | null
}

export class OwnerLog {
  #seq = 0
  readonly #changes = new Map<string, ChangeEntry[]>()
  readonly #undo = new Map<string, UndoEntry>()

  record(
    owner: string,
    diff: Diff,
    options: { label: string; undoable: boolean; note?: string | null; undone?: () => void },
  ) {
    this.#seq += 1
    const list = this.#changes.get(owner) ?? []
    list.push({ seq: this.#seq, diff, note: options.note ?? null })
    this.#changes.set(owner, list)
    if (options.undoable && !isEmptyDiff(diff))
      this.#undo.set(owner, { label: options.label, diff, undone: options.undone ?? null })
    else this.#undo.delete(owner)
  }

  undoOf(owner: string) {
    return this.#undo.get(owner) ?? null
  }

  forgetUndo(owner: string) {
    this.#undo.delete(owner)
  }

  changes(owner: string): { diff: Diff; notes: string[] } {
    let diff: Diff = {}
    const notes: string[] = []
    for (const entry of this.#changes.get(owner) ?? []) {
      diff = mergeDiff(diff, entry.diff).diff
      if (entry.note && !notes.includes(entry.note)) notes.push(entry.note)
    }
    return { diff, notes }
  }

  through(owner: string) {
    return this.#changes.get(owner)?.at(-1)?.seq ?? this.#seq
  }

  markSent(owner: string, through: number) {
    const left = (this.#changes.get(owner) ?? []).filter((entry) => entry.seq > through)
    if (left.length) this.#changes.set(owner, left)
    else this.#changes.delete(owner)
  }
}
