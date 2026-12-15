import { NotesMark } from '@dfs/ui/components/board-rows'
import type { PickEvent } from '@dfs/ui/components/table-cells'
import type { Comment } from '@dfs/ui/lib/kept-comments'
import { createContext, useContext } from 'react'

export const ReviewMarks = createContext<ReadonlyMap<string, readonly Comment[]>>(new Map())
export function TargetNotes({ id, onPick }: { id: string; onPick?: (event: PickEvent) => void }) {
  const notes = useContext(ReviewMarks).get(id)
  return notes?.length ? <NotesMark notes={notes} onPick={onPick} /> : null
}
