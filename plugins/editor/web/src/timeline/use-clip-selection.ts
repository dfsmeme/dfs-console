import { useCallback, useEffect, useRef, useState } from 'react'
import type { SideViewState } from '@/editor/side-panel'
import { reselect, type Selected } from './references'
import type { Track } from './tracks'

export function useClipSelection(
  tracks: readonly Track[],
  { show, close }: SideViewState,
  panelOpen: boolean,
  settled = true,
) {
  const [selected, setSelected] = useState<Selected | null>(null)
  useEffect(() => {
    setSelected((current) => {
      if (!current) return null
      const next = reselect(tracks, current, settled)
      return next?.item === current.item ? current : next
    })
  }, [tracks, settled])

  const dropSegment = useRef(() => {})
  const restore = useCallback(
    (next: Selected | null, panel: boolean) => {
      dropSegment.current()
      setSelected(next)
      if (panel) show('selection')
    },
    [show],
  )
  const select = useCallback((next: Selected) => restore(next, true), [restore])
  const selectFromMenu = useCallback((next: Selected) => restore(next, panelOpen), [restore, panelOpen])
  const closePanel = useCallback(() => {
    setSelected(null)
    close()
  }, [close])
  const revealJumpNote = useCallback(() => {
    setSelected(null)
    show('selection')
  }, [show])
  return { selected, select, selectFromMenu, restore, dropSegment, closePanel, revealJumpNote }
}
