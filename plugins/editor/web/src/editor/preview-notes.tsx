import { useCallback, useEffect, useState } from 'react'
import { ClipNote } from '@/timeline/clip-note'
import { MotionNote } from '@/timeline/motion-note'
import type { RulerSegment } from '@/timeline/panels'
import type { Selected } from '@/timeline/references'
import type { TimelineItem } from '@/timeline/tracks'
import type { ReferenceSource } from '@/timeline/use-reference-context'
import { MomentNote, type MomentNoteProps } from './moment-note'

interface PreviewNotesOptions {
  picking: boolean
  noting: boolean
  setPicking: (next: boolean) => void
  setNoting: (next: boolean) => void
  selected: Selected | null
  selectFromMenu: (next: Selected) => void
  seek: (frame: number) => void
}

export function usePreviewNotes({
  picking,
  noting,
  setPicking,
  setNoting,
  selected,
  selectFromMenu,
  seek,
}: PreviewNotesOptions) {
  const [note, setNote] = useState<'clip' | RulerSegment | null>(null)
  const closeNote = useCallback(() => setNote(null), [])
  const closeMoment = useCallback(() => setNoting(false), [setNoting])
  useEffect(() => {
    if (noting || picking) setNote(null)
  }, [noting, picking])
  useEffect(() => {
    if (!selected || selected.item.kind === 'image') setNote((current) => (current === 'clip' ? null : current))
  }, [selected])
  const noteClip = useCallback(
    (item: TimelineItem, open: boolean) => {
      if (open) {
        selectFromMenu({ kind: 'reference', item })
        setPicking(false)
        setNoting(false)
      }
      setNote((current) => (open ? 'clip' : current === 'clip' ? null : current))
    },
    [selectFromMenu, setPicking, setNoting],
  )
  const noteMotion = useCallback(
    (segment: RulerSegment) => {
      if (!segment.motion) return
      setPicking(false)
      setNoting(false)
      seek(segment.from)
      setNote(segment)
    },
    [seek, setPicking, setNoting],
  )
  const assistant = useCallback((item: TimelineItem) => noteClip(item, true), [noteClip])
  return {
    noting,
    clip: note === 'clip' && selected && selected.item.kind !== 'image' ? selected.item : null,
    clipOpen: note === 'clip',
    motion: note === 'clip' ? null : note,
    busy: picking || noting || note !== null,
    noteClip,
    noteMotion,
    assistant,
    closeNote,
    closeMoment,
  }
}

type PreviewNotesProps = Omit<ReferenceSource, 'item'> &
  Omit<MomentNoteProps, 'onClose'> & {
    notes: ReturnType<typeof usePreviewNotes>
    ready: boolean
  }

export function PreviewNotes({ notes, ready, store, composition, momentAt, still, ...source }: PreviewNotesProps) {
  const { noting, clip, motion, closeNote, closeMoment } = notes
  return (
    <>
      {noting && ready ? (
        <MomentNote store={store} composition={composition} momentAt={momentAt} still={still} onClose={closeMoment} />
      ) : null}
      {clip ? <ClipNote {...source} composition={composition} item={clip} onClose={closeNote} /> : null}
      {motion?.motion && ready ? (
        <MotionNote
          key={motion.key}
          motion={motion.motion}
          frame={motion.from}
          composition={composition}
          momentAt={momentAt}
          still={still}
          onClose={closeNote}
        />
      ) : null}
    </>
  )
}
