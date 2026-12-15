import { copyOf, EDITOR_EFFECT_KEY, EDITOR_EFFECT_WINDOW, type PickComposition } from '@dfs/contracts'
import { ClaimNotes } from '@dfs/ui/components/claim-notes'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { saveNotes, useLegacyNotes, useReviewMarks } from '@dfs/ui/lib/review'
import { useEffect, useRef, useState } from 'react'
import { onViewParams, reviewContext } from '@/lib/host'
import { boxedShot, STILL_MAX_EDGE, type Still } from '@/pick/shot'
import type { Moment } from '@/timeline/panels'
import { reviewCopy } from '../copy/editor/review'
import { type EditorDraft, type EditorImage, editorEntry, matchesTarget, parseLegacyNotes } from './review'

function fromWindow(note: EditorDraft) {
  const entry = editorEntry(note)
  const { effectKey, composeContext } = reviewContext()
  if (effectKey && composeContext) {
    entry.window = EDITOR_EFFECT_WINDOW
    entry.params[EDITOR_EFFECT_KEY] = effectKey
    entry.instructions = { [`demo:${effectKey}`]: composeContext }
  }
  entry.capture = JSON.stringify({ path: location.pathname, recipe: entry.capture })
  return entry
}

const pending = new Map<string, Promise<EditorImage | null>>()

export async function saveEditorNote(note: EditorDraft, image?: Promise<EditorImage | null>) {
  const entry = fromWindow(note)
  if (image)
    pending.set(
      entry.key,
      image.catch(() => null),
    )
  if (!(await saveNotes([entry]))) {
    pending.delete(entry.key)
    throw new Error(copyOf(reviewCopy).failed)
  }
  if (image) setTimeout(() => pending.delete(entry.key), 30000)
}

export function ReviewSource({
  composition,
  still,
  onJump,
  momentOf,
  ready,
}: {
  composition: PickComposition
  still: (frame: number) => Promise<Still>
  onJump: (frame: number) => void
  momentOf: (frame: number) => Moment
  ready: boolean
}) {
  const offer = useLegacyNotes(`dfs-editor:staged:${location.pathname}`, parseLegacyNotes, fromWindow)
  const [wanted, setWanted] = useState(() => new URL(location.href).searchParams.get('review'))
  const jump = useRef(onJump)
  jump.current = onJump
  useEffect(
    () =>
      onViewParams((params) => {
        if (params.review) setWanted(params.review)
      }),
    [],
  )
  useEffect(() => {
    if (!wanted || !ready) return
    const url = new URL(location.href)
    url.searchParams.delete('review')
    history.replaceState(history.state, '', url)
    setWanted(null)
    try {
      const target = JSON.parse(wanted)
      if (matchesTarget(target, composition, momentOf(target.frame).shot)) {
        jump.current(target.frame)
        return
      }
    } catch {}
    toastManager.add({ title: copyOf(reviewCopy).gone, type: 'warning' })
  }, [wanted, ready, composition, momentOf])
  useReviewMarks(
    'editor',
    ready
      ? async (raw) => {
          const { path, recipe } = JSON.parse(raw)
          if (path !== location.pathname) return null
          const target = JSON.parse(recipe)
          const cached = await pending.get(target.key)
          pending.delete(target.key)
          if (cached) return cached
          if (!matchesTarget(target, composition, momentOf(target.frame).shot)) return
          const result = await still(target.frame)
          if (result.ok) return boxedShot(result.image, target.box, composition, STILL_MAX_EDGE)
        }
      : undefined,
  )
  return <ClaimNotes offer={offer} />
}
