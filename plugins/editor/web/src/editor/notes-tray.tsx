import { copyOf } from '@dfs/contracts'
import { Button } from '@dfs/ui/components/ui/button'
import { useCopy } from '@dfs/ui/lib/language'
import { MessageSquarePlus, X } from 'lucide-react'
import { useState } from 'react'
import { Hint } from '@/components/hint'
import { errorText } from '@/lib/failure'
import { composeInHost, embedded, NOT_EMBEDDED_MESSAGE } from '@/lib/host'
import { boxedShot, imageBlob, STILL_MAX_EDGE, type Still } from '@/pick/shot'
import { notesTrayCopy } from '../copy/editor/notes-tray'
import { frameClock } from './preview-menu-model'
import {
  clearStaged,
  firstSentence,
  imagedNotes,
  removeStaged,
  type StagedImage,
  type StagedNote,
  stagedText,
  useStagedNotes,
} from './staged-notes'

export interface TrayShooter {
  compositionId: string
  still: (frame: number) => Promise<Still>
}

async function noteImage(note: StagedNote, label: string, shooter: TrayShooter | null): Promise<StagedImage | null> {
  const box = note.source.kind === 'pick' ? note.source.box : null
  let blob: Blob | null = note.image ? imageBlob(note.image) : null
  if (!blob && shooter && shooter.compositionId === note.composition.id) {
    const still = await shooter.still(note.frame)
    blob = still.ok ? still.image : null
  }
  if (!blob) return null
  return boxedShot(blob, box, note.composition, STILL_MAX_EDGE, label).catch(() => null)
}

export async function composeStaged(notes: readonly StagedNote[], shooter: TrayShooter | null) {
  const candidates = imagedNotes(notes)
  const shots = await Promise.all(candidates.map((note, index) => noteImage(note, String(index + 1), shooter)))
  const imaged = new Set<number>()
  const images: StagedImage[] = []
  candidates.forEach((note, index) => {
    const image = shots[index]
    if (!image) return
    imaged.add(note.id)
    images.push(image)
  })
  const text = stagedText(notes, imaged)
  if (!text.ok) throw new Error(text.error)
  await composeInHost({ title: text.title, text: text.text, images })
}

export function NotesTray({ shooter, onJump }: { shooter: TrayShooter | null; onJump: (note: StagedNote) => void }) {
  const copy = useCopy(notesTrayCopy)
  const notes = useStagedNotes()
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (notes.length === 0) return null

  const send = async () => {
    if (sending || !embedded) return
    setSending(true)
    setError(null)
    const sent = notes
    try {
      await composeStaged(sent, shooter)
      clearStaged(sent.map((note) => note.id))
    } catch (failure) {
      setError(copyOf(notesTrayCopy).fillFailed(errorText(failure)))
    } finally {
      setSending(false)
    }
  }

  return (
    <footer className="z-30 flex shrink-0 items-end gap-2 border-t bg-background px-4 py-2" data-testid="notes-tray">
      <div
        className="flex max-h-28 min-w-0 flex-1 flex-wrap gap-2 overflow-y-auto max-sm:max-h-[5.25rem]"
        data-testid="notes-tray-list"
      >
        {notes.map((note, index) => {
          const clock = frameClock(note.frame, note.composition.fps)
          return (
            <span
              key={note.id}
              className="flex min-w-0 max-w-full items-center gap-1 rounded-lg border px-2 py-1 text-sm"
              data-testid="notes-tray-item"
            >
              <button
                type="button"
                className="min-w-0 cursor-pointer truncate text-start outline-none focus-visible:ring-2 focus-visible:ring-ring"
                title={note.request}
                aria-label={copy.jump(clock)}
                onClick={() => onJump(note)}
              >
                <span className="me-1.5 text-muted-foreground text-xs tabular-nums">{index + 1}</span>
                {firstSentence(note.request)}
                <span className="ms-1.5 text-muted-foreground text-xs tabular-nums">
                  {[note.short, clock].filter(Boolean).join(' · ')}
                </span>
              </button>
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={copy.removeAt(index + 1)}
                onClick={() => removeStaged(note.id)}
              >
                <X />
              </Button>
            </span>
          )
        })}
      </div>
      <div className="flex shrink-0 items-center justify-end gap-2">
        {error ? (
          <span className="min-w-0 text-destructive-foreground text-xs" data-testid="notes-tray-error">
            {error}
          </span>
        ) : null}
        <Hint label={embedded ? null : NOT_EMBEDDED_MESSAGE()}>
          <Button
            size="sm"
            disabled={!embedded}
            loading={sending}
            onClick={() => void send()}
            data-testid="notes-tray-send"
          >
            <MessageSquarePlus />
            {copy.fill(notes.length)}
          </Button>
        </Hint>
      </div>
    </footer>
  )
}
