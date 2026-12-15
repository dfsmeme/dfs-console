import type { PickComposition } from '@dfs/contracts'
import { copyOf } from '@dfs/contracts'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { useCopy } from '@dfs/ui/lib/language'
import { MessageSquareText } from 'lucide-react'
import { type ReactNode, useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { saveEditorNote } from '@/editor/review-source'
import { boxedShot, STILL_MAX_EDGE, type Still } from '@/pick/shot'
import type { Moment } from '@/timeline/panels'
import { momentNoteCopy } from '../copy/editor/moment-note'
import type { FrameStore } from './frame-store'
import type { HeaderAction } from './header-actions'
import { momentTitle } from './moment'
import { NoteBox } from './note-box'

export const MOMENT_STILL_DELAY_MS = 500

export function momentAction(noting: boolean, onChange: (noting: boolean) => void): HeaderAction {
  return {
    kind: 'toggle',
    id: 'moment',
    rank: 2,
    icon: <MessageSquareText />,
    label: copyOf(momentNoteCopy).addNote,
    menuLabel: copyOf(momentNoteCopy).addNote,
    hint: noting ? copyOf(momentNoteCopy).closeNote : copyOf(momentNoteCopy).addNote,
    ariaLabel: copyOf(momentNoteCopy).addNote,
    testId: 'moment-toggle',
    pressed: noting,
    onPressedChange: onChange,
  }
}

type StillState = { kind: 'pending' } | { kind: 'ready' } | { kind: 'failed'; error: string }

export interface MomentNoteProps {
  store: FrameStore
  composition: PickComposition
  momentAt: (frame: number) => Moment
  still: (frame: number) => Promise<Still>
  onClose: () => void
}

export function MomentNote({ store, composition, momentAt, still, onClose }: MomentNoteProps) {
  const copy = useCopy(momentNoteCopy)

  const frame = useSyncExternalStore(store.subscribe, store.get)
  const moment = momentAt(frame)
  const [shot, setShot] = useState<StillState>({ kind: 'pending' })
  const stills = useRef(new Map<number, Promise<Still>>())
  const stillOf = useCallback(
    (at: number) => {
      let found = stills.current.get(at)
      if (!found) {
        found = still(at)
        stills.current.set(at, found)
      }
      return found
    },
    [still],
  )

  useEffect(() => {
    let current = true
    setShot({ kind: 'pending' })
    const timer = setTimeout(() => {
      void stillOf(frame).then((result) => {
        if (current) setShot(result.ok ? { kind: 'ready' } : { kind: 'failed', error: result.error })
      })
    }, MOMENT_STILL_DELAY_MS)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [frame, stillOf])

  const save = async (request: string) => {
    const at = momentAt(store.get())
    const image = stillOf(at.frame).then((result) =>
      result.ok ? boxedShot(result.image, null, composition, STILL_MAX_EDGE) : null,
    )
    await saveEditorNote(
      {
        composition,
        frame: at.frame,
        where: at.where,
        shot: at.shot,
        short: at.short,
        time: at.time,
        request,
        source: { kind: 'moment' },
        image: null,
      },
      image,
    )
  }

  let status: ReactNode = null
  if (shot.kind === 'pending')
    status = (
      <span className="inline-flex items-center gap-1">
        <Spinner className="size-3" />
        {copy.capturing}
      </span>
    )
  else if (shot.kind === 'failed')
    status = (
      <span className="text-warning-foreground">
        {copy.captureFailed}
        {shot.error.split('\n')[0]}
      </span>
    )

  return (
    <NoteBox
      label={copy.addNote}
      testId="moment"
      icon={<MessageSquareText />}
      title={momentTitle(moment, composition.fps)}
      subtitle={moment.where}
      status={status}
      onSave={save}
      onClose={onClose}
    />
  )
}
