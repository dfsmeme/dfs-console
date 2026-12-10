import { useCallback, useEffect, useRef, useState } from 'react'
import { fetchMediaInfo } from '@/lib/api'
import { onViewParams } from '@/lib/host'
import type { PathOf, Selected } from '@/timeline/references'
import type { Track } from '@/timeline/tracks'
import { mediaTarget, viewerFileOf } from '@/viewer/viewer'
import type { MediaProject } from '../../../shared/api'
import { FILE_PARAM, findJumpTarget, jumpMissNote, readJumpParams, USE_PARAM, usesOf } from './jump'

function dropParams(keys: readonly string[]) {
  const url = new URL(window.location.href)
  for (const key of keys) url.searchParams.delete(key)
  history.replaceState(history.state, '', url)
}

export function useFileJump({
  project,
  tracks,
  pathOf,
  waiting,
  ignored,
  expand,
  select,
  reveal,
}: {
  project: MediaProject
  tracks: readonly Track[]
  pathOf: PathOf
  waiting: boolean
  ignored: ReadonlySet<string>
  expand: () => boolean
  select: (selected: Selected) => void
  reveal: () => void
}) {
  const [initialJump] = useState(() =>
    readJumpParams(Object.fromEntries(new URLSearchParams(window.location.search)), ignored),
  )
  const [fileJump, setFileJump] = useState(initialJump.jump)
  const [note, setNote] = useState(initialJump.note)
  const revealRef = useRef(reveal)
  revealRef.current = reveal
  const showNote = useCallback((text: string) => {
    setNote(text)
    revealRef.current()
  }, [])
  useEffect(() => {
    if (!initialJump.note) return
    dropParams(initialJump.consumed)
    showNote(initialJump.note)
  }, [initialJump, showNote])
  useEffect(
    () =>
      onViewParams((params) => {
        const read = readJumpParams(params, ignored)
        if (read.jump) setFileJump(read.jump)
        else if (read.note) showNote(read.note)
      }),
    [showNote, ignored],
  )
  useEffect(() => {
    if (!fileJump || waiting) return
    const files = usesOf(project.publicDir, fileJump.file)
    const target = findJumpTarget(tracks, files, pathOf, fileJump.use)
    if (!target && expand()) return
    setFileJump(null)
    dropParams([FILE_PARAM, USE_PARAM])
    if (target) {
      setNote(null)
      select({ kind: 'reference', item: target })
      return
    }
    const missed = fileJump.file
    const media = mediaTarget(viewerFileOf(project, missed))
    const exists = media
      ? fetchMediaInfo(media.path, undefined, media.root)
          .then((info) => info !== null)
          .catch(() => null)
      : Promise.resolve(null)
    void exists.then((found) => showNote(jumpMissNote(missed, found)))
  }, [fileJump, waiting, tracks, project, pathOf, expand, select, showNote])
  return note
}
