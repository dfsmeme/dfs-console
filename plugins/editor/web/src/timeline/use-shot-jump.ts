import { toastManager } from '@dfs/ui/components/ui/toast'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { FrameFacts, FrameTimeline } from '@/hyperframes/timeline-message'
import { onViewParams } from '@/lib/host'
import type { ItemsSnapshot } from './items-source'
import { compositionStarts, type NamedStart, SHOT_PARAM, sequenceStarts, shotMissText, shotStart } from './shot-jump'

function initialShot() {
  return new URLSearchParams(window.location.search).get(SHOT_PARAM) || null
}

function dropShotParam() {
  const url = new URL(window.location.href)
  if (!url.searchParams.has(SHOT_PARAM)) return
  url.searchParams.delete(SHOT_PARAM)
  history.replaceState(history.state, '', url)
}

export function useShotJump(
  starts: readonly NamedStart[],
  settled: boolean,
  seek: (frame: number) => void,
  pause: () => void,
) {
  const [wanted, setWanted] = useState(initialShot)
  const act = useRef({ seek, pause })
  act.current = { seek, pause }
  useEffect(
    () =>
      onViewParams((params) => {
        const id = params[SHOT_PARAM]
        if (id) setWanted(id)
      }),
    [],
  )
  useEffect(() => {
    if (!wanted) return
    const from = shotStart(starts, wanted)
    if (from === null && !settled) return
    setWanted(null)
    dropShotParam()
    if (from === null) {
      toastManager.add({ type: 'warning', ...shotMissText(wanted) })
      return
    }
    act.current.pause()
    act.current.seek(from)
  }, [wanted, starts, settled])
}

export function useSequenceShotJump(
  { elements, scanning, stats }: ItemsSnapshot,
  seek: (frame: number) => void,
  pause: () => void,
) {
  const starts = useMemo(() => sequenceStarts(elements), [elements])
  useShotJump(starts, !scanning && stats !== null, seek, pause)
}

export function useCompositionShotJump(
  timeline: FrameTimeline | null,
  facts: FrameFacts | null,
  seek: (frame: number) => void,
  pause: () => void,
) {
  const markers = facts?.markers
  const starts = useMemo(() => (timeline ? compositionStarts(timeline, markers) : []), [timeline, markers])
  useShotJump(starts, timeline !== null && facts !== null, seek, pause)
}
