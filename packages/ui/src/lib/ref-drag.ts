import { type RefKind, startRefDrag, VIEW_DRAG_ENDED } from '@dfs/contracts'
import { type DragEvent, useSyncExternalStore } from 'react'

const PLUGIN = 'storyboard'
const COARSE_POINTER = '(pointer: coarse)'
export const REF_DRAG_ATTR = 'data-ref-drag'

let pending: { token: string; drop: () => void } | null = null

export function refDropped(token: string) {
  if (pending?.token !== token) return
  const { drop } = pending
  pending = null
  drop()
}

export interface RefTarget {
  kind: RefKind
  id: string
  label: string
}

export interface RefDragProps {
  draggable: true
  [REF_DRAG_ATTR]: ''
  onDragStart: (event: DragEvent<HTMLElement>) => void
  onDragEnd: () => void
}

export function refDragProps(target: RefTarget, drop: () => void): RefDragProps {
  let token: string | null = null
  return {
    draggable: true,
    [REF_DRAG_ATTR]: '',
    onDragStart: (event) => {
      event.stopPropagation()
      const started = startRefDrag(event, { plugin: PLUGIN, ...target })
      if (!started) return
      token = started.params.token
      pending = { token, drop }
      window.parent.postMessage(started, window.location.origin)
    },
    onDragEnd: () => {
      if (token) window.parent.postMessage({ method: VIEW_DRAG_ENDED, params: { token } }, window.location.origin)
    },
  }
}

function subscribePointer(onChange: () => void) {
  const list = window.matchMedia(COARSE_POINTER)
  list.addEventListener('change', onChange)
  return () => list.removeEventListener('change', onChange)
}

export function useCanDragRefs(enabled: boolean) {
  const coarse = useSyncExternalStore(subscribePointer, () => window.matchMedia(COARSE_POINTER).matches)
  return enabled && !coarse && window.parent !== window
}
